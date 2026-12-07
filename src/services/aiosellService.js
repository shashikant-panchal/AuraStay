/**
 * Aiosell Channel Manager API & Supabase Edge Function Sync Service for AuraStay HMS
 * Strictly implements the specification from https://apidocs.aiosell.com
 * Base URL: https://live.aiosell.com/api/v2/cm
 * Edge Function URL: https://pdsfctfixxfazchamznm.supabase.co/functions/v1/aiosell-webhook
 */

import { supabase, isSupabaseConfigured, supabaseUrl, supabaseAnonKey, getAuthHeaders } from '../lib/supabase';
import { invalidateCache } from '../lib/queryCache';

export const PMS_API_URL = `${supabaseUrl}/functions/v1/pms-api`;

export const AIOSELL_LIVE_ROOM_IDS = [
  'standard',
  'deluxe',
  'executive',
  'penthouse'
];

export const AIOSELL_LIVE_RATE_PLANS = [
  { code: 'standard-s-cp', name: 'Standard Single CP', roomCode: 'standard' },
  { code: 'standard-d-cp', name: 'Standard Double CP', roomCode: 'standard' },
  { code: 'deluxe-s-cp', name: 'Deluxe Single CP', roomCode: 'deluxe' },
  { code: 'deluxe-d-cp', name: 'Deluxe Double CP', roomCode: 'deluxe' },
  { code: 'executive-s-cp', name: 'Executive Single CP', roomCode: 'executive' },
  { code: 'executive-d-cp', name: 'Executive Double CP', roomCode: 'executive' },
  { code: 'penthouse-s-cp', name: 'Penthouse Single CP', roomCode: 'penthouse' },
  { code: 'penthouse-d-cp', name: 'Penthouse Double CP', roomCode: 'penthouse' },
  { code: 'penthouse-t-cp', name: 'Penthouse Triple CP', roomCode: 'penthouse' },
  { code: 'penthouse-q-cp', name: 'Penthouse Quad CP', roomCode: 'penthouse' },
  { code: 'penthouse-p-cp', name: 'Penthouse Quintuple CP', roomCode: 'penthouse' },
  { code: 'penthouse-h-cp', name: 'Penthouse Hex CP', roomCode: 'penthouse' }
];

export function toAiosellRoomCode(roomType) {
  const norm = String(roomType || '').toLowerCase();
  if (norm.includes('penthouse')) return 'penthouse';
  if (norm.includes('exec') || norm.includes('suite')) return 'executive';
  if (norm.includes('delux') || norm.includes('dlx')) return 'deluxe';
  if (norm.includes('std') || norm.includes('standard')) return 'standard';
  return 'standard';
}

export const DEFAULT_AIOSELL_CONFIG = {
  username: '',
  password: '',
  webhookUsername: '',
  webhookPassword: '',
  hotelCode: 'ff144346e6',
  partnerId: 'aavasa',
  baseUrl: 'https://live.aiosell.com/api/v2/cm',
  isSandbox: false,
  autoSync: true,
  webhookUrl: `${supabaseUrl}/functions/v1/aiosell-webhook`,
  pmsApiUrl: PMS_API_URL
};

async function getPmsApiHeaders() {
  return await getAuthHeaders({
    Accept: 'application/json',
    'x-aavasa-client': 'aurastay-pms'
  });
}

let inMemoryAiosellConfig = { ...DEFAULT_AIOSELL_CONFIG };

/**
 * Retrieve current Aiosell configuration (in-memory, zero localStorage dependency)
 */
export function getAiosellConfig() {
  return { ...inMemoryAiosellConfig };
}

/**
 * Persist Aiosell configuration in memory
 */
export function saveAiosellConfig(config) {
  inMemoryAiosellConfig = { ...inMemoryAiosellConfig, ...config };
  return { ...inMemoryAiosellConfig };
}

/**
 * Generates HTTP Basic Auth header
 */
export function getBasicAuthHeader(username, password) {
  const token =
    typeof btoa !== 'undefined'
      ? btoa(`${username}:${password}`)
      : Buffer.from(`${username}:${password}`).toString('base64');
  return `Basic ${token}`;
}

/**
 * Broadcast real-time sync signal across all connected devices via Supabase Realtime
 */
export async function broadcastCrossDeviceSync(eventPayload = {}) {
  if (!isSupabaseConfigured) return;
  try {
    const channel = supabase.channel('aurastay_sync_broadcast');
    await channel.send({
      type: 'broadcast',
      event: 'webhook_update',
      payload: {
        ...eventPayload,
        timestamp: new Date().toISOString()
      }
    });
    supabase.removeChannel(channel);
  } catch (err) {
    console.warn('Realtime broadcast notice:', err);
  }
}

