-- ============================================================================
-- Aavasa Enterprise PMS: Atomic Multi-Room Aiosell Channel Manager Support
-- 1. Track room_index & total_rooms on public.reservations + index cm_booking_id
-- 2. Add atomic Postgres RPCs with advisory locks:
--    - public.aiosell_upsert_multiroom_booking(hotel_id, booking, rooms)
--    - public.aiosell_cancel_booking(hotel_id, booking_id, cm_booking_id, channel, status)
--    - public.admin_group_reservation_status(hotel_id, cm_booking_id, booking_id, new_status)
-- 3. Backfill live Shivanandi Vista multi-room bookings & fix concurrent collision:
--    - Booking 5868763986 (Nandita Raj, 2026-12-04 -> 2026-12-05, 3 Standard rooms)
--    - Booking 5538686958 (rhian mehta, 2026-12-05 -> 2026-12-06, Deluxe + Standard)
--    - Booking 2616542173 / 2616542174 (Dhruba Chandra, separate concurrent Deluxe 101 collision -> 101 & 102)
--    - Sync today's (IST) arriving reservations onto public.rooms so DB counts match reality
-- ============================================================================

ALTER TABLE public.reservations
    ADD COLUMN IF NOT EXISTS room_index INT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS total_rooms INT NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_reservations_hotel_cm_booking_id
    ON public.reservations (hotel_id, cm_booking_id)
    WHERE cm_booking_id IS NOT NULL;

-- Helper: Normalize room category keyword consistently across webhook & DB
CREATE OR REPLACE FUNCTION public.pms_extract_category_keyword(p_category TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_cat TEXT := LOWER(COALESCE(p_category, ''));
BEGIN
    IF v_cat LIKE '%penthouse%' OR v_cat LIKE '%villa%' THEN
        RETURN 'Penthouse';
    ELSIF v_cat LIKE '%executive%' THEN
        RETURN 'Executive';
    ELSIF v_cat LIKE '%deluxe%' THEN
        RETURN 'Deluxe';
    ELSE
        RETURN 'Standard';
    END IF;
END;
$$;

-- Helper: Atomic multi-room cancel / no-show across all sibling room rows
CREATE OR REPLACE FUNCTION public.aiosell_cancel_booking(
    p_hotel_id TEXT,
    p_booking_id TEXT,
    p_cm_booking_id TEXT DEFAULT NULL,
    p_channel TEXT DEFAULT 'OTA',
    p_target_status TEXT DEFAULT 'CANCELLED'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hotel_id TEXT := NULLIF(BTRIM(p_hotel_id), '');
    v_booking_id TEXT := NULLIF(BTRIM(p_booking_id), '');
    v_cm_id TEXT := NULLIF(BTRIM(p_cm_booking_id), '');
    v_channel TEXT := COALESCE(NULLIF(BTRIM(p_channel), ''), 'OTA');
    v_status TEXT := CASE WHEN UPPER(COALESCE(p_target_status, 'CANCELLED')) = 'NO_SHOW' THEN 'NO_SHOW' ELSE 'CANCELLED' END;
    v_target_ids TEXT[] := ARRAY[]::TEXT[];
    v_unlocked_rooms TEXT[] := ARRAY[]::TEXT[];
    v_prefix TEXT;
    v_prefix_len INT;
    v_cancelled_count INT := 0;
BEGIN
    IF v_hotel_id IS NULL OR v_booking_id IS NULL THEN
        RAISE EXCEPTION 'hotel_id and booking_id are required';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('aiosell:' || v_hotel_id));

    v_prefix := v_booking_id || '-R';
    v_prefix_len := length(v_prefix);

    SELECT COALESCE(array_agg(r.id ORDER BY r.room_index ASC, r.id ASC), ARRAY[]::TEXT[])
    INTO v_target_ids
    FROM public.reservations r
    WHERE r.hotel_id = v_hotel_id
      AND (
          r.id = v_booking_id
          OR (
              left(r.id, v_prefix_len) = v_prefix
              AND substring(r.id from v_prefix_len + 1) ~ '^[0-9]+$'
          )
          OR (
              v_cm_id IS NOT NULL
              AND r.cm_booking_id = v_cm_id
          )
      );

    IF array_length(v_target_ids, 1) IS NOT NULL THEN
        UPDATE public.reservations
        SET status = v_status,
            notes = CONCAT(
                CASE WHEN v_status = 'NO_SHOW' THEN 'Marked No-Show' ELSE 'Cancelled' END,
                ' via ', v_channel, ' webhook (', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), ')'
            ),
            updated_at = NOW()
        WHERE hotel_id = v_hotel_id
          AND id = ANY(v_target_ids)
          AND UPPER(COALESCE(status, '')) NOT IN ('CHECKED_OUT', 'CHECKEDOUT');

        GET DIAGNOSTICS v_cancelled_count = ROW_COUNT;

        WITH unlocked AS (
            UPDATE public.rooms
            SET status = 'VACANT_READY',
                housekeeping = 'Clean',
                guest = NULL,
                booking_id = NULL,
                check_out = NULL,
                is_ota_locked = FALSE,
                ota_channel = NULL,
                updated_at = NOW()
            WHERE hotel_id = v_hotel_id
              AND booking_id = ANY(v_target_ids)
            RETURNING room_number
        )
        SELECT COALESCE(array_agg(room_number ORDER BY room_number), ARRAY[]::TEXT[])
        INTO v_unlocked_rooms
        FROM unlocked;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'action', CASE WHEN v_status = 'NO_SHOW' THEN 'no-show' ELSE 'cancel' END,
        'bookingId', v_booking_id,
        'cancelledCount', v_cancelled_count,
        'cancelledIds', COALESCE(to_jsonb(v_target_ids), '[]'::jsonb),
        'unlockedRooms', COALESCE(to_jsonb(v_unlocked_rooms), '[]'::jsonb)
    );
