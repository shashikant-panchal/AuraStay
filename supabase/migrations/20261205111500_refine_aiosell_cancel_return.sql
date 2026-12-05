-- Capture unlocked physical room numbers before trg_reservation_room_sync clears rooms.booking_id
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
        -- Capture physical rooms currently locked by these reservations before UPDATE triggers release them
        SELECT COALESCE(array_agg(DISTINCT room_number ORDER BY room_number), ARRAY[]::TEXT[])
        INTO v_unlocked_rooms
        FROM public.rooms
        WHERE hotel_id = v_hotel_id
          AND booking_id = ANY(v_target_ids);

        UPDATE public.reservations
        SET status = v_status,
            notes = CONCAT(
                CASE WHEN v_status = 'NO_SHOW' THEN 'Marked No-Show' ELSE 'Cancelled' END,
                ' via ', v_channel, ' webhook (', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), ')'
            ),
            updated_at = NOW()
        WHERE hotel_id = v_hotel_id
          AND id = ANY(v_target_ids)
          AND UPPER(COALESCE(status, '')) NOT IN ('CHECKED_OUT', 'CHECKEDOUT', 'CANCELLED', 'CANCELED', 'NO_SHOW');

        GET DIAGNOSTICS v_cancelled_count = ROW_COUNT;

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
          AND booking_id = ANY(v_target_ids);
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