/**
 * Save a hotel's explicit Aiosell hotelCode mapping to Supabase for accurate multi-tenant webhook routing.
 */
export async function saveHotelAiosellCode(hotelId, aiosellHotelCode) {
  if (!isSupabaseConfigured || !hotelId) return { success: false };
  const cleanCode = String(aiosellHotelCode || '').trim();
  const headers = await getPmsApiHeaders();
  try {
    const res = await fetch(PMS_API_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'update_hotel_aiosell_code',
        hotelId,
        aiosellHotelCode: cleanCode || null
      })
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.success) {
      invalidateCache(`pms:dashboard:${hotelId}`);
      return { success: true, error: null };
    }
  } catch {
    // Fallback to RLS-scoped authenticated direct update below
  }
  const { error } = await supabase
    .from('hotels')
    .update({ aiosell_hotel_code: cleanCode || null, updated_at: new Date().toISOString() })
    .eq('id', hotelId);
  if (!error) invalidateCache(`pms:dashboard:${hotelId}`);
  return { success: !error, error: error?.message || null };
}

/**
 * Push live remaining inventory & Stop-Sell flags for a hotel to Aiosell via the secured pms-api endpoint.
 * Shares ONLY availability counts, roomCodes, dates, and stopSell — zero guest PII or internal hotel data.
 */
export async function pushHotelInventoryViaBackend({
  hotelId,
  hotelCode,
  partnerId,
  username,
  password,
  startDate,
  endDate
} = {}) {
  if (!hotelId) return { success: false, message: 'hotelId is required.' };
  const config = getAiosellConfig();
  try {
    const headers = await getPmsApiHeaders();
    const res = await fetch(config.pmsApiUrl || PMS_API_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'push_ota_inventory',
        hotelId,
        ...(hotelCode ? { hotelCode } : {}),
        ...(partnerId ? { partnerId } : {}),
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
        ...(startDate ? { startDate } : {}),
        ...(endDate ? { endDate } : {})
      })
    });
    const json = await res.json().catch(() => ({}));
    return { success: res.ok && json.success !== false, status: res.status, ...json };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to reach pms-api inventory push.' };
  }
}

/**
 * Lightweight, hotel_id-scoped live state fetch via Supabase direct queries (never fetches passwords or other tenants).
 */
export async function fetchLiveStateViaEdgeFunction(hotelId = null) {
  if (!isSupabaseConfigured || !hotelId) {
    return { success: false, rooms: [], reservations: [], roomTypes: [], fnbOrders: [], hotels: [] };
  }

  const [roomsRes, resRes, rtRes, fnbRes] = await Promise.all([
    supabase
      .from('rooms')
      .select('id, hotel_id, room_number, room_type_id, floor, type, bed, status, price, guest, booking_id, check_out, is_ota_locked, ota_channel')
      .eq('hotel_id', hotelId)
      .order('room_number', { ascending: true }),
    supabase
      .from('reservations')
      .select('id, hotel_id, guest, room, room_number, room_type, check_in, check_out, status, payment, amount, paid, source, created_at')
      .eq('hotel_id', hotelId)
      .order('created_at', { ascending: false })
      .range(0, 199),
    supabase
      .from('room_types')
      .select('id, hotel_id, name, label, base_price, is_booking_engine')
      .eq('hotel_id', hotelId)
      .order('name', { ascending: true }),
    supabase
      .from('fnb_orders')
      .select('id, hotel_id, room_table, guest, total, status, time, created_at')
      .eq('hotel_id', hotelId)
      .order('created_at', { ascending: false })
      .range(0, 199)
  ]);

  return {
    success: true,
    source: 'supabase-scoped',
    syncedAt: new Date().toISOString(),
    rooms: roomsRes.data || [],
    roomTypes: rtRes.data || [],
    reservations: resRes.data || [],
    fnbOrders: fnbRes.data || []
  };
}

/**
 * Dispatch an inbound Aiosell Webhook event strictly via authenticated pms-api proxy -> aiosell-webhook Edge Function
 * (Server Vault Basic Auth verified, date-overlap double-booking protection, hotel_id scoped).
 */