END;
$$;

-- Main Atomic RPC: Upsert 1..N room rows for an Aiosell booking with advisory locking
CREATE OR REPLACE FUNCTION public.aiosell_upsert_multiroom_booking(
    p_hotel_id TEXT,
    p_booking JSONB,
    p_rooms JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hotel_id TEXT := NULLIF(BTRIM(p_hotel_id), '');
    v_booking_id TEXT := NULLIF(BTRIM(p_booking->>'booking_id'), '');
    v_cm_id TEXT := COALESCE(NULLIF(BTRIM(p_booking->>'cm_booking_id'), ''), v_booking_id);
    v_channel TEXT := COALESCE(NULLIF(BTRIM(p_booking->>'channel'), ''), 'OTA');
    v_source TEXT := COALESCE(NULLIF(BTRIM(p_booking->>'source'), ''), v_channel || ' (Aiosell Channel Manager)');
    v_check_in DATE := (p_booking->>'check_in')::DATE;
    v_check_out DATE := (p_booking->>'check_out')::DATE;
    v_nights INT := GREATEST(1, COALESCE((p_booking->>'nights')::INT, GREATEST(1, v_check_out - v_check_in)));
    v_guest_email TEXT := NULLIF(BTRIM(p_booking->>'guest_email'), '');
    v_guest_phone TEXT := NULLIF(BTRIM(p_booking->>'guest_phone'), '');
    v_guest_country TEXT := COALESCE(NULLIF(BTRIM(p_booking->>'guest_country'), ''), 'India');
    v_special_requests TEXT := COALESCE(p_booking->>'special_requests', '');
    v_pah BOOLEAN := COALESCE((p_booking->>'pah')::BOOLEAN, FALSE);
    v_payment_mode TEXT := COALESCE(NULLIF(BTRIM(p_booking->>'payment_mode'), ''), CASE WHEN v_pah THEN 'Pay at Hotel' ELSE 'OTA Prepaid' END);
    v_payment_ref TEXT := COALESCE(NULLIF(BTRIM(p_booking->>'payment_ref'), ''), v_cm_id);
    v_raw_payload JSONB := p_booking->'raw_payload';

    v_today DATE := public.pms_business_today();
    v_covers_today BOOLEAN;
    v_total_rooms INT;
    v_claimed_rooms TEXT[] := ARRAY[]::TEXT[];
    v_active_ids TEXT[] := ARRAY[]::TEXT[];
    v_allocated_json JSONB := '[]'::jsonb;

    v_elem JSONB;
    v_idx INT;
    v_row_id TEXT;
    v_existing public.reservations%ROWTYPE;
    v_has_existing BOOLEAN;
    v_cat_clean TEXT;
    v_cat_keyword TEXT;
    v_rate_plan TEXT;
    v_room_guest TEXT;
    v_adults INT;
    v_children INT;
    v_amount NUMERIC(10, 2);
    v_paid NUMERIC(10, 2);
    v_due NUMERIC(10, 2);
    v_commission NUMERIC(10, 2);
    v_preferred_room TEXT;
    v_allocated_room TEXT;
    v_allocated_type TEXT;
    v_room_label TEXT;
    v_final_status TEXT;
    v_payment_status TEXT;
    v_room_note TEXT;
    v_prefix TEXT;
    v_prefix_len INT;
    v_surplus_ids TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF v_hotel_id IS NULL OR v_booking_id IS NULL THEN
        RAISE EXCEPTION 'hotel_id and booking_id are required';
    END IF;
    IF p_rooms IS NULL OR jsonb_typeof(p_rooms) <> 'array' OR jsonb_array_length(p_rooms) = 0 THEN
        RAISE EXCEPTION 'p_rooms must be a non-empty JSON array';
    END IF;

    -- Serialize concurrent webhooks for the same hotel so 2 simultaneous bookings never pick the same room
    PERFORM pg_advisory_xact_lock(hashtext('aiosell:' || v_hotel_id));

    v_covers_today := (v_check_in <= v_today AND v_check_out > v_today);
    v_total_rooms := jsonb_array_length(p_rooms);
    v_prefix := v_booking_id || '-R';
    v_prefix_len := length(v_prefix);

    FOR v_elem IN
        SELECT val
        FROM jsonb_array_elements(p_rooms) WITH ORDINALITY AS t(val, ord)
        ORDER BY COALESCE((val->>'room_index')::INT, ord::INT) ASC
    LOOP
        v_idx := COALESCE((v_elem->>'room_index')::INT, array_length(v_active_ids, 1) + 1, 1);
        v_row_id := CASE WHEN v_idx = 1 THEN v_booking_id ELSE v_booking_id || '-R' || v_idx END;
        v_active_ids := array_append(v_active_ids, v_row_id);

        v_cat_clean := COALESCE(NULLIF(BTRIM(v_elem->>'room_category'), ''), 'Standard Room');
        v_cat_keyword := public.pms_extract_category_keyword(v_cat_clean);
        v_rate_plan := COALESCE(NULLIF(BTRIM(v_elem->>'rate_plan'), ''), 'EP - Room Only');
        v_room_guest := COALESCE(NULLIF(BTRIM(v_elem->>'guest_name'), ''), 'Guest (' || v_channel || ')');
        v_adults := GREATEST(1, COALESCE((v_elem->>'adults')::INT, 2));
        v_children := GREATEST(0, COALESCE((v_elem->>'children')::INT, 0));
        v_amount := ROUND(GREATEST(0, COALESCE((v_elem->>'amount')::NUMERIC, 0)), 2);
        v_paid := ROUND(GREATEST(0, COALESCE((v_elem->>'paid')::NUMERIC, 0)), 2);
        v_due := ROUND(GREATEST(0, COALESCE((v_elem->>'due')::NUMERIC, v_amount - v_paid)), 2);
        v_commission := ROUND(GREATEST(0, COALESCE((v_elem->>'commission')::NUMERIC, 0)), 2);
        v_preferred_room := NULLIF(BTRIM(v_elem->>'preferred_room_number'), '');

        SELECT * INTO v_existing
        FROM public.reservations
        WHERE id = v_row_id
          AND hotel_id = v_hotel_id
        FOR UPDATE;
        v_has_existing := FOUND;

        IF v_has_existing AND UPPER(COALESCE(v_existing.status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'CHECKED_OUT', 'CHECKEDOUT') THEN
            v_final_status := UPPER(v_existing.status);
        ELSE
            v_final_status := 'CONFIRMED';
        END IF;

        v_allocated_room := NULL;
        v_allocated_type := NULL;

        -- 1. Respect explicit preferred room (e.g. backfill) if valid & unclaimed
        IF v_preferred_room IS NOT NULL AND NOT (v_preferred_room = ANY(v_claimed_rooms)) THEN
            SELECT r.room_number, r.type
            INTO v_allocated_room, v_allocated_type
            FROM public.rooms r
            WHERE r.hotel_id = v_hotel_id
              AND regexp_replace(r.room_number, '^Room\s*', '', 'i') = regexp_replace(v_preferred_room, '^Room\s*', '', 'i')
              AND COALESCE(UPPER(r.status), 'VACANT_READY') NOT IN ('MAINTENANCE', 'OUT_OF_ORDER', 'BLOCKED')
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.reservations res
                  WHERE res.hotel_id = v_hotel_id
                    AND res.id <> v_row_id
                    AND UPPER(COALESCE(res.status, 'CONFIRMED')) NOT IN ('CANCELLED', 'CANCELED', 'CHECKED_OUT', 'CHECKEDOUT', 'NO_SHOW')
                    AND res.check_in < v_check_out
                    AND res.check_out > v_check_in
                    AND COALESCE(NULLIF(BTRIM(res.room_number), ''), (regexp_match(COALESCE(res.room, ''), '\b(\d+)\b'))[1]) = r.room_number
              )
            LIMIT 1;
        END IF;

        -- 2. Keep already-assigned room on idempotent update / modify / checked-in stay if not colliding
        IF v_allocated_room IS NULL AND v_has_existing AND NULLIF(BTRIM(v_existing.room_number), '') IS NOT NULL THEN
            IF NOT (v_existing.room_number = ANY(v_claimed_rooms)) THEN
                IF v_final_status IN ('CHECKED_IN', 'CHECKEDIN', 'CHECKED_OUT', 'CHECKEDOUT') THEN
                    v_allocated_room := BTRIM(v_existing.room_number);
                    v_allocated_type := COALESCE(v_existing.room_type, v_cat_clean);
                ELSE
                    SELECT r.room_number, r.type
                    INTO v_allocated_room, v_allocated_type
                    FROM public.rooms r
                    WHERE r.hotel_id = v_hotel_id
                      AND regexp_replace(r.room_number, '^Room\s*', '', 'i') = regexp_replace(v_existing.room_number, '^Room\s*', '', 'i')
                      AND COALESCE(UPPER(r.status), 'VACANT_READY') NOT IN ('MAINTENANCE', 'OUT_OF_ORDER', 'BLOCKED')
                      AND NOT (
                          v_covers_today
                          AND COALESCE(UPPER(r.status), 'VACANT_READY') IN ('OCCUPIED', 'RESERVED')
                          AND COALESCE(r.booking_id, '') <> v_row_id
                      )
                      AND NOT EXISTS (
                          SELECT 1
                          FROM public.reservations res
                          WHERE res.hotel_id = v_hotel_id
                            AND res.id <> v_row_id
                            AND UPPER(COALESCE(res.status, 'CONFIRMED')) NOT IN ('CANCELLED', 'CANCELED', 'CHECKED_OUT', 'CHECKEDOUT', 'NO_SHOW')
                            AND res.check_in < v_check_out
                            AND res.check_out > v_check_in
                            AND COALESCE(NULLIF(BTRIM(res.room_number), ''), (regexp_match(COALESCE(res.room, ''), '\b(\d+)\b'))[1]) = r.room_number
                      )
                    LIMIT 1;
                END IF;
            END IF;
        END IF;

        -- 3. Allocate best free physical room (matching category first, then free fallback)
        IF v_allocated_room IS NULL THEN
            SELECT r.room_number, r.type
            INTO v_allocated_room, v_allocated_type
            FROM public.rooms r
            WHERE r.hotel_id = v_hotel_id
              AND NOT (r.room_number = ANY(v_claimed_rooms))
              AND COALESCE(UPPER(r.status), 'VACANT_READY') NOT IN ('MAINTENANCE', 'OUT_OF_ORDER', 'BLOCKED')
              AND NOT (
                  v_covers_today
                  AND COALESCE(UPPER(r.status), 'VACANT_READY') IN ('OCCUPIED', 'RESERVED')
                  AND COALESCE(r.booking_id, '') <> v_row_id
              )
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.reservations res
                  WHERE res.hotel_id = v_hotel_id
                    AND res.id <> v_row_id
                    AND UPPER(COALESCE(res.status, 'CONFIRMED')) NOT IN ('CANCELLED', 'CANCELED', 'CHECKED_OUT', 'CHECKEDOUT', 'NO_SHOW')
                    AND res.check_in < v_check_out
                    AND res.check_out > v_check_in
                    AND COALESCE(NULLIF(BTRIM(res.room_number), ''), (regexp_match(COALESCE(res.room, ''), '\b(\d+)\b'))[1]) = r.room_number
              )
            ORDER BY
              CASE
                  WHEN COALESCE(r.type, '') ILIKE '%' || v_cat_keyword || '%'
                       OR v_cat_clean ILIKE '%' || COALESCE(NULLIF(BTRIM(r.type), ''), '__none__') || '%'
                  THEN 0
                  ELSE 1
              END ASC,
              CASE WHEN COALESCE(UPPER(r.status), 'VACANT_READY') = 'VACANT_READY' THEN 0 ELSE 1 END ASC,
              r.room_number ASC
            LIMIT 1;
        END IF;

        IF v_allocated_room IS NOT NULL THEN
            v_claimed_rooms := array_append(v_claimed_rooms, v_allocated_room);
            v_room_label := 'Room ' || v_allocated_room;
        ELSE
            v_room_label := 'Unassigned (' || v_cat_clean || ')';
        END IF;

        v_payment_status := CASE
            WHEN v_pah OR v_paid <= 0 THEN 'PENDING'
            WHEN v_paid >= v_amount AND v_amount > 0 THEN 'PAID'
            WHEN v_paid > 0 THEN 'PARTIAL'
            ELSE 'PENDING'
        END;

        v_room_note := CONCAT(
            'OTA Booking ', v_booking_id,
            CASE WHEN v_total_rooms > 1 THEN CONCAT(' (Room ', v_idx, '/', v_total_rooms, ')') ELSE '' END,
            ' via ', v_channel, ' (', v_check_in::TEXT, ' -> ', v_check_out::TEXT, '). ',
            CASE WHEN v_allocated_room IS NOT NULL THEN 'Reserved ' || v_room_label ELSE 'Pending physical room assignment' END,
            '.'
        );

        INSERT INTO public.reservations (
            id,
            hotel_id,
            guest,
            guest_email,
            guest_phone,
            guest_country,
            room,
            room_number,
            room_type,
            rate_plan,
            check_in,
            check_out,
            nights,
            adults,
            children,
            amount,
            paid,
            due,
            advance_paid,
            payment_mode,
            payment_ref,
            payment,
            status,
            source,
            cm_booking_id,
            room_index,
            total_rooms,
            pah,
            ota_commission,
            special_requests,
            notes,
            raw_payload,
            created_at,
            updated_at
        )
        VALUES (
            v_row_id,
            v_hotel_id,
            v_room_guest,
            v_guest_email,
            v_guest_phone,
            v_guest_country,
            v_room_label,
            v_allocated_room,
            v_cat_clean,
            v_rate_plan,
            v_check_in,
            v_check_out,
            v_nights,
            v_adults,
            v_children,
            v_amount,
            v_paid,
            v_due,
            v_paid,
            v_payment_mode,
            v_payment_ref,
            v_payment_status,
            v_final_status,
            v_source,
            v_cm_id,
            v_idx,
            v_total_rooms,
            v_pah,
            v_commission,
            v_special_requests,
            v_room_note,
            CASE WHEN v_idx = 1 THEN v_raw_payload ELSE NULL END,
            NOW(),
            NOW()
        )
        ON CONFLICT (id) DO UPDATE SET
            hotel_id = EXCLUDED.hotel_id,
            guest = CASE
                WHEN reservations.guest IS NOT NULL AND BTRIM(reservations.guest) <> '' AND UPPER(COALESCE(reservations.status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'CHECKED_OUT', 'CHECKEDOUT')
                THEN reservations.guest
                ELSE EXCLUDED.guest
            END,
            guest_email = COALESCE(EXCLUDED.guest_email, reservations.guest_email),
            guest_phone = COALESCE(EXCLUDED.guest_phone, reservations.guest_phone),
            guest_country = COALESCE(EXCLUDED.guest_country, reservations.guest_country),
            room = EXCLUDED.room,
            room_number = EXCLUDED.room_number,
            room_type = EXCLUDED.room_type,
            rate_plan = EXCLUDED.rate_plan,
            check_in = EXCLUDED.check_in,
            check_out = EXCLUDED.check_out,
            nights = EXCLUDED.nights,
            adults = EXCLUDED.adults,
            children = EXCLUDED.children,
            amount = EXCLUDED.amount,
            paid = EXCLUDED.paid,
            due = EXCLUDED.due,
            advance_paid = EXCLUDED.advance_paid,
            payment_mode = EXCLUDED.payment_mode,
            payment_ref = EXCLUDED.payment_ref,
            payment = EXCLUDED.payment,
            status = EXCLUDED.status,
            source = EXCLUDED.source,
            cm_booking_id = EXCLUDED.cm_booking_id,
            room_index = EXCLUDED.room_index,
            total_rooms = EXCLUDED.total_rooms,
            pah = EXCLUDED.pah,
            ota_commission = EXCLUDED.ota_commission,
            special_requests = EXCLUDED.special_requests,
            notes = EXCLUDED.notes,
            raw_payload = COALESCE(EXCLUDED.raw_payload, reservations.raw_payload),
            updated_at = NOW();

        v_allocated_json := v_allocated_json || jsonb_build_array(
            jsonb_build_object(
                'id', v_row_id,
                'roomIndex', v_idx,
                'totalRooms', v_total_rooms,
                'roomNumber', v_allocated_room,
                'roomType', v_cat_clean,
                'guest', v_room_guest,
                'amount', v_amount,
                'paid', v_paid,
                'status', v_final_status
            )
        );
    END LOOP;

    -- If a booking modification reduced room count (e.g. 3 rooms -> 2 rooms), cancel surplus rows and free rooms
    SELECT COALESCE(array_agg(r.id), ARRAY[]::TEXT[])
    INTO v_surplus_ids
    FROM public.reservations r
    WHERE r.hotel_id = v_hotel_id
      AND left(r.id, v_prefix_len) = v_prefix
      AND substring(r.id from v_prefix_len + 1) ~ '^[0-9]+$'
      AND (substring(r.id from v_prefix_len + 1))::INT > v_total_rooms
      AND UPPER(COALESCE(r.status, '')) NOT IN ('CHECKED_OUT', 'CHECKEDOUT', 'CANCELLED', 'CANCELED');

    IF array_length(v_surplus_ids, 1) IS NOT NULL THEN
        UPDATE public.reservations
        SET status = 'CANCELLED',
            total_rooms = v_total_rooms,
            notes = CONCAT('Room removed by modify webhook via ', v_channel, ' (', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), ')'),
            updated_at = NOW()
        WHERE hotel_id = v_hotel_id
          AND id = ANY(v_surplus_ids);

        UPDATE public.rooms
        SET status = 'VACANT_READY',
            housekeeping = 'Clean',
            guest = NULL,
            booking_id = NULL,
            check_out = NULL,
            is_ota_locked = FALSE,
            ota_channel = NULL,
            updated_at = NOW()
        WHERE hotel_id = v_hotel_id
          AND booking_id = ANY(v_surplus_ids);
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'bookingId', v_booking_id,
        'cmBookingId', v_cm_id,
        'totalRooms', v_total_rooms,
        'coversToday', v_covers_today,
        'allocatedRooms', v_allocated_json
    );
