-- ============================================================================
-- Backfill overnight multi-room booking 5330172003 (Mohammed Touheed, 2 Standard rooms)
-- and reconcile stale yesterday RESERVED rooms & today's clean arriving rooms
-- ============================================================================

DO $$
DECLARE
    v_today DATE := public.pms_business_today();
    v_existing_533 RECORD;
    v_arr RECORD;
BEGIN
    -- 1. Backfill Booking 5330172003 (Mohammed Touheed, 2026-12-05 -> 2026-12-06, 2 Standard rooms)
    SELECT * INTO v_existing_533
    FROM public.reservations
    WHERE hotel_id = 'shivanandi-vista' AND id = '5330172003';

    IF FOUND AND UPPER(COALESCE(v_existing_533.status, '')) NOT IN ('CANCELLED', 'CANCELED') THEN
        PERFORM public.aiosell_upsert_multiroom_booking(
            'shivanandi-vista',
            jsonb_build_object(
                'booking_id', '5330172003',
                'cm_booking_id', '5330172003',
                'channel', 'booking.com',
                'source', 'booking.com (Aiosell Channel Manager)',
                'action', 'book',
                'check_in', '2026-12-05',
                'check_out', '2026-12-06',
                'nights', 1,
                'guest_email', COALESCE(v_existing_533.guest_email, 'mtouhe.924247@guest.booking.com'),
                'guest_phone', v_existing_533.guest_phone,
                'guest_country', COALESCE(v_existing_533.guest_country, 'IN'),
                'special_requests', COALESCE(v_existing_533.special_requests, '** THIS RESERVATION HAS BEEN PRE-PAID ** BOOKING NOTE : Payment charge is INR 67.6998'),
                'pah', FALSE,
                'payment_mode', 'OTA Prepaid',
                'payment_ref', '5330172003'
            ),
            jsonb_build_array(
                jsonb_build_object(
                    'room_index', 1,
                    'room_category', 'Standard Room',
                    'rate_plan', 'EP - Room Only',
                    'guest_name', COALESCE(NULLIF(BTRIM(v_existing_533.guest), ''), 'Mohammed Touheed'),
                    'adults', 2,
                    'children', 0,
                    'amount', 1701.00,
                    'paid', 1701.00,
                    'due', 0.00,
                    'commission', 243.00,
                    'preferred_room_number', COALESCE(NULLIF(BTRIM(v_existing_533.room_number), ''), '106')
                ),
                jsonb_build_object(
                    'room_index', 2,
                    'room_category', 'Standard Room',
                    'rate_plan', 'EP - Room Only',
                    'guest_name', COALESCE(NULLIF(BTRIM(v_existing_533.guest), ''), 'Mohammed Touheed'),
                    'adults', 2,
                    'children', 0,
                    'amount', 1701.00,
                    'paid', 1701.00,
                    'due', 0.00,
                    'commission', 243.00
                )
            )
        );
    END IF;

    -- 2. Release expired RESERVED holds whose checkout <= today
    UPDATE public.rooms r
    SET status = 'VACANT_READY',
        housekeeping = 'Clean',
        guest = NULL,
        booking_id = NULL,
        check_out = NULL,
        is_ota_locked = FALSE,
        ota_channel = NULL,
        updated_at = NOW()
    WHERE r.hotel_id = 'shivanandi-vista'
      AND UPPER(COALESCE(r.status, '')) = 'RESERVED'
      AND r.check_out IS NOT NULL
      AND r.check_out <= v_today;

    -- 3. Sync clean VACANT_READY rooms with today's arriving/active stays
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
              UPPER(COALESCE(status, 'VACANT_READY')) = 'VACANT_READY'
              OR booking_id = v_arr.id
          );
    END LOOP;
END $$;