export async function dispatchWebhookToBackend(payload, currentHotelId = null) {
  const config = getAiosellConfig();
  const parsed = parseAiosellWebhookPayload(payload);
  let edgeResponse = null;

  const webhookBody = {
    ...payload,
    hotelCode: payload.hotelCode || config.hotelCode || 'ff144346e6',
    ...(currentHotelId ? { hotelId: currentHotelId } : {})
  };

  try {
    const headers = await getPmsApiHeaders();
    const res = await fetch(config.pmsApiUrl || PMS_API_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'simulate_ota_webhook',
        hotelId: currentHotelId,
        webhookPayload: webhookBody
      })
    });

    const proxyJson = await res.json().catch(() => null);
    edgeResponse = proxyJson?.edgeResponse || proxyJson;
    if (res.ok && (proxyJson?.success || edgeResponse?.success)) {
      if (currentHotelId) invalidateCache(`pms:dashboard:${currentHotelId}`);
      return {
        success: true,
        action: parsed.action,
        bookingId: parsed.bookingId || parsed.reservation?.id,
        channel: parsed.channel || parsed.reservation?.channel,
        allocatedRoomNumber: edgeResponse?.allocatedRoom || null,
        allocatedRooms: Array.isArray(edgeResponse?.allocatedRooms) ? edgeResponse.allocatedRooms : (edgeResponse?.allocatedRoom ? [edgeResponse.allocatedRoom] : []),
        totalRooms: edgeResponse?.totalRooms || (parsed.reservations?.length || 1),
        unlockedRoom: parsed.action === 'cancel' ? (edgeResponse?.unlockedRoom || null) : null,
        unlockedRooms: parsed.action === 'cancel' ? (edgeResponse?.unlockedRooms || []) : [],
        reservation: parsed.reservation,
        reservations: parsed.reservations || (parsed.reservation ? [parsed.reservation] : []),
        edgeResponse
      };
    }

    if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 409) {
      return {
        success: false,
        status: res.status,
        action: parsed.action,
        error: edgeResponse?.message || proxyJson?.message || `Webhook rejected (${res.status}).`,
        edgeResponse
      };
    }
  } catch (_e) {
    // Fallback below only if Edge Function network endpoint is unreachable locally
  }

  if (isSupabaseConfigured && currentHotelId) {
    const todayStr = new Date().toISOString().split('T')[0];

    if (parsed.action === 'cancel') {
      const bookingId = parsed.bookingId;
      await supabase
        .from('reservations')
        .update({
          status: 'CANCELLED',
          notes: `Cancelled via ${payload.channel || 'OTA'} Webhook at ${new Date().toISOString()}`
        })
        .eq('id', bookingId)
        .eq('hotel_id', currentHotelId);

      const { data: unlockedRows } = await supabase
        .from('rooms')
        .update({
          status: 'VACANT_READY',
          guest: null,
          booking_id: null,
          check_out: null,
          is_ota_locked: false,
          ota_channel: null,
          updated_at: new Date().toISOString()
        })
        .eq('hotel_id', currentHotelId)
        .eq('booking_id', bookingId)
        .select('room_number');

      const unlockedRoom = unlockedRows?.[0]?.room_number || null;

      await broadcastCrossDeviceSync({
        action: 'cancel',
        hotelId: currentHotelId,
        bookingId,
        channel: parsed.channel,
        unlockedRoom
      });

      return {
        success: true,
        action: 'cancel',
        bookingId,
        channel: parsed.channel,
        unlockedRoom,
        edgeResponse
      };
    }

    if (parsed.action === 'book' || parsed.action === 'modify') {
      const resUnits = Array.isArray(parsed.reservations) && parsed.reservations.length > 0
        ? parsed.reservations
        : [parsed.reservation];
      const baseBookingId = parsed.bookingId || resUnits[0].id;
      const unitIds = resUnits.map(u => u.id);

      const [{ data: existingRows }, { data: allRooms }, { data: activeReservations }] = await Promise.all([
        supabase
          .from('reservations')
          .select('id, hotel_id, room, room_number, room_type, check_in, check_out, status')
          .in('id', unitIds)
          .eq('hotel_id', currentHotelId),
        supabase
          .from('rooms')
          .select('id, hotel_id, room_number, room_type_id, floor, type, bed, status, price, guest, booking_id, check_out, is_ota_locked, ota_channel')
          .eq('hotel_id', currentHotelId)
          .order('room_number', { ascending: true }),
        supabase
          .from('reservations')
          .select('id, room_number, room, status, check_in, check_out')
          .eq('hotel_id', currentHotelId)
          .not('status', 'in', '(CANCELLED,CHECKED_OUT,NO_SHOW)')
      ]);

      const existingById = new Map((existingRows || []).map(r => [r.id, r]));
      const nonSiblingActive = (activeReservations || []).filter(r => !unitIds.includes(r.id));
      let workingRooms = [...(allRooms || [])];
      const syntheticBookings = [...nonSiblingActive];
      const allocatedNumbers = [];

      for (const resObj of resUnits) {
        const existingRes = existingById.get(resObj.id);
        let pickedRoom =
          existingRes?.room_number ||
          existingRes?.room?.match(/\b(\d+)\b/)?.[1] ||
          '';

        if (!pickedRoom && workingRooms.length > 0) {
          const { allocatedRoomNumber: chosen, updatedRooms } = allocateAndLockPhysicalRoom(
            resObj,
            workingRooms.filter(r => !allocatedNumbers.includes(String(r.room_number))),
            syntheticBookings
          );
          pickedRoom = chosen || '';
          if (pickedRoom) {
            workingRooms = workingRooms.map(r => updatedRooms.find(u => u.room_number === r.room_number) || r);
          }
        }

        if (!pickedRoom) {
          return {
            success: false,
            action: parsed.action,
            error: `All rooms in ${resObj.room_type} are already reserved for ${resObj.check_in} to ${resObj.check_out}.`
          };
        }

        allocatedNumbers.push(pickedRoom);
        syntheticBookings.push({
          id: resObj.id,
          room_number: pickedRoom,
          room: `Room ${pickedRoom}`,
          status: 'CONFIRMED',
          check_in: resObj.check_in,
          check_out: resObj.check_out
        });

        const coversToday = resObj.check_in <= todayStr && resObj.check_out > todayStr;
        resObj.room = `Room ${pickedRoom}`;
        resObj.room_number = pickedRoom;
        resObj.hotel_id = currentHotelId;

        if (coversToday) {
          await supabase
            .from('rooms')
            .update({
              status: 'RESERVED',
              guest: resObj.guest,
              booking_id: resObj.id,
              check_out: resObj.check_out,
              is_ota_locked: true,
              ota_channel: resObj.channel,
              updated_at: new Date().toISOString()
            })
            .eq('hotel_id', currentHotelId)
            .eq('room_number', pickedRoom);
        }

        await supabase.from('reservations').upsert({
          id: resObj.id,
          hotel_id: currentHotelId,
          cm_booking_id: resObj.cmBookingId || baseBookingId,
          room_index: resObj.room_index || 1,
          total_rooms: resObj.total_rooms || resUnits.length,
          guest: resObj.guest,
          guest_email: resObj.guest_email,
          guest_phone: resObj.guest_phone,
          room: resObj.room,
          room_number: pickedRoom,
          room_type: resObj.room_type,
          check_in: resObj.check_in,
          check_out: resObj.check_out,
          nights: resObj.nights || 1,
          adults: resObj.adults || 2,
          children: resObj.children || 0,
          rate_plan: resObj.rate_plan_code || 'EP - Room Only',
          source: resObj.source,
          amount: resObj.amount,
          paid: resObj.paid,
          advance_paid: resObj.advance_paid,
          payment_mode: resObj.payment_mode,
          status: 'CONFIRMED',
          payment: resObj.payment,
          special_requests: resObj.special_requests || null,
          notes: `OTA Booking ${baseBookingId}${resUnits.length > 1 ? ` (Room ${resObj.room_index}/${resUnits.length})` : ''} via ${resObj.channel} (${resObj.check_in} -> ${resObj.check_out}). Auto-locked room ${pickedRoom}.`
        });
      }

      await broadcastCrossDeviceSync({
        action: parsed.action,
        hotelId: currentHotelId,
        bookingId: baseBookingId,
        channel: resUnits[0].channel,
        allocatedRoom: allocatedNumbers[0],
        allocatedRooms: allocatedNumbers,
        totalRooms: resUnits.length,
        guestName: resUnits[0].guest
      });

      return {
        success: true,
        action: parsed.action,
        reservation: resUnits[0],
        reservations: resUnits,
        totalRooms: resUnits.length,
        allocatedRoomNumber: allocatedNumbers[0],
        allocatedRooms: allocatedNumbers,
        edgeResponse
      };
    }
  }

  return {
    success: false,
    action: parsed.action,
    error: 'Supabase is not configured or no active hotel session found.'
  };
}

