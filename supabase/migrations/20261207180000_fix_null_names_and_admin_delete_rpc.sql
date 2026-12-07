-- ============================================================================
-- Migration: Fix OTA "null null" / trailing "null" guest names, guard guest
-- column against literal null tokens, add atomic admin_delete_reservation RPC,
-- and refine admin_shift_room for pre-check-in / future / unassigned shifts.
-- ============================================================================

-- 1. Pure helper to strip literal placeholder tokens ("null", "undefined", etc.)
CREATE OR REPLACE FUNCTION public.pms_sanitize_guest_name(p_raw TEXT)
RETURNS TEXT
LANGUAGE SQL
IMMUTABLE
SET search_path = public
AS $$
    SELECT NULLIF(
        BTRIM(
            (
                SELECT string_agg(tok, ' ' ORDER BY ord)
                FROM regexp_split_to_table(BTRIM(COALESCE(p_raw, '')), '\s+') WITH ORDINALITY AS t(tok, ord)
                WHERE tok <> ''
                  AND lower(tok) NOT IN ('null', 'undefined', 'nil', 'nan', 'none', 'n/a', 'na', 'unknown', '-', '--', '---')
            )
        ),
        ''
    );
$$;

-- 2. Trigger guard: whenever a reservation is inserted or guest changes with
--    literal "null null" / trailing "null" / blank, resolve cleanly from
--    raw_payload->'guest', special_requests XML/label, or sanitized fallback.
CREATE OR REPLACE FUNCTION public.trg_sanitize_reservation_guest()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clean TEXT;
    v_payload_name TEXT;
    v_req_name TEXT;
    v_xml_given TEXT;
    v_xml_surname TEXT;