END;
$$;

-- Admin UI 1-call Group Status RPC (Check In All / Check Out All / Cancel All for multi-room bookings)
CREATE OR REPLACE FUNCTION public.admin_group_reservation_status(
    p_hotel_id TEXT,
    p_booking_id TEXT,
    p_cm_booking_id TEXT DEFAULT NULL,
    p_new_status TEXT DEFAULT 'CHECKED_IN'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hotel_id TEXT := NULLIF(BTRIM(p_hotel_id), '');
    v_booking_id TEXT := NULLIF(BTRIM(p_booking_id), '');
    v_cm_id TEXT := NULLIF(BTRIM(p_cm_booking_id), '');
    v_target_status TEXT := UPPER(BTRIM(COALESCE(p_new_status, '')));
    v_today DATE := public.pms_business_today();
    v_prefix TEXT;
    v_prefix_len INT;
    v_rec public.reservations%ROWTYPE;
    v_updated_ids TEXT[] := ARRAY[]::TEXT[];
    v_updated_rooms TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF v_hotel_id IS NULL OR (v_booking_id IS NULL AND v_cm_id IS NULL) THEN
        RAISE EXCEPTION 'hotel_id and booking_id/cm_booking_id are required';
    END IF;
    IF v_target_status NOT IN ('CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'CONFIRMED') THEN
        RAISE EXCEPTION 'Unsupported group status transition: %', v_target_status;
    END IF;

    IF v_booking_id IS NOT NULL THEN
        v_prefix := v_booking_id || '-R';
        v_prefix_len := length(v_prefix);
    END IF;

    FOR v_rec IN
        SELECT *
        FROM public.reservations r
        WHERE r.hotel_id = v_hotel_id
          AND (
              (v_cm_id IS NOT NULL AND r.cm_booking_id = v_cm_id)
              OR (
                  v_booking_id IS NOT NULL AND (
                      r.id = v_booking_id
                      OR (left(r.id, v_prefix_len) = v_prefix AND substring(r.id from v_prefix_len + 1) ~ '^[0-9]+$')
                  )
              )
          )
        ORDER BY r.room_index ASC, r.id ASC
        FOR UPDATE
    LOOP
        IF v_target_status = 'CHECKED_IN' THEN
            IF COALESCE(v_rec.check_in, v_today) > v_today THEN
                RAISE EXCEPTION 'Cannot check in future reservation #% (check-in is %).', v_rec.id, v_rec.check_in;
            END IF;
            IF UPPER(COALESCE(v_rec.status, 'CONFIRMED')) IN ('CONFIRMED', 'PENDING', 'RESERVED') THEN
                UPDATE public.reservations
                SET status = 'CHECKED_IN',
                    updated_at = NOW()
                WHERE id = v_rec.id AND hotel_id = v_hotel_id;

                v_updated_ids := array_append(v_updated_ids, v_rec.id);
                IF v_rec.room_number IS NOT NULL THEN
                    v_updated_rooms := array_append(v_updated_rooms, v_rec.room_number);
                END IF;
            END IF;
        ELSIF v_target_status = 'CHECKED_OUT' THEN
            IF UPPER(COALESCE(v_rec.status, '')) IN ('CHECKED_IN', 'CHECKEDIN', 'OCCUPIED') THEN
                UPDATE public.reservations
                SET status = 'CHECKED_OUT',
                    updated_at = NOW()
                WHERE id = v_rec.id AND hotel_id = v_hotel_id;

                v_updated_ids := array_append(v_updated_ids, v_rec.id);
                IF v_rec.room_number IS NOT NULL THEN
                    v_updated_rooms := array_append(v_updated_rooms, v_rec.room_number);
                END IF;
            END IF;
        ELSIF v_target_status = 'CANCELLED' THEN
            IF UPPER(COALESCE(v_rec.status, '')) NOT IN ('CHECKED_OUT', 'CHECKEDOUT', 'CANCELLED', 'CANCELED') THEN
                UPDATE public.reservations
                SET status = 'CANCELLED',
                    updated_at = NOW()
                WHERE id = v_rec.id AND hotel_id = v_hotel_id;

                v_updated_ids := array_append(v_updated_ids, v_rec.id);
                IF v_rec.room_number IS NOT NULL THEN
                    v_updated_rooms := array_append(v_updated_rooms, v_rec.room_number);
                END IF;
            END IF;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'status', v_target_status,
        'updatedIds', COALESCE(to_jsonb(v_updated_ids), '[]'::jsonb),
        'updatedRooms', COALESCE(to_jsonb(v_updated_rooms), '[]'::jsonb),
        'updatedCount', COALESCE(array_length(v_updated_ids, 1), 0)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.pms_extract_category_keyword(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pms_extract_category_keyword(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.aiosell_cancel_booking(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.aiosell_cancel_booking(TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.aiosell_upsert_multiroom_booking(TEXT, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.aiosell_upsert_multiroom_booking(TEXT, JSONB, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.admin_group_reservation_status(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_group_reservation_status(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- ============================================================================
-- Live Data Repair for Shivanandi Vista Multi-Room Bookings & Today's Arrivals
-- ============================================================================
DO $$
DECLARE
    v_today DATE := public.pms_business_today();
    v_existing_586 RECORD;
    v_existing_553 RECORD;
    v_free_deluxe TEXT;
    v_arr RECORD;
BEGIN
    -- 1. Backfill Booking 5868763986 (Nandita Raj, 2026-12-04 -> 2026-12-05, 3 Standard Double Rooms)
    SELECT * INTO v_existing_586
    FROM public.reservations
    WHERE hotel_id = 'shivanandi-vista' AND id = '5868763986';

    IF FOUND AND UPPER(COALESCE(v_existing_586.status, '')) NOT IN ('CANCELLED', 'CANCELED') THEN
        PERFORM public.aiosell_upsert_multiroom_booking(
            'shivanandi-vista',
            jsonb_build_object(
                'booking_id', '5868763986',
                'cm_booking_id', '5868763986',
                'channel', 'booking.com',
                'source', 'booking.com (Aiosell Channel Manager)',
                'action', 'book',
                'check_in', '2026-12-04',
                'check_out', '2026-12-05',
                'nights', 1,
                'guest_email', COALESCE(v_existing_586.guest_email, 'nraj.467275@guest.booking.com'),
                'guest_phone', v_existing_586.guest_phone,
                'guest_country', COALESCE(v_existing_586.guest_country, 'IN'),
                'special_requests', COALESCE(v_existing_586.special_requests, '** THIS RESERVATION HAS BEEN PRE-PAID ** BOOKING NOTE : Payment charge is INR 87.759'),
                'pah', FALSE,
                'payment_mode', 'OTA Prepaid',
                'payment_ref', '5868763986'
            ),
            jsonb_build_array(
                jsonb_build_object(
                    'room_index', 1,
                    'room_category', 'Standard Room',
                    'rate_plan', 'EP - Room Only',
                    'guest_name', COALESCE(NULLIF(BTRIM(v_existing_586.guest), ''), 'Nandita Raj'),
                    'adults', 2,
                    'children', 0,
                    'amount', 1470.00,
                    'paid', 1470.00,
                    'due', 0.00,
                    'commission', 210.00,
                    'preferred_room_number', COALESCE(NULLIF(BTRIM(v_existing_586.room_number), ''), '105')
                ),
                jsonb_build_object(
                    'room_index', 2,
                    'room_category', 'Standard Room',
                    'rate_plan', 'EP - Room Only',
                    'guest_name', 'Madhusudhan',
                    'adults', 2,
                    'children', 0,
                    'amount', 1470.00,
                    'paid', 1470.00,
                    'due', 0.00,
                    'commission', 210.00,
                    'preferred_room_number', '104'
                ),
                jsonb_build_object(
                    'room_index', 3,
                    'room_category', 'Standard Room',
                    'rate_plan', 'EP - Room Only',
                    'guest_name', 'Shivshankar',
                    'adults', 2,
                    'children', 0,
                    'amount', 1470.00,
                    'paid', 1470.00,
                    'due', 0.00,
                    'commission', 210.00,
                    'preferred_room_number', '205'
                )
            )
        );
    END IF;

    -- 2. Backfill Booking 5538686958 (rhian mehta, 2026-12-05 -> 2026-12-06, 1 Deluxe + 1 Standard)
    SELECT * INTO v_existing_553
    FROM public.reservations
    WHERE hotel_id = 'shivanandi-vista' AND id = '5538686958';

    IF FOUND AND UPPER(COALESCE(v_existing_553.status, '')) NOT IN ('CANCELLED', 'CANCELED') THEN
        PERFORM public.aiosell_upsert_multiroom_booking(
            'shivanandi-vista',
            jsonb_build_object(
                'booking_id', '5538686958',
                'cm_booking_id', '5538686958',
                'channel', 'booking.com',
                'source', 'booking.com (Aiosell Channel Manager)',
                'action', 'book',
                'check_in', '2026-12-05',
                'check_out', '2026-12-06',
                'nights', 1,
                'guest_email', COALESCE(v_existing_553.guest_email, 'rmehta.647612@guest.booking.com'),
                'guest_phone', v_existing_553.guest_phone,
                'guest_country', COALESCE(v_existing_553.guest_country, 'GB'),
                'special_requests', COALESCE(v_existing_553.special_requests, '** THIS RESERVATION HAS BEEN PRE-PAID ** BOOKING NOTE : Payment charge is INR 80.86365'),
                'pah', FALSE,
                'payment_mode', 'OTA Prepaid',
                'payment_ref', '5538686958'
            ),
            jsonb_build_array(
                jsonb_build_object(
                    'room_index', 1,
                    'room_category', 'Deluxe Room',
                    'rate_plan', 'deluxe-s-ep',
                    'guest_name', COALESCE(NULLIF(BTRIM(v_existing_553.guest), ''), 'rhian mehta'),
                    'adults', 2,
                    'children', 0,
                    'amount', 2362.50,
                    'paid', 2362.50,
                    'due', 0.00,
                    'commission', 290.25,
                    'preferred_room_number', COALESCE(NULLIF(BTRIM(v_existing_553.room_number), ''), '101')
                ),
                jsonb_build_object(
                    'room_index', 2,
                    'room_category', 'Standard Room',
                    'rate_plan', 'EP - Room Only',
                    'guest_name', COALESCE(NULLIF(BTRIM(v_existing_553.guest), ''), 'rhian mehta'),
                    'adults', 2,
                    'children', 0,
                    'amount', 1701.00,
                    'paid', 1701.00,
                    'due', 0.00,
                    'commission', 290.25,
                    'preferred_room_number', '105'
                )
            )
        );
    END IF;

    -- 3. Resolve Expedia concurrent race double-assignment for Dhruba Chandra (2616542173 & 2616542174 both on 101 for 2026-12-20)
    IF EXISTS (
        SELECT 1 FROM public.reservations a
        JOIN public.reservations b ON a.hotel_id = b.hotel_id
        WHERE a.hotel_id = 'shivanandi-vista'
          AND a.id = '2616542173'
          AND b.id = '2616542174'
          AND a.room_number = '101'
          AND b.room_number = '101'
          AND UPPER(COALESCE(b.status, '')) NOT IN ('CANCELLED', 'CANCELED')
    ) THEN
        SELECT r.room_number INTO v_free_deluxe
        FROM public.rooms r
        WHERE r.hotel_id = 'shivanandi-vista'
          AND r.type ILIKE '%Deluxe%'
          AND r.room_number <> '101'
          AND COALESCE(UPPER(r.status), 'VACANT_READY') NOT IN ('MAINTENANCE', 'OUT_OF_ORDER', 'BLOCKED')
          AND NOT EXISTS (
              SELECT 1 FROM public.reservations res
              WHERE res.hotel_id = 'shivanandi-vista'
                AND res.id <> '2616542174'
                AND UPPER(COALESCE(res.status, 'CONFIRMED')) NOT IN ('CANCELLED', 'CANCELED', 'CHECKED_OUT', 'CHECKEDOUT', 'NO_SHOW')
                AND res.check_in < '2026-12-21'::DATE
                AND res.check_out > '2026-12-20'::DATE
                AND res.room_number = r.room_number
          )
        ORDER BY r.room_number ASC
        LIMIT 1;

        IF v_free_deluxe IS NOT NULL THEN
            UPDATE public.reservations
            SET room_number = v_free_deluxe,
                room = 'Room ' || v_free_deluxe,
                notes = 'OTA Booking 2616542174 via Expedia (2026-12-20 -> 2026-12-21). Reserved Room ' || v_free_deluxe || '.',
                updated_at = NOW()
            WHERE hotel_id = 'shivanandi-vista' AND id = '2616542174';
        END IF;
    END IF;

    -- 4. Reconcile public.rooms for today's active/arriving bookings (e.g. Room 103 CHINNADURAI SUBRAMANIYAN)
    FOR v_arr IN
        SELECT res.*
        FROM public.reservations res
        WHERE res.hotel_id = 'shivanandi-vista'
          AND res.room_number IS NOT NULL
          AND BTRIM(res.room_number) <> ''
          AND COALESCE(res.check_in, v_today) <= v_today
          AND COALESCE(res.check_out, v_today + 1) > v_today
          AND UPPER(COALESCE(res.status, 'CONFIRMED')) IN ('CONFIRMED', 'RESERVED', 'PENDING', 'CHECKED_IN', 'CHECKEDIN')
        ORDER BY
          CASE WHEN UPPER(COALESCE(res.status, '')) IN ('CHECKED_IN', 'CHECKEDIN') THEN 0 ELSE 1 END ASC,
          res.check_in ASC
    LOOP
        UPDATE public.rooms
        SET status = CASE WHEN UPPER(COALESCE(v_arr.status, '')) IN ('CHECKED_IN', 'CHECKEDIN') THEN 'OCCUPIED' ELSE 'RESERVED' END,
            guest = v_arr.guest,
            booking_id = v_arr.id,
            check_out = v_arr.check_out,
            is_ota_locked = (COALESCE(v_arr.cm_booking_id, '') <> '' OR v_arr.source ILIKE '%Aiosell%'),
            ota_channel = CASE WHEN COALESCE(v_arr.cm_booking_id, '') <> '' OR v_arr.source ILIKE '%Aiosell%' THEN v_arr.source ELSE ota_channel END,
            updated_at = NOW()
        WHERE hotel_id = v_arr.hotel_id
          AND regexp_replace(room_number, '^Room\s*', '', 'i') = regexp_replace(v_arr.room_number, '^Room\s*', '', 'i')
          AND (
              COALESCE(UPPER(status), 'VACANT_READY') IN ('VACANT_READY', 'DIRTY')
              OR booking_id = v_arr.id
          );
    END LOOP;
END $$;