/**
 * Common request handler proxied through pms-api Edge Function (keeps Aiosell Basic Auth in Server Vault)
 */
async function makeRequest(endpoint, options = {}, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const method = String(options.method || 'GET').toUpperCase();
  let parsedBody;
  if (method !== 'GET' && options.body !== undefined) {
    if (typeof options.body === 'string') {
      try {
        parsedBody = JSON.parse(options.body);
      } catch {
        parsedBody = options.body;
      }
    } else {
      parsedBody = options.body;
    }
  }

  try {
    const headers = await getPmsApiHeaders();
    const res = await fetch(config.pmsApiUrl || PMS_API_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'aiosell_proxy',
        endpoint,
        method,
        partnerId: config.partnerId,
        baseUrl: config.baseUrl,
        ...(config.hotelId ? { hotelId: config.hotelId } : {}),
        ...(config.username ? { username: config.username } : {}),
        ...(config.password ? { password: config.password } : {}),
        ...(parsedBody !== undefined ? { body: parsedBody } : {})
      })
    });

    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const errorMsg = json?.message || json?.error || `HTTP ${res.status}: ${res.statusText}`;
      return {
        success: false,
        status: res.status,
        error: errorMsg,
        data: json?.data || json
      };
    }

    return {
      success: Boolean(json?.success),
      status: json?.status || res.status,
      data: json?.data ?? json,
      ...(json?.error ? { error: json.error } : {})
    };
  } catch (err) {
    console.error('Aiosell Proxy API Error:', err);
    return {
      success: false,
      status: 0,
      error: err.message || 'Network error connecting to Aiosell',
      data: null
    };
  }
}

