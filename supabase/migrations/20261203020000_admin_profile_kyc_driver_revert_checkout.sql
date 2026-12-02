-- ============================================================================
-- Aavasa Enterprise PMS:
-- 1. Driver info (driver_name, driver_phone) & Customer ID photo/scan storage
--    (guest_id_photos JSONB + 1-byte has_id_photo flag for zero-egress lists)
-- 2. Atomic RPC: admin_update_reservation_profile (complete guest/booking edit
--    in 1 single DB round-trip, cascading to linked room & financial_invoices)
-- 3. Atomic RPC: admin_revert_checkout (safely reverts accidental CHECKED_OUT
--    back to CHECKED_IN or CONFIRMED and restores room state cleanly)
-- 4. Atomic RPC: admin_settle_reservation (settle or revert settlement in 1
--    call, blocking manual payment changes on Booking.com OTA reservations)
-- ============================================================================

-- 1. Lightweight schema additions on public.reservations
ALTER TABLE public.reservations
    ADD COLUMN IF NOT EXISTS driver_name TEXT,
    ADD COLUMN IF NOT EXISTS driver_phone TEXT,
    ADD COLUMN IF NOT EXISTS guest_id_photos JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS has_id_photo BOOLEAN NOT NULL DEFAULT FALSE;

-- Keep has_id_photo automatically aligned if guest_id_photos is updated directly
CREATE OR REPLACE FUNCTION public.trg_sync_reservation_has_id_photo()
RETURNS TRIGGER AS $$
BEGIN
    NEW.has_id_photo := (
        NEW.guest_id_photos IS NOT NULL
        AND jsonb_typeof(NEW.guest_id_photos) = 'array'
        AND jsonb_array_length(NEW.guest_id_photos) > 0
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_reservations_sync_has_id_photo ON public.reservations;
CREATE TRIGGER trg_reservations_sync_has_id_photo
BEFORE INSERT OR UPDATE OF guest_id_photos ON public.reservations
FOR EACH ROW
EXECUTE FUNCTION public.trg_sync_reservation_has_id_photo();

-- 2. Atomic RPC: Complete Guest & Reservation Profile Update (1 single API call)
CREATE OR REPLACE FUNCTION public.admin_update_reservation_profile(
    p_hotel_id TEXT,
    p_reservation_id TEXT,
    p_profile JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hotel_id TEXT := NULLIF(BTRIM(p_hotel_id), '');
    v_res_id TEXT := NULLIF(BTRIM(p_reservation_id), '');
    v_existing public.reservations%ROWTYPE;
    v_updated public.reservations%ROWTYPE;
    v_guest TEXT;
    v_phone TEXT;
    v_email TEXT;
    v_country TEXT;
    v_id_type TEXT;
    v_id_number TEXT;
    v_id_city TEXT;
    v_org TEXT;
    v_gstin TEXT;
    v_vip TEXT;
    v_notes TEXT;
    v_special_requests TEXT;
    v_driver_name TEXT;
    v_driver_phone TEXT;
    v_id_photos JSONB;
    v_has_photos_key BOOLEAN := (p_profile IS NOT NULL AND p_profile ? 'guest_id_photos');
BEGIN
    IF v_hotel_id IS NULL OR v_res_id IS NULL THEN
        RAISE EXCEPTION 'Hotel ID and Reservation ID are required.';
    END IF;

    IF p_profile IS NULL OR jsonb_typeof(p_profile) <> 'object' THEN
        RAISE EXCEPTION 'Profile payload must be a JSON object.';
    END IF;

    IF COALESCE(auth.role(), '') <> 'service_role' AND NOT public.has_hotel_access(v_hotel_id) THEN
        RAISE EXCEPTION 'Forbidden: Unauthorized tenant access.';
    END IF;

    SELECT * INTO v_existing
    FROM public.reservations
    WHERE id = v_res_id
      AND hotel_id = v_hotel_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation #% was not found for this property.', v_res_id;
    END IF;

    v_guest := CASE
        WHEN p_profile ? 'guest' THEN LEFT(NULLIF(BTRIM(p_profile->>'guest'), ''), 150)
        ELSE v_existing.guest
    END;
    IF v_guest IS NULL THEN
        RAISE EXCEPTION 'Customer name cannot be empty.';
    END IF;

    v_phone := CASE WHEN p_profile ? 'guest_phone' THEN LEFT(NULLIF(BTRIM(p_profile->>'guest_phone'), ''), 40) ELSE v_existing.guest_phone END;
    v_email := CASE WHEN p_profile ? 'guest_email' THEN LEFT(NULLIF(BTRIM(p_profile->>'guest_email'), ''), 160) ELSE v_existing.guest_email END;
    v_country := CASE WHEN p_profile ? 'guest_country' THEN LEFT(NULLIF(BTRIM(p_profile->>'guest_country'), ''), 80) ELSE v_existing.guest_country END;
    v_id_type := CASE WHEN p_profile ? 'guest_id_type' THEN LEFT(NULLIF(BTRIM(p_profile->>'guest_id_type'), ''), 80) ELSE v_existing.guest_id_type END;
    v_id_number := CASE WHEN p_profile ? 'guest_id_number' THEN LEFT(NULLIF(BTRIM(p_profile->>'guest_id_number'), ''), 80) ELSE v_existing.guest_id_number END;
    v_id_city := CASE WHEN p_profile ? 'guest_id_city' THEN LEFT(NULLIF(BTRIM(p_profile->>'guest_id_city'), ''), 120) ELSE v_existing.guest_id_city END;
    v_org := CASE WHEN p_profile ? 'organisation' THEN LEFT(NULLIF(BTRIM(p_profile->>'organisation'), ''), 150) ELSE v_existing.organisation END;
    v_gstin := CASE WHEN p_profile ? 'gstin' THEN LEFT(NULLIF(BTRIM(p_profile->>'gstin'), ''), 40) ELSE v_existing.gstin END;
    v_vip := CASE WHEN p_profile ? 'vip_tier' THEN LEFT(NULLIF(BTRIM(p_profile->>'vip_tier'), ''), 40) ELSE v_existing.vip_tier END;
    v_notes := CASE WHEN p_profile ? 'notes' THEN LEFT(NULLIF(BTRIM(p_profile->>'notes'), ''), 1000) ELSE v_existing.notes END;
    v_special_requests := CASE WHEN p_profile ? 'special_requests' THEN LEFT(NULLIF(BTRIM(p_profile->>'special_requests'), ''), 1000) ELSE v_existing.special_requests END;
    v_driver_name := CASE WHEN p_profile ? 'driver_name' THEN LEFT(NULLIF(BTRIM(p_profile->>'driver_name'), ''), 120) ELSE v_existing.driver_name END;
    v_driver_phone := CASE WHEN p_profile ? 'driver_phone' THEN LEFT(NULLIF(BTRIM(p_profile->>'driver_phone'), ''), 40) ELSE v_existing.driver_phone END;

    IF v_has_photos_key THEN
        IF jsonb_typeof(p_profile->'guest_id_photos') = 'array' THEN
            -- Guard against oversized payloads on Free Tier (max 3 compressed photos)
            IF jsonb_array_length(p_profile->'guest_id_photos') > 3 THEN
                RAISE EXCEPTION 'Maximum 3 ID photos are allowed per booking.';
            END IF;
            v_id_photos := p_profile->'guest_id_photos';
        ELSE
            v_id_photos := '[]'::jsonb;
        END IF;
    ELSE
        v_id_photos := COALESCE(v_existing.guest_id_photos, '[]'::jsonb);
    END IF;

    UPDATE public.reservations
    SET guest = v_guest,
        guest_phone = v_phone,
        guest_email = v_email,
        guest_country = v_country,
        guest_id_type = v_id_type,
        guest_id_number = v_id_number,
        guest_id_city = v_id_city,
        id_city = v_id_city,
        organisation = v_org,
        gstin = v_gstin,
        vip_tier = v_vip,
        notes = v_notes,
        special_requests = v_special_requests,
        driver_name = v_driver_name,
        driver_phone = v_driver_phone,
        guest_id_photos = v_id_photos,
        has_id_photo = (jsonb_typeof(v_id_photos) = 'array' AND jsonb_array_length(v_id_photos) > 0),
        updated_at = NOW()
    WHERE id = v_res_id
      AND hotel_id = v_hotel_id
    RETURNING * INTO v_updated;

    -- Cascade updated guest name to actively linked room
    IF v_guest IS DISTINCT FROM v_existing.guest THEN
        UPDATE public.rooms
        SET guest = v_guest,
            updated_at = NOW()
        WHERE hotel_id = v_hotel_id
          AND booking_id = v_res_id;
    END IF;

    -- Cascade guest name & phone to saved invoices/folios
    IF v_guest IS DISTINCT FROM v_existing.guest OR v_phone IS DISTINCT FROM v_existing.guest_phone THEN
        UPDATE public.financial_invoices
        SET client_name = v_guest,
            client_phone = COALESCE(v_phone, client_phone),
            updated_at = NOW()
        WHERE hotel_id = v_hotel_id
          AND reservation_id = v_res_id;
    END IF;

    RETURN jsonb_build_object(
        'id', v_updated.id,
        'hotel_id', v_updated.hotel_id,
        'guest', v_updated.guest,
        'guest_phone', v_updated.guest_phone,
        'guest_email', v_updated.guest_email,
        'guest_country', v_updated.guest_country,
        'guest_id_type', v_updated.guest_id_type,
        'guest_id_number', v_updated.guest_id_number,
        'guest_id_city', v_updated.guest_id_city,
        'organisation', v_updated.organisation,
        'gstin', v_updated.gstin,
        'vip_tier', v_updated.vip_tier,
        'notes', v_updated.notes,
        'special_requests', v_updated.special_requests,
        'driver_name', v_updated.driver_name,
        'driver_phone', v_updated.driver_phone,
        'has_id_photo', v_updated.has_id_photo,
        'updated_at', v_updated.updated_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_reservation_profile(TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_reservation_profile(TEXT, TEXT, JSONB) TO authenticated, service_role;

-- 3. Atomic RPC: Revert Checkout (CHECKED_OUT -> CHECKED_IN or CONFIRMED)
CREATE OR REPLACE FUNCTION public.admin_revert_checkout(
    p_hotel_id TEXT,
    p_reservation_id TEXT,
    p_target_status TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hotel_id TEXT := NULLIF(BTRIM(p_hotel_id), '');
    v_res_id TEXT := NULLIF(BTRIM(p_reservation_id), '');
    v_today DATE := public.pms_business_today();
    v_res public.reservations%ROWTYPE;
    v_room public.rooms%ROWTYPE;
    v_clean_room TEXT;
    v_next_status TEXT;
    v_new_room_status TEXT := NULL;
    v_now_iso TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
    IF v_hotel_id IS NULL OR v_res_id IS NULL THEN
        RAISE EXCEPTION 'Hotel ID and Reservation ID are required.';
    END IF;

    IF COALESCE(auth.role(), '') <> 'service_role' AND NOT public.has_hotel_access(v_hotel_id) THEN
        RAISE EXCEPTION 'Forbidden: Unauthorized tenant access.';
    END IF;

    SELECT * INTO v_res
    FROM public.reservations
    WHERE id = v_res_id
      AND hotel_id = v_hotel_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation #% was not found for this property.', v_res_id;
    END IF;

    IF UPPER(COALESCE(v_res.status, '')) NOT IN ('CHECKED_OUT', 'CHECKEDOUT') THEN
        RAISE EXCEPTION 'Reservation #% is currently %, not CHECKED_OUT.', v_res_id, COALESCE(v_res.status, 'UNKNOWN');
    END IF;

    v_clean_room := COALESCE(
        NULLIF(regexp_replace(COALESCE(v_res.room_number, ''), '^Room\s*', '', 'i'), ''),
        (regexp_match(COALESCE(v_res.room, ''), '\b(\d+)\b'))[1],
        NULLIF(BTRIM(COALESCE(v_res.room, '')), '')
    );

    -- Determine safe target status
    IF UPPER(COALESCE(p_target_status, '')) IN ('CONFIRMED', 'RESERVED') THEN
        v_next_status := 'CONFIRMED';
    ELSIF v_res.check_in IS NOT NULL AND v_res.check_in > v_today AND v_res.actual_check_in_time IS NULL THEN
        v_next_status := 'CONFIRMED';
    ELSE
        v_next_status := 'CHECKED_IN';
    END IF;

    -- Lock and verify physical room availability before restoring to CHECKED_IN / today's RESERVED
    IF v_clean_room IS NOT NULL THEN
        SELECT * INTO v_room
        FROM public.rooms
        WHERE hotel_id = v_hotel_id
          AND regexp_replace(room_number, '^Room\s*', '', 'i') = v_clean_room
        FOR UPDATE;

        IF FOUND THEN
            IF v_next_status = 'CHECKED_IN'
               AND UPPER(COALESCE(v_room.status, 'VACANT_READY')) IN ('OCCUPIED', 'RESERVED')
               AND COALESCE(v_room.booking_id, '') <> ''
               AND v_room.booking_id <> v_res_id THEN
                RAISE EXCEPTION 'Room #% is currently occupied/reserved by booking #% (%). Shift or free that room first.',
                    v_clean_room, v_room.booking_id, COALESCE(v_room.guest, 'another guest');
            END IF;
        END IF;
    END IF;

    UPDATE public.reservations
    SET status = v_next_status,
        actual_check_out_time = NULL,
        actual_check_in_time = CASE
            WHEN v_next_status = 'CONFIRMED' THEN NULL
            ELSE COALESCE(NULLIF(BTRIM(actual_check_in_time), ''), v_now_iso)
        END,
        updated_at = NOW()
    WHERE id = v_res_id
      AND hotel_id = v_hotel_id
    RETURNING * INTO v_res;

    -- Restore room state cleanly if applicable
    IF v_clean_room IS NOT NULL AND v_room.id IS NOT NULL THEN
        IF v_next_status = 'CHECKED_IN' THEN
            v_new_room_status := 'OCCUPIED';
            UPDATE public.rooms
            SET status = 'OCCUPIED',
                housekeeping = 'Clean',
                guest = v_res.guest,
                booking_id = v_res.id,
                check_out = v_res.check_out,
                updated_at = NOW()
            WHERE id = v_room.id;
        ELSIF v_next_status = 'CONFIRMED'
              AND COALESCE(v_res.check_in, v_today) <= v_today
              AND COALESCE(v_res.check_out, v_today + 1) > v_today
              AND UPPER(COALESCE(v_room.status, 'VACANT_READY')) NOT IN ('OCCUPIED', 'MAINTENANCE', 'OUT_OF_ORDER', 'BLOCKED') THEN
            v_new_room_status := 'RESERVED';
            UPDATE public.rooms
            SET status = 'RESERVED',
                guest = v_res.guest,
                booking_id = v_res.id,
                check_out = v_res.check_out,
                updated_at = NOW()
            WHERE id = v_room.id;
        ELSIF v_next_status = 'CONFIRMED' AND UPPER(COALESCE(v_room.status, '')) = 'DIRTY' THEN
            v_new_room_status := 'VACANT_READY';
            UPDATE public.rooms
            SET status = 'VACANT_READY',
                housekeeping = 'Clean',
                updated_at = NOW()
            WHERE id = v_room.id;
        END IF;

        -- Remove pending auto-generated checkout turnover task for this room
        DELETE FROM public.housekeeping_tasks
        WHERE hotel_id = v_hotel_id
          AND regexp_replace(room_number, '^Room\s*', '', 'i') = v_clean_room
          AND status = 'PENDING'
          AND (
              notes ILIKE '%' || v_res_id || '%'
              OR notes ILIKE '%' || COALESCE(v_res.guest, '___') || '%'
              OR task_type ILIKE '%Checkout Turnover%'
              OR task_type ILIKE '%Departure Clean%'
          );
    END IF;

    RETURN jsonb_build_object(
        'reservation_id', v_res.id,
        'status', v_res.status,
        'actual_check_in_time', v_res.actual_check_in_time,
        'actual_check_out_time', v_res.actual_check_out_time,
        'room_number', v_clean_room,
        'room_status', COALESCE(v_new_room_status, v_room.status)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_revert_checkout(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_revert_checkout(TEXT, TEXT, TEXT) TO authenticated, service_role;

-- 4. Atomic RPC: Settle or Revert Settlement (1 single API call)
CREATE OR REPLACE FUNCTION public.admin_settle_reservation(
    p_hotel_id TEXT,
    p_reservation_id TEXT,
    p_settle BOOLEAN DEFAULT TRUE,
    p_payment_mode TEXT DEFAULT 'UPI',
    p_payment_ref TEXT DEFAULT NULL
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
    v_amount NUMERIC := 0;
    v_paid NUMERIC := 0;
    v_due NUMERIC := 0;
    v_pay_status TEXT := 'PENDING';
    v_mode TEXT := COALESCE(NULLIF(BTRIM(p_payment_mode), ''), 'UPI');
BEGIN
    IF v_hotel_id IS NULL OR v_res_id IS NULL THEN
        RAISE EXCEPTION 'Hotel ID and Reservation ID are required.';
    END IF;

    IF COALESCE(auth.role(), '') <> 'service_role' AND NOT public.has_hotel_access(v_hotel_id) THEN
        RAISE EXCEPTION 'Forbidden: Unauthorized tenant access.';
    END IF;

    SELECT * INTO v_res
    FROM public.reservations
    WHERE id = v_res_id
      AND hotel_id = v_hotel_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation #% was not found for this property.', v_res_id;
    END IF;

    IF LOWER(COALESCE(v_res.source, '')) LIKE '%booking.com%'
       OR LOWER(COALESCE(v_res.source, '')) LIKE '%bookingcom%' THEN
        RAISE EXCEPTION 'Manual payment settlement is disabled for Booking.com reservations.';
    END IF;

    IF UPPER(COALESCE(v_res.status, '')) IN ('CANCELLED', 'CANCELED', 'NO_SHOW') THEN
        RAISE EXCEPTION 'Cannot settle a cancelled reservation.';
    END IF;

    v_amount := GREATEST(0, COALESCE(v_res.amount, 0));

    IF COALESCE(p_settle, TRUE) THEN
        v_paid := v_amount;
        v_due := 0;
        v_pay_status := 'PAID';
    ELSE
        v_paid := 0;
        v_due := v_amount;
        v_pay_status := 'PENDING';
    END IF;

    UPDATE public.reservations
    SET paid = v_paid,
        due = v_due,
        payment = v_pay_status,
        payment_mode = CASE WHEN COALESCE(p_settle, TRUE) THEN v_mode ELSE payment_mode END,
        payment_ref = CASE WHEN COALESCE(p_settle, TRUE) AND NULLIF(BTRIM(p_payment_ref), '') IS NOT NULL THEN BTRIM(p_payment_ref) ELSE payment_ref END,
        updated_at = NOW()
    WHERE id = v_res_id
      AND hotel_id = v_hotel_id
    RETURNING * INTO v_res;

    -- Keep saved financial invoice aligned if present
    UPDATE public.financial_invoices
    SET paid_amount = v_paid,
        payment_mode = COALESCE(v_res.payment_mode, payment_mode),
        status = CASE WHEN v_pay_status = 'PAID' THEN 'SETTLED' ELSE 'PENDING' END,
        updated_at = NOW()
    WHERE hotel_id = v_hotel_id
      AND reservation_id = v_res_id;

    RETURN jsonb_build_object(
        'id', v_res.id,
        'amount', v_amount,
        'paid', v_res.paid,
        'due', v_res.due,
        'payment', v_res.payment,
        'payment_mode', v_res.payment_mode,
        'payment_ref', v_res.payment_ref
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_settle_reservation(TEXT, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_settle_reservation(TEXT, TEXT, BOOLEAN, TEXT, TEXT) TO authenticated, service_role;