BEGIN
    IF NEW.guest IS NULL
       OR BTRIM(NEW.guest) = ''
       OR NEW.guest ~* '(^|\s)(null|undefined|nil|nan|n/a)(\s|$)' THEN

        v_clean := public.pms_sanitize_guest_name(NEW.guest);

        IF v_clean IS NULL AND NEW.raw_payload IS NOT NULL THEN
            v_payload_name := COALESCE(
                public.pms_sanitize_guest_name(
                    CONCAT_WS(' ', NEW.raw_payload->'guest'->>'firstName', NEW.raw_payload->'guest'->>'lastName')
                ),
                public.pms_sanitize_guest_name(NEW.raw_payload->'guest'->>'fullName'),
                public.pms_sanitize_guest_name(NEW.raw_payload->'guest'->>'name'),
                public.pms_sanitize_guest_name(NEW.raw_payload->'rooms'->0->>'guestName')
            );

            IF v_payload_name IS NULL AND jsonb_typeof(NEW.raw_payload->'payload') = 'string' THEN
                v_xml_given := (regexp_match(NEW.raw_payload->>'payload', '<GivenName>([^<]+)</GivenName>', 'i'))[1];
                v_xml_surname := (regexp_match(NEW.raw_payload->>'payload', '<Surname>([^<]+)</Surname>', 'i'))[1];
                v_payload_name := public.pms_sanitize_guest_name(CONCAT_WS(' ', v_xml_given, v_xml_surname));
            END IF;

            v_clean := v_payload_name;
        END IF;

        IF v_clean IS NULL AND NULLIF(BTRIM(COALESCE(NEW.special_requests, '')), '') IS NOT NULL THEN
            v_req_name := (regexp_match(NEW.special_requests, '(?:Primary traveler|Guest Name|Guest)\s*:\s*([^;\n|]+)', 'i'))[1];
            v_clean := public.pms_sanitize_guest_name(v_req_name);
        END IF;

        NEW.guest := COALESCE(
            v_clean,
            'Guest (' || COALESCE(NULLIF(BTRIM(split_part(COALESCE(NEW.source, ''), '(', 1)), ''), 'Direct') || ')'
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_sanitize_guest ON public.reservations;
CREATE TRIGGER trg_reservations_sanitize_guest
BEFORE INSERT OR UPDATE OF guest ON public.reservations
FOR EACH ROW
EXECUTE FUNCTION public.trg_sanitize_reservation_guest();

-- 3. Backfill all existing affected production rows (including -R2 siblings whose raw_payload lives on room 1)
DO $$
DECLARE
    rec RECORD;
    v_resolved TEXT;
    v_sibling_payload JSONB;
BEGIN
    FOR rec IN
        SELECT *
        FROM public.reservations
        WHERE guest IS NULL
           OR BTRIM(guest) = ''
           OR guest ~* '(^|\s)(null|undefined|nil|nan|n/a)(\s|$)'
    LOOP
        v_resolved := public.pms_sanitize_guest_name(rec.guest);

        IF v_resolved IS NULL THEN
            v_sibling_payload := rec.raw_payload;
            IF v_sibling_payload IS NULL THEN
                SELECT r2.raw_payload INTO v_sibling_payload
                FROM public.reservations r2
                WHERE r2.hotel_id = rec.hotel_id
                  AND r2.raw_payload IS NOT NULL
                  AND (
                      (NULLIF(BTRIM(rec.cm_booking_id), '') IS NOT NULL AND r2.cm_booking_id = rec.cm_booking_id)
                      OR regexp_replace(r2.id, '-R\d+$', '', 'i') = regexp_replace(rec.id, '-R\d+$', '', 'i')
                  )
                ORDER BY COALESCE(r2.room_index, 1) ASC
                LIMIT 1;
            END IF;

            IF v_sibling_payload IS NOT NULL THEN
                v_resolved := COALESCE(
                    public.pms_sanitize_guest_name(
                        CONCAT_WS(' ', v_sibling_payload->'guest'->>'firstName', v_sibling_payload->'guest'->>'lastName')
                    ),
                    public.pms_sanitize_guest_name(v_sibling_payload->'guest'->>'fullName'),
                    public.pms_sanitize_guest_name(v_sibling_payload->'guest'->>'name'),
                    public.pms_sanitize_guest_name(v_sibling_payload->'rooms'->0->>'guestName')
                );
            END IF;
        END IF;

        IF v_resolved IS NULL AND NULLIF(BTRIM(COALESCE(rec.special_requests, '')), '') IS NOT NULL THEN
            v_resolved := public.pms_sanitize_guest_name(
                (regexp_match(rec.special_requests, '(?:Primary traveler|Guest Name|Guest)\s*:\s*([^;\n|]+)', 'i'))[1]
            );
        END IF;

        IF v_resolved IS NULL THEN
            v_resolved := 'Guest (' || COALESCE(NULLIF(BTRIM(split_part(COALESCE(rec.source, ''), '(', 1)), ''), 'OTA') || ')';
        END IF;

        UPDATE public.reservations
        SET guest = v_resolved,
            updated_at = NOW()
        WHERE hotel_id = rec.hotel_id
          AND id = rec.id;

        UPDATE public.rooms
        SET guest = v_resolved,
            updated_at = NOW()
        WHERE hotel_id = rec.hotel_id
          AND booking_id = rec.id
          AND (guest IS NULL OR BTRIM(guest) = '' OR guest ~* '(^|\s)(null|undefined|nil|nan|n/a)(\s|$)');
    END LOOP;
END $$;

-- 4. Atomic Reservation Delete RPC (single RPC call: cleans folio invoices, frees held rooms or rebinds to active stays, deletes reservation(s))
CREATE OR REPLACE FUNCTION public.admin_delete_reservation(
    p_hotel_id TEXT,
    p_reservation_id TEXT,
    p_delete_group BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hotel_id TEXT := NULLIF(BTRIM(p_hotel_id), '');
    v_res_id TEXT := NULLIF(BTRIM(p_reservation_id), '');
    v_res public.reservations%ROWTYPE;
    v_today DATE := public.pms_business_today();
    v_target_ids TEXT[] := ARRAY[]::TEXT[];
    v_affected_rooms TEXT[] := ARRAY[]::TEXT[];
    v_base_id TEXT;
    v_rm TEXT;
    v_other_res public.reservations%ROWTYPE;
    v_freed_rooms TEXT[] := ARRAY[]::TEXT[];
    v_deleted_count INT := 0;
BEGIN
    IF v_hotel_id IS NULL OR v_res_id IS NULL THEN
        RAISE EXCEPTION 'Hotel ID and Reservation ID are required.';
    END IF;

    IF COALESCE(auth.role(), '') <> 'service_role' AND NOT public.has_hotel_access(v_hotel_id) THEN
        RAISE EXCEPTION 'Forbidden: Unauthorized tenant access.';
    END IF;

    SELECT * INTO v_res
    FROM public.reservations
    WHERE hotel_id = v_hotel_id
      AND id = v_res_id
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation % was not found.', v_res_id;
    END IF;

    v_base_id := regexp_replace(v_res.id, '-R\d+$', '', 'i');

    IF COALESCE(p_delete_group, FALSE) THEN
        SELECT COALESCE(array_agg(r.id ORDER BY COALESCE(r.room_index, 1), r.id), ARRAY[v_res.id])
        INTO v_target_ids
        FROM public.reservations r
        WHERE r.hotel_id = v_hotel_id
          AND (
              r.id = v_res.id
              OR (NULLIF(BTRIM(v_res.cm_booking_id), '') IS NOT NULL AND r.cm_booking_id = v_res.cm_booking_id)
              OR (
                  v_base_id <> ''
                  AND (
                      r.id = v_base_id
                      OR r.id ~ ('^' || regexp_replace(v_base_id, '([.$^*+?()\[\]{}|\\])', '\\\1', 'g') || '-R\d+$')
                  )
              )
          );
    ELSE
        v_target_ids := ARRAY[v_res.id];
    END IF;

    SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::TEXT[])
    INTO v_affected_rooms
    FROM (
        SELECT NULLIF(BTRIM(r.room_number), '') AS x
        FROM public.reservations r
        WHERE r.hotel_id = v_hotel_id
          AND r.id = ANY(v_target_ids)
        UNION
        SELECT NULLIF(BTRIM(rm.room_number), '') AS x
        FROM public.rooms rm
        WHERE rm.hotel_id = v_hotel_id
          AND rm.booking_id = ANY(v_target_ids)
    ) s
    WHERE x IS NOT NULL;

    -- Delete draft/folio ledger rows tied exclusively to deleted reservation(s),
    -- and detach custom manual tax invoices so financial ledger audit history remains intact.
    DELETE FROM public.financial_invoices
    WHERE hotel_id = v_hotel_id
      AND reservation_id = ANY(v_target_ids)
      AND id LIKE 'FOL-%';

    UPDATE public.financial_invoices
    SET reservation_id = NULL,
        updated_at = NOW()
    WHERE hotel_id = v_hotel_id
      AND reservation_id = ANY(v_target_ids);

    -- Delete the reservation record(s)
    DELETE FROM public.reservations
    WHERE hotel_id = v_hotel_id
      AND id = ANY(v_target_ids);
    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

    -- Reconcile physical rooms referenced by the deleted booking(s)
    IF array_length(v_affected_rooms, 1) IS NOT NULL THEN
        FOREACH v_rm IN ARRAY v_affected_rooms LOOP
            SELECT * INTO v_other_res
            FROM public.reservations
            WHERE hotel_id = v_hotel_id
              AND UPPER(COALESCE(status, 'CONFIRMED')) NOT IN ('CANCELLED', 'CANCELED', 'CHECKED_OUT', 'CHECKEDOUT', 'NO_SHOW')
              AND (
                  room_number = v_rm
                  OR (NULLIF(BTRIM(COALESCE(room_number, '')), '') IS NULL AND regexp_replace(COALESCE(room, ''), '^Room\s*', '', 'i') = v_rm)
              )
              AND (
                  (UPPER(COALESCE(status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED') AND COALESCE(check_in, v_today) <= v_today)
                  OR (UPPER(COALESCE(status, '')) IN ('CONFIRMED', 'PENDING', 'RESERVED') AND COALESCE(check_in, v_today) <= v_today AND COALESCE(check_out, v_today + 1) > v_today)
              )
            ORDER BY
                CASE WHEN UPPER(COALESCE(status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED') THEN 0 ELSE 1 END,
                check_in ASC
            LIMIT 1;

            IF FOUND THEN
                UPDATE public.rooms
                SET status = CASE
                        WHEN UPPER(COALESCE(v_other_res.status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED') THEN 'OCCUPIED'
                        ELSE 'RESERVED'
                    END,
                    guest = v_other_res.guest,
                    booking_id = v_other_res.id,
                    check_out = v_other_res.check_out,
                    is_ota_locked = FALSE,
                    ota_channel = NULL,
                    updated_at = NOW()
                WHERE hotel_id = v_hotel_id
                  AND room_number = v_rm;
            ELSE
                UPDATE public.rooms
                SET status = CASE
                        WHEN booking_id = ANY(v_target_ids) OR UPPER(COALESCE(status, 'VACANT_READY')) IN ('OCCUPIED', 'RESERVED') THEN 'VACANT_READY'
                        ELSE status
                    END,
                    housekeeping = CASE
                        WHEN booking_id = ANY(v_target_ids) OR UPPER(COALESCE(status, 'VACANT_READY')) IN ('OCCUPIED', 'RESERVED') THEN 'Clean'
                        ELSE housekeeping
                    END,
                    guest = CASE WHEN booking_id = ANY(v_target_ids) OR UPPER(COALESCE(status, 'VACANT_READY')) IN ('OCCUPIED', 'RESERVED') THEN NULL ELSE guest END,
                    booking_id = CASE WHEN booking_id = ANY(v_target_ids) OR UPPER(COALESCE(status, 'VACANT_READY')) IN ('OCCUPIED', 'RESERVED') THEN NULL ELSE booking_id END,
                    check_out = CASE WHEN booking_id = ANY(v_target_ids) OR UPPER(COALESCE(status, 'VACANT_READY')) IN ('OCCUPIED', 'RESERVED') THEN NULL ELSE check_out END,
                    is_ota_locked = CASE WHEN booking_id = ANY(v_target_ids) THEN FALSE ELSE is_ota_locked END,
                    ota_channel = CASE WHEN booking_id = ANY(v_target_ids) THEN NULL ELSE ota_channel END,
                    updated_at = NOW()
                WHERE hotel_id = v_hotel_id
                  AND room_number = v_rm;
                v_freed_rooms := array_append(v_freed_rooms, v_rm);
            END IF;
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'deletedIds', to_jsonb(v_target_ids),
        'deletedCount', v_deleted_count,
        'freedRooms', to_jsonb(v_freed_rooms)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_reservation(TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_reservation(TEXT, TEXT, BOOLEAN) TO authenticated, service_role;

-- 5. Refine admin_shift_room so pre-check-in shifts (both today arriving RESERVED/CONFIRMED
--    and future check_in > today, plus previously unassigned bookings) shift cleanly without
--    corrupting today's unrelated room status when moving a future reservation.
CREATE OR REPLACE FUNCTION public.admin_shift_room(
    p_hotel_id TEXT,
    p_source_room_number TEXT,
    p_target_room_number TEXT,
    p_reservation_id TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT 'Guest Request'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hotel_id TEXT := NULLIF(BTRIM(p_hotel_id), '');
    v_src_raw TEXT := NULLIF(BTRIM(regexp_replace(COALESCE(p_source_room_number, ''), '^Room\s*', '', 'i')), '');
    v_tgt_raw TEXT := NULLIF(BTRIM(regexp_replace(COALESCE(p_target_room_number, ''), '^Room\s*', '', 'i')), '');
    v_res_id_req TEXT := NULLIF(BTRIM(p_reservation_id), '');
    v_today DATE := public.pms_business_today();
    v_src_room public.rooms%ROWTYPE;
    v_has_src_room BOOLEAN := FALSE;
    v_tgt_room public.rooms%ROWTYPE;
    v_res public.reservations%ROWTYPE;
    v_other_src_res public.reservations%ROWTYPE;
    v_has_other_src BOOLEAN := FALSE;
    v_res_status TEXT;
    v_covers_today BOOLEAN := FALSE;
    v_target_new_status TEXT;
    v_source_new_status TEXT := 'VACANT_READY';
    v_conflict_exists BOOLEAN := FALSE;
BEGIN
    IF v_hotel_id IS NULL THEN
        RAISE EXCEPTION 'Hotel ID is required to shift a room.';
    END IF;
    IF v_tgt_raw IS NULL THEN
        RAISE EXCEPTION 'Target room number is required.';
    END IF;

    IF COALESCE(auth.role(), '') <> 'service_role' AND NOT public.has_hotel_access(v_hotel_id) THEN
        RAISE EXCEPTION 'Forbidden: Unauthorized tenant access.';
    END IF;

    -- Resolve reservation first when p_reservation_id is supplied (supports future & unassigned pre-check-in shifts)
    IF v_res_id_req IS NOT NULL THEN
        SELECT * INTO v_res
        FROM public.reservations
        WHERE hotel_id = v_hotel_id
          AND id = v_res_id_req
          AND UPPER(COALESCE(status, 'CONFIRMED')) NOT IN ('CANCELLED', 'CANCELED', 'CHECKED_OUT', 'CHECKEDOUT', 'NO_SHOW')
        LIMIT 1
        FOR UPDATE;

        IF v_src_raw IS NULL AND FOUND THEN
            v_src_raw := NULLIF(BTRIM(regexp_replace(COALESCE(v_res.room_number, ''), '^Room\s*', '', 'i')), '');
        END IF;
    END IF;

    IF v_src_raw IS NOT NULL AND UPPER(v_src_raw) <> 'UNASSIGNED' THEN
        SELECT * INTO v_src_room
        FROM public.rooms
        WHERE hotel_id = v_hotel_id
          AND (
              room_number = v_src_raw
              OR regexp_replace(room_number, '^Room\s*', '', 'i') = v_src_raw
          )
        LIMIT 1
        FOR UPDATE;
        v_has_src_room := FOUND;
    END IF;

    SELECT * INTO v_tgt_room
    FROM public.rooms
    WHERE hotel_id = v_hotel_id
      AND (
          room_number = v_tgt_raw
          OR regexp_replace(room_number, '^Room\s*', '', 'i') = v_tgt_raw
      )
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Target room #% does not exist.', v_tgt_raw;
    END IF;

    IF v_has_src_room AND v_src_room.room_number = v_tgt_room.room_number THEN
        RAISE EXCEPTION 'Target room must be different from the current room.';
    END IF;

    IF UPPER(COALESCE(v_tgt_room.status, 'VACANT_READY')) IN ('MAINTENANCE', 'OUT_OF_ORDER', 'BLOCKED') THEN
        RAISE EXCEPTION 'Target room #% is currently blocked for maintenance.', v_tgt_room.room_number;
    END IF;

    IF v_res.id IS NULL AND v_has_src_room AND v_src_room.booking_id IS NOT NULL THEN
        SELECT * INTO v_res
        FROM public.reservations
        WHERE hotel_id = v_hotel_id
          AND id = v_src_room.booking_id
          AND UPPER(COALESCE(status, 'CONFIRMED')) NOT IN ('CANCELLED', 'CANCELED', 'CHECKED_OUT', 'CHECKEDOUT', 'NO_SHOW')
        LIMIT 1
        FOR UPDATE;
    END IF;

    IF v_res.id IS NULL AND v_has_src_room THEN
        SELECT * INTO v_res
        FROM public.reservations
        WHERE hotel_id = v_hotel_id
          AND UPPER(COALESCE(status, 'CONFIRMED')) NOT IN ('CANCELLED', 'CANCELED', 'CHECKED_OUT', 'CHECKEDOUT', 'NO_SHOW')
          AND (
              room_number = v_src_room.room_number
              OR (NULLIF(BTRIM(COALESCE(room_number, '')), '') IS NULL AND regexp_replace(COALESCE(room, ''), '^Room\s*', '', 'i') = v_src_room.room_number)
          )
        ORDER BY
            CASE WHEN UPPER(COALESCE(status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED') THEN 0 ELSE 1 END,
            CASE WHEN COALESCE(check_in, v_today) <= v_today AND COALESCE(check_out, v_today + 1) > v_today THEN 0 ELSE 1 END,
            check_in ASC
        LIMIT 1
        FOR UPDATE;
    END IF;

    IF v_res.id IS NULL AND NOT v_has_src_room THEN
        RAISE EXCEPTION 'Could not locate an active reservation or source room to shift.';
    END IF;

    v_res_status := UPPER(COALESCE(v_res.status, ''));
    v_covers_today := (
        v_res.id IS NOT NULL
        AND COALESCE(v_res.check_in, v_today) <= v_today
        AND COALESCE(v_res.check_out, v_today + 1) > v_today
    );

    -- Reject if target room has conflicting stay for the reservation's dates
    IF v_res.id IS NOT NULL THEN
        IF v_covers_today AND UPPER(COALESCE(v_tgt_room.status, 'VACANT_READY')) IN ('OCCUPIED', 'RESERVED')
           AND COALESCE(v_tgt_room.booking_id, '') <> v_res.id THEN
            RAISE EXCEPTION 'Target room #% is currently % today.', v_tgt_room.room_number, LOWER(v_tgt_room.status);
        END IF;

        IF v_covers_today AND UPPER(COALESCE(v_tgt_room.status, 'VACANT_READY')) = 'DIRTY' THEN
            RAISE EXCEPTION 'Target room #% is marked DIRTY and not ready for today.', v_tgt_room.room_number;
        END IF;

        SELECT EXISTS (
            SELECT 1
            FROM public.reservations r2
            WHERE r2.hotel_id = v_hotel_id
              AND r2.id <> v_res.id
              AND UPPER(COALESCE(r2.status, 'CONFIRMED')) NOT IN ('CANCELLED', 'CANCELED', 'CHECKED_OUT', 'CHECKEDOUT', 'NO_SHOW')
              AND (
                  r2.room_number = v_tgt_room.room_number
                  OR (NULLIF(BTRIM(COALESCE(r2.room_number, '')), '') IS NULL AND regexp_replace(COALESCE(r2.room, ''), '^Room\s*', '', 'i') = v_tgt_room.room_number)
              )
              AND (
                  (UPPER(COALESCE(r2.status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED') AND COALESCE(v_res.check_in, v_today) <= GREATEST(COALESCE(r2.check_out, v_today + 1), v_today))
                  OR (r2.check_in < v_res.check_out AND r2.check_out > v_res.check_in)
              )
        ) INTO v_conflict_exists;

        IF v_conflict_exists THEN
            RAISE EXCEPTION 'Target room #% already has a conflicting booking for these dates.', v_tgt_room.room_number;
        END IF;
    ELSIF UPPER(COALESCE(v_tgt_room.status, 'VACANT_READY')) = 'OCCUPIED' THEN
        RAISE EXCEPTION 'Target room #% is currently occupied.', v_tgt_room.room_number;
    END IF;

    -- Determine target room status:
    -- Future booking (check_in > today) must NOT mark target room OCCUPIED/RESERVED today!
    IF v_res.id IS NOT NULL THEN
        IF v_res_status IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED') AND COALESCE(v_res.check_in, v_today) <= v_today THEN
            v_target_new_status := 'OCCUPIED';
        ELSIF v_res_status IN ('CONFIRMED', 'PENDING', 'RESERVED') AND v_covers_today THEN
            v_target_new_status := 'RESERVED';
        ELSE
            v_target_new_status := COALESCE(v_tgt_room.status, 'VACANT_READY');
        END IF;
    ELSE
        v_target_new_status := CASE
            WHEN UPPER(COALESCE(v_src_room.status, '')) = 'RESERVED' THEN 'RESERVED'
            ELSE 'OCCUPIED'
        END;
    END IF;

    -- 1) Update reservation row & folio link
    IF v_res.id IS NOT NULL THEN
        UPDATE public.reservations
        SET room_number = v_tgt_room.room_number,
            room = 'Room ' || v_tgt_room.room_number || ' - ' || COALESCE(v_tgt_room.type, 'Standard Room'),
            room_type = COALESCE(v_tgt_room.type, room_type),
            updated_at = NOW()
        WHERE id = v_res.id
          AND hotel_id = v_hotel_id;

        UPDATE public.financial_invoices
        SET room_number = v_tgt_room.room_number,
            updated_at = NOW()
        WHERE hotel_id = v_hotel_id
          AND reservation_id = v_res.id;
    END IF;

    -- 2) Update target room if booking covers today / checked-in
    IF v_target_new_status IN ('OCCUPIED', 'RESERVED') AND (v_res.id IS NULL OR v_covers_today OR v_res_status IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED')) THEN
        UPDATE public.rooms
        SET status = v_target_new_status,
            housekeeping = 'Clean',
            guest = COALESCE(v_res.guest, CASE WHEN v_has_src_room THEN v_src_room.guest ELSE NULL END),
            booking_id = COALESCE(v_res.id, CASE WHEN v_has_src_room THEN v_src_room.booking_id ELSE NULL END),
            check_out = COALESCE(v_res.check_out, CASE WHEN v_has_src_room THEN v_src_room.check_out ELSE NULL END),
            is_ota_locked = CASE WHEN v_has_src_room THEN COALESCE(v_src_room.is_ota_locked, FALSE) ELSE FALSE END,
            ota_channel = CASE WHEN v_has_src_room THEN v_src_room.ota_channel ELSE NULL END,
            updated_at = NOW()
        WHERE id = v_tgt_room.id
          AND hotel_id = v_hotel_id;
    END IF;

    -- 3) Reconcile source room ONLY when we shifted away from an existing source room
    IF v_has_src_room THEN
        SELECT * INTO v_other_src_res
        FROM public.reservations
        WHERE hotel_id = v_hotel_id
          AND (v_res.id IS NULL OR id <> v_res.id)
          AND UPPER(COALESCE(status, 'CONFIRMED')) NOT IN ('CANCELLED', 'CANCELED', 'CHECKED_OUT', 'CHECKEDOUT', 'NO_SHOW')
          AND room_number = v_src_room.room_number
          AND (
              (UPPER(COALESCE(status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED') AND COALESCE(check_in, v_today) <= v_today)
              OR (UPPER(COALESCE(status, '')) IN ('CONFIRMED', 'PENDING', 'RESERVED') AND COALESCE(check_in, v_today) <= v_today AND COALESCE(check_out, v_today + 1) > v_today)
          )
        ORDER BY
            CASE WHEN UPPER(COALESCE(status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED') THEN 0 ELSE 1 END,
            check_in ASC
        LIMIT 1;
        v_has_other_src := FOUND;

        IF v_has_other_src THEN
            v_source_new_status := CASE
                WHEN UPPER(COALESCE(v_other_src_res.status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED') THEN 'OCCUPIED'
                ELSE 'RESERVED'
            END;

            UPDATE public.rooms
            SET status = v_source_new_status,
                guest = v_other_src_res.guest,
                booking_id = v_other_src_res.id,
                check_out = v_other_src_res.check_out,
                is_ota_locked = FALSE,
                ota_channel = NULL,
                updated_at = NOW()
            WHERE id = v_src_room.id
              AND hotel_id = v_hotel_id;
        ELSIF v_res.id IS NULL OR v_src_room.booking_id = v_res.id OR (v_covers_today AND UPPER(COALESCE(v_src_room.status, '')) IN ('OCCUPIED', 'RESERVED')) THEN
            v_source_new_status := 'VACANT_READY';

            UPDATE public.rooms
            SET status = 'VACANT_READY',
                housekeeping = 'Clean',
                guest = NULL,
                booking_id = NULL,
                check_out = NULL,
                is_ota_locked = FALSE,
                ota_channel = NULL,
                updated_at = NOW()
            WHERE id = v_src_room.id
              AND hotel_id = v_hotel_id;
        ELSE
            v_source_new_status := COALESCE(v_src_room.status, 'VACANT_READY');
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'sourceRoom', CASE WHEN v_has_src_room THEN v_src_room.room_number ELSE COALESCE(v_src_raw, 'Unassigned') END,
        'sourceStatus', v_source_new_status,
        'targetRoom', v_tgt_room.room_number,
        'targetType', COALESCE(v_tgt_room.type, 'Standard Room'),
        'targetStatus', v_target_new_status,
        'reservationId', v_res.id,
        'guest', COALESCE(v_res.guest, CASE WHEN v_has_src_room THEN v_src_room.guest ELSE NULL END),
        'checkOut', COALESCE(v_res.check_out, CASE WHEN v_has_src_room THEN v_src_room.check_out ELSE NULL END),
        'reason', COALESCE(NULLIF(BTRIM(p_reason), ''), 'Guest Request')
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_shift_room(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_shift_room(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