/**
 * 1. Get Property / Mapping Details
 * GET /property_details/{hotelCode}?partnerId={partnerId}
 */
export async function fetchPropertyDetails(customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/property_details/${encodeURIComponent(config.hotelCode)}?partnerId=${encodeURIComponent(config.partnerId)}`;
  return await makeRequest(endpoint, { method: 'GET' }, config);
}

/**
 * 2. Inventory Push
 * POST /update/{partnerId}
 */
export async function pushInventory(updates, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/update/${encodeURIComponent(config.partnerId)}`;
  const body = {
    hotelCode: config.hotelCode,
    updates
  };
  return await makeRequest(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    config
  );
}

/**
 * 3. Rate Push
 * POST /update-rates/{partnerId}
 */
export async function pushRates(updates, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/update-rates/${encodeURIComponent(config.partnerId)}`;
  const body = {
    hotelCode: config.hotelCode,
    updates
  };
  return await makeRequest(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    config
  );
}

/**
 * 4. Inventory Restrictions Push
 * POST /update/{partnerId}
 */
export async function pushInventoryRestrictions(toChannels, updates, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/update/${encodeURIComponent(config.partnerId)}`;
  const body = {
    hotelCode: config.hotelCode,
    toChannels,
    updates
  };
  return await makeRequest(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    config
  );
}

/**
 * 5. Rate Restrictions Push
 * POST /update-rates/{partnerId}
 */
export async function pushRateRestrictions(toChannels, updates, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/update-rates/${encodeURIComponent(config.partnerId)}`;
  const body = {
    hotelCode: config.hotelCode,
    toChannels,
    updates
  };
  return await makeRequest(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    config
  );
}

/**
 * 6. Mark No Show
 * POST /marknoshow/{partnerId}
 */
export async function markNoShow(bookingId, channel, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/marknoshow/${encodeURIComponent(config.partnerId)}`;
  const body = {
    hotelCode: config.hotelCode,
    bookingId: String(bookingId),
    channel: String(channel).toLowerCase()
  };
  return await makeRequest(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    config
  );
}

/**
 * 7. Fetch Inventory
 * POST /data/{partnerId} with type: 'inventory'
 */
export async function fetchInventory(startDate, endDate, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/data/${encodeURIComponent(config.partnerId)}`;
  const body = {
    type: 'inventory',
    hotelCode: config.hotelCode,
    startDate,
    endDate
  };
  return await makeRequest(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    config
  );
}

/**
 * 8. Fetch Rates
 * POST /data/{partnerId} with type: 'rates'
 */
export async function fetchRates(startDate, endDate, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/data/${encodeURIComponent(config.partnerId)}`;
  const body = {
    type: 'rates',
    hotelCode: config.hotelCode,
    startDate,
    endDate
  };
  return await makeRequest(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    config
  );
}

/**
 * 9. Fetch Reservations
 * POST /data/{partnerId} with type: 'reservation'
 */
export async function fetchReservations(startDate, endDate, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/data/${encodeURIComponent(config.partnerId)}`;
  const body = {
    type: 'reservation',
    hotelCode: config.hotelCode,
    startDate,
    endDate
  };
  return await makeRequest(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    config
  );
}

/**
 * 10. Channel Multiplier
 * POST /channel_multiplier/{partnerId}
 */
export async function updateChannelMultiplier(multiplier, channels, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/channel_multiplier/${encodeURIComponent(config.partnerId)}`;
  const body = {
    hotelCode: config.hotelCode,
    multiplier: Number(multiplier),
    channels
  };
  return await makeRequest(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    config
  );
}

/**
 * 11. Message Reply
 * POST /message-reply/{partnerId}
 */
export async function sendMessageReply(payload, customConfig = {}) {
  const config = { ...getAiosellConfig(), ...customConfig };
  const endpoint = `/message-reply/${encodeURIComponent(config.partnerId)}`;
  const body = {
    channel: payload.channel,
    content: payload.content,
    hotel_code: config.hotelCode,
    conversation_id: payload.conversation_id,
    ...(payload.booking_id ? { booking_id: payload.booking_id } : {})
  };
  return await makeRequest(
    endpoint,
    {
      method: 'POST',
      body: JSON.stringify(body)
    },
    config
  );
}

function mapRawRoomCategory(rawRoomCode) {
  const code = String(rawRoomCode || 'standard').toLowerCase();
  if (code.includes('penthouse')) return 'Penthouse';
  if (code.includes('suite')) return 'Executive Suite';
  if (code.includes('exec')) return 'Executive Room';
  if (code.includes('delux') || code.includes('dlx')) return 'Deluxe Room';
  if (code.includes('std') || code.includes('standard')) return 'Standard Room';
  return rawRoomCode ? String(rawRoomCode).trim() : 'Standard Room';
}

function roundCurrency(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Process an incoming Aiosell Webhook Payload
 * Handles single- and multi-room 'book', 'modify', 'cancel' actions.
 */
export function parseAiosellWebhookPayload(payload) {
  if (!payload || !payload.action) {
    throw new Error('Invalid Aiosell webhook payload: missing action field');
  }

  const action = payload.action.toLowerCase();
  const bookingId = String(payload.bookingId || payload.cmBookingId || payload.cmbookingId || `OTA-${Date.now()}`).trim();
  const cmBookingId = String(payload.cmBookingId || payload.cmbookingId || bookingId).trim();
  const channel = payload.channel || 'OTA Channel';

  if (action === 'cancel') {
    return {
      action: 'cancel',
      bookingId,
      cmBookingId,
      channel,
      hotelCode: payload.hotelCode || 'ff144346e6'
    };
  }

  const INVALID_GUEST_TOKEN_RE = /^(null|undefined|nil|nan|none|n\/a|na|unknown|-+)$/i;
  const sanitizeGuestName = (raw) => {
    if (raw === null || raw === undefined) return '';
    return String(raw)
      .trim()
      .split(/\s+/)
      .filter((t) => t && !INVALID_GUEST_TOKEN_RE.test(t))
      .join(' ')
      .trim();
  };
  const extractXmlGuestName = (rawXml) => {
    if (typeof rawXml !== 'string' || !rawXml.includes('<')) return '';
    const g = rawXml.match(/<GivenName>([^<]+)<\/GivenName>/i)?.[1] || '';
    const s = rawXml.match(/<Surname>([^<]+)<\/Surname>/i)?.[1] || '';
    return sanitizeGuestName(`${g} ${s}`);
  };

  const guest = payload.guest || {};
  const guestFirstName = sanitizeGuestName(guest.firstName);
  const guestLastName = sanitizeGuestName(guest.lastName);
  const primaryGuestName =
    sanitizeGuestName(`${guestFirstName} ${guestLastName}`) ||
    sanitizeGuestName(guest.fullName || guest.name || guest.guestName) ||
    sanitizeGuestName(payload.rooms?.[0]?.guestName) ||
    sanitizeGuestName([payload.rooms?.[0]?.guest?.firstName, payload.rooms?.[0]?.guest?.lastName].filter(Boolean).join(' ')) ||
    extractXmlGuestName(payload.payload) ||
    `OTA Guest (${channel})`;

  const guestPhone = guest.phone || null;
  const guestEmail = guest.email || null;
  const guestAddress = guest.address
    ? [
        guest.address.line1,
        guest.address.city,
        guest.address.state,
        guest.address.country,
        guest.address.zipCode
      ]
        .filter(Boolean)
        .join(', ')
    : null;

  const checkIn = String(payload.checkin || payload.checkIn || new Date().toISOString().split('T')[0]).slice(0, 10);
  const checkOut = String(payload.checkout || payload.checkOut || new Date(Date.now() + 86400000).toISOString().split('T')[0]).slice(0, 10);

  const dIn = new Date(checkIn);
  const dOut = new Date(checkOut);
  const nights = Math.max(1, Math.round((dOut - dIn) / (1000 * 60 * 60 * 24))) || 1;

  const totalAmount = roundCurrency(
    Number(payload.amount?.amountAfterTax) || Number(payload.amount?.amountBeforeTax) || 0
  );
  const isPayAtHotel = Boolean(payload.pah);
  const paidAmount = isPayAtHotel ? 0 : totalAmount;

  const specialRequests =
    typeof payload.specialRequests === 'string'
      ? payload.specialRequests
      : payload.specialRequests
      ? JSON.stringify(payload.specialRequests)
      : '';

  const rawRooms =
    (Array.isArray(payload.rooms) && payload.rooms.length > 0 && payload.rooms) ||
    (Array.isArray(payload.rooms_payload) && payload.rooms_payload.length > 0 && payload.rooms_payload) ||
    [{}];

  const topCount = Number(payload.num_rooms ?? payload.noOfRooms ?? payload.no_of_rooms ?? payload.roomCount ?? 0) || 0;
  const expanded = [];

  rawRooms.forEach((rm, idx) => {
    const qtyRaw = Number(rm?.quantity ?? rm?.noOfRooms ?? rm?.no_of_rooms ?? rm?.numRooms ?? rm?.roomCount ?? rm?.count ?? 1) || 1;
    const repeat = rawRooms.length === 1 && qtyRaw === 1 && topCount > 1
      ? Math.min(20, topCount)
      : Math.min(20, Math.max(1, qtyRaw));

    const roomCode = rm?.roomCode || rm?.id || rm?.roomId || rm?.roomType || rm?.name || 'standard';
    const ratePlan = rm?.rateplanCode || rm?.rateplan?.id || rm?.rateplanId || rm?.rateplan?.name || rm?.ratePlan || payload.rateplanCode || 'EP - Room Only';
    const rmGuest =
      sanitizeGuestName(rm?.guestName) ||
      sanitizeGuestName(typeof rm?.guest === 'string' ? rm.guest : '') ||
      sanitizeGuestName([rm?.guest?.firstName, rm?.guest?.lastName].filter(Boolean).join(' ')) ||
      primaryGuestName;

    const rawPrice = Array.isArray(rm?.prices) && rm.prices.length > 0
      ? rm.prices.reduce((s, p) => s + (Number(p?.netAmountWithTax) || ((Number(p?.sellRate ?? p?.price ?? 0) || 0) + (Number(p?.tax ?? 0) || 0))), 0)
      : (Number(rm?.amountAfterTax ?? rm?.totalAmount ?? rm?.amount ?? 0) || 0);

    for (let c = 0; c < repeat; c++) {
      expanded.push({
        room_index: expanded.length + 1,
        roomCode,
        room_type: mapRawRoomCategory(roomCode),
        rate_plan_code: ratePlan,
        guest: rmGuest,
        adults: Math.max(1, Number(rm?.occupancy?.adults ?? rm?.adults ?? payload.adults) || 2),
        children: Math.max(0, Number(rm?.occupancy?.children ?? rm?.children ?? payload.children) || 0),
        rawWeight: repeat > 1 && idx === 0 && rawPrice > 0 ? rawPrice / repeat : rawPrice
      });
    }
  });

  const weightSum = expanded.reduce((s, u) => s + (u.rawWeight > 0 ? u.rawWeight : 0), 0);
  const splitVals = (totalVal) => {
    const clean = roundCurrency(totalVal);
    if (expanded.length <= 1) return [clean];
    const parts = expanded.map((u) =>
      roundCurrency(clean * (weightSum > 0 ? (u.rawWeight > 0 ? u.rawWeight : 0) / weightSum : 1 / expanded.length))
    );
    const diff = roundCurrency(clean - parts.reduce((s, v) => s + v, 0));
    if (diff !== 0) parts[0] = roundCurrency(Math.max(0, parts[0] + diff));
    return parts;
  };

  const splitAmounts = splitVals(totalAmount);
  const splitPaids = splitVals(paidAmount);

  const reservations = expanded.map((u, idx) => ({
    id: idx === 0 ? bookingId : `${bookingId}-R${idx + 1}`,
    cmBookingId,
    room_index: idx + 1,
    total_rooms: expanded.length,
    guest: u.guest,
    guest_email: guestEmail,
    guest_phone: guestPhone,
    guest_address: guestAddress,
    guest_country: guest.address?.country || 'India',
    source: `${channel} (Aiosell Channel Manager)`,
    channel,
    check_in: checkIn,
    check_out: checkOut,
    checkIn,
    checkOut,
    nights,
    room_type: u.room_type,
    room_code: u.roomCode,
    rate_plan_code: u.rate_plan_code,
    adults: u.adults,
    children: u.children,
    amount: splitAmounts[idx],
    paid: splitPaids[idx],
    advance_paid: splitPaids[idx],
    pah: isPayAtHotel,
    payment_mode: isPayAtHotel
      ? 'Pay at Hotel (Cash/Card/UPI)'
      : 'Prepaid (OTA Virtual Card / Direct)',
    payment: isPayAtHotel ? 'PENDING' : 'PAID',
    status: 'CONFIRMED',
    special_requests: specialRequests,
    booked_on: payload.bookedOn || new Date().toISOString().replace('T', ' ').slice(0, 19),
    rawPayload: payload
  }));

  return {
    action,
    bookingId,
    cmBookingId,
    channel,
    reservation: reservations[0],
    reservations
  };
}

/**
 * Automatically find, allocate, and lock a physical room for an inbound OTA reservation
 */
export function allocateAndLockPhysicalRoom(reservation, rooms = [], existingReservations = []) {
  if (!rooms || rooms.length === 0) {
    return { allocatedRoomNumber: null, updatedRooms: rooms };
  }

  const roomTypeTarget = String(reservation.room_type || reservation.room_code || '').toLowerCase();
  const checkIn = String(reservation.check_in || new Date().toISOString().split('T')[0]).slice(0, 10);
  const checkOut = String(reservation.check_out || new Date(Date.now() + 86400000).toISOString().split('T')[0]).slice(0, 10);
  const todayStr = new Date().toISOString().split('T')[0];
  const coversToday = checkIn <= todayStr && checkOut > todayStr;

  const isRoomFree = (r) => {
    const st = String(r.status || 'VACANT_READY').toUpperCase();
    if (['MAINTENANCE', 'OUT_OF_ORDER', 'BLOCKED'].includes(st)) return false;
    const rNum = String(r.roomNumber || r.room_number).trim();
    const hasOverlap = (existingReservations || []).some(res => {
      if (['CANCELLED', 'CHECKED_OUT', 'NO_SHOW'].includes(String(res.status || '').toUpperCase())) return false;
      const resNum = String(res.room_number || '').trim() || String(res.room || '').match(/\b(\d+)\b/)?.[1] || '';
      if (resNum !== rNum) return false;
      const rIn = String(res.check_in || res.checkIn || '').slice(0, 10);
      const rOut = String(res.check_out || res.checkOut || '').slice(0, 10);
      return rIn < checkOut && rOut > checkIn;
    });
    if (hasOverlap) return false;
    if (['OCCUPIED', 'RESERVED'].includes(st)) {
      if (r.check_out || r.checkOut) {
        return !(checkIn < String(r.check_out || r.checkOut).slice(0, 10) && checkOut > todayStr);
      }
      if (coversToday) return false;
    }
    return true;
  };

  let targetRoom = rooms.find(
    r =>
      isRoomFree(r) &&
      (String(r.type || '').toLowerCase().includes(roomTypeTarget) ||
        roomTypeTarget.includes(String(r.type || '').toLowerCase()))
  );

  if (!targetRoom) {
    targetRoom = rooms.find(isRoomFree);
  }

  if (!targetRoom) {
    return { allocatedRoomNumber: null, updatedRooms: rooms };
  }

  const allocatedRoomNumber = String(targetRoom.roomNumber || targetRoom.room_number);

  const updatedRooms = rooms.map(r => {
    if (String(r.roomNumber || r.room_number) === allocatedRoomNumber && coversToday) {
      return {
        ...r,
        status: reservation.status === 'CHECKED_IN' ? 'OCCUPIED' : 'RESERVED',
        guest: reservation.guest,
        bookingId: reservation.id,
        booking_id: reservation.id,
        checkOut: reservation.check_out,
        check_out: reservation.check_out,
        isOtaLocked: true,
        otaChannel: reservation.channel || 'Aiosell'
      };
    }
    return r;
  });

  return {
    allocatedRoomNumber,
    updatedRooms
  };
}

/**
 * Calculates remaining available inventory and detects if Stop-Sell is needed
 */
export function calculateCategoryInventory(categoryName, rooms = []) {
  const norm = String(categoryName || '').toLowerCase();
  const matching = rooms.filter(
    r =>
      String(r.type || '').toLowerCase().includes(norm) ||
      norm.includes(String(r.type || '').toLowerCase())
  );
  const total = matching.length;
  const available = matching.filter(
    r => r.status === 'VACANT_READY' || !r.status || r.status === 'CLEAN'
  ).length;
  const occupied = total - available;
  const shouldStopSell = total > 0 && available === 0;

  return {
    total,
    available,
    occupied,
    shouldStopSell
  };
}
