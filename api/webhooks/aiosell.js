/**
 * Aiosell Inbound Reservation & Live Sync Webhook Endpoint
 * Methods: GET (live state sync), POST ('book', 'modify', 'cancel', 'sync')
 * URL: /api/webhooks/aiosell
 */

import { timingSafeEqual } from 'crypto';
import { createClient } from '@supabase/supabase-js';

const AIOSELL_USERNAME = process.env.AIOSELL_WEBHOOK_USERNAME || process.env.AAVASA_WEBHOOK_USERNAME || '';
const AIOSELL_PASSWORD = process.env.AIOSELL_WEBHOOK_PASSWORD || process.env.AAVASA_WEBHOOK_PASSWORD || '';
const AIOSELL_PARTNER_USERNAME = process.env.AIOSELL_API_USERNAME || '';
const AIOSELL_PARTNER_PASSWORD = process.env.AIOSELL_API_PASSWORD || '';

const supabaseUrl =
  process.env.VITE_SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  '';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const supabase = supabaseUrl && supabaseServiceKey
  ? createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
  : null;

function timingSafeEquals(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function verifyWebhookAuth(req) {
  const authHeader = String(req.headers.authorization || req.headers.Authorization || '');
  if (authHeader.startsWith('Bearer ') && supabaseServiceKey) {
    const token = authHeader.slice(7).trim();
    if (timingSafeEquals(token, supabaseServiceKey)) {
      return { ok: true };
    }
    return { ok: false, status: 401, message: 'Invalid Bearer token.' };
  }

  const hasPrimary = Boolean(AIOSELL_USERNAME && AIOSELL_PASSWORD);
  const hasSecondary = Boolean(AIOSELL_PARTNER_USERNAME && AIOSELL_PARTNER_PASSWORD);
  if (!hasPrimary && !hasSecondary) {
    return {
      ok: false,
      status: 503,
      message: 'Webhook credentials are not configured on server.'
    };
  }

  if (!authHeader.startsWith('Basic ')) {
    return { ok: false, status: 401, message: 'Missing HTTP Basic Authorization header.' };
  }

  try {
    const decoded = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf8');
    const sepIdx = decoded.indexOf(':');
    const user = sepIdx >= 0 ? decoded.slice(0, sepIdx) : decoded;
    const pass = sepIdx >= 0 ? decoded.slice(sepIdx + 1) : '';
    const okPrimary = hasPrimary && timingSafeEquals(user, AIOSELL_USERNAME) && timingSafeEquals(pass, AIOSELL_PASSWORD);
    const okSecondary = hasSecondary && timingSafeEquals(user, AIOSELL_PARTNER_USERNAME) && timingSafeEquals(pass, AIOSELL_PARTNER_PASSWORD);
    if (!okPrimary && !okSecondary) {
      return { ok: false, status: 401, message: 'Invalid Aiosell Webhook credentials.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, status: 401, message: 'Malformed Basic Authorization header.' };
  }
}

async function broadcastSync(payload) {
  if (!supabase) return;
  try {
    const channel = supabase.channel('aurastay_sync_broadcast');
    await channel.send({
      type: 'broadcast',
      event: 'webhook_update',
      payload: { ...payload, timestamp: new Date().toISOString() }
    });
    supabase.removeChannel(channel);
  } catch (e) {
    // ignore
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, x-client-info, apikey, content-type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).json({ ok: true });
  }

  const authCheck = verifyWebhookAuth(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status).json({ success: false, message: authCheck.message });
  }

  if (req.method === 'GET') {
    if (!supabase) return res.status(503).json({ success: false, message: 'Server database service key not configured' });
    const hotelId = typeof req.query?.hotelId === 'string' ? req.query.hotelId.trim() : '';

    let roomsQ = supabase.from('rooms').select('id, hotel_id, room_number, room_type_id, floor, type, bed, status, price, is_ota_locked, ota_channel, check_out').order('room_number', { ascending: true }).limit(250);
    let resQ = supabase.from('reservations').select('id, hotel_id, guest, room, room_number, room_type, check_in, check_out, status, payment, amount, paid, source, created_at').order('created_at', { ascending: false }).limit(200);
    let rtQ = supabase.from('room_types').select('id, hotel_id, name, label, base_price, is_booking_engine').order('name', { ascending: true }).limit(100);
    let fnbQ = supabase.from('fnb_orders').select('id, hotel_id, room_table, guest, total, status, time, created_at').order('created_at', { ascending: false }).limit(100);
    let hotelsQ = supabase.from('hotels').select('id, slug, name, short_name, city, status, total_rooms, aiosell_hotel_code').order('created_at', { ascending: false }).limit(50);

    if (hotelId) {
      roomsQ = roomsQ.eq('hotel_id', hotelId);
      resQ = resQ.eq('hotel_id', hotelId);
      rtQ = rtQ.eq('hotel_id', hotelId);
      fnbQ = fnbQ.eq('hotel_id', hotelId);
      hotelsQ = hotelsQ.eq('id', hotelId);
    }

    const [roomsRes, resRes, rtRes, fnbRes, hotelsRes] = await Promise.all([roomsQ, resQ, rtQ, fnbQ, hotelsQ]);
    return res.status(200).json({
      success: true,
      syncedAt: new Date().toISOString(),
      hotels: hotelsRes.data || [],
      rooms: roomsRes.data || [],
      roomTypes: rtRes.data || [],
      reservations: resRes.data || [],
      fnbOrders: fnbRes.data || []
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed. Use GET or POST.' });
  }

  if (!supabase) {
    return res.status(503).json({ success: false, message: 'Server database service key not configured' });
  }

  const payload = req.body;
  if (!payload || !payload.action) {
    return res.status(400).json({ success: false, message: 'Malformed payload: missing action field.' });
  }

  const action = String(payload.action).toLowerCase();
  const bookingId = String(payload.bookingId || payload.cmBookingId || payload.cmbookingId || `OTA-${Date.now()}`).trim();
  const cmBookingId = String(payload.cmBookingId || payload.cmbookingId || bookingId).trim();
  const channel = String(payload.channel || 'OTA').trim();
  const hotelCode = String(payload.hotelCode || '').trim();

  const resolveHotel = async () => {
    if (!supabase) return payload.hotelId || payload.hotel_id || 'shivanandi-vista';
    const { data: existing } = await supabase
      .from('reservations')
      .select('hotel_id')
      .or(`id.eq.${bookingId},cm_booking_id.eq.${cmBookingId}`)
      .limit(1)
      .maybeSingle();
    if (existing?.hotel_id) return existing.hotel_id;

    if (payload.hotelId || payload.hotel_id) return payload.hotelId || payload.hotel_id;
    const { data: hotels } = await supabase
      .from('hotels')
      .select('id, status, aiosell_hotel_code')
      .order('created_at', { ascending: false });
    if (Array.isArray(hotels) && hotels.length > 0) {
      const codeNorm = hotelCode.toLowerCase();
      const byCode = codeNorm
        ? hotels.find(h => String(h.aiosell_hotel_code || '').trim().toLowerCase() === codeNorm)
        : null;
      const active = hotels.find(h => h.status === 'ACTIVE') || hotels[0];
      return byCode?.id || active?.id || 'shivanandi-vista';
    }
    return 'shivanandi-vista';
  };

  try {
    const hotelId = await resolveHotel();

    if (action === 'cancel') {
      const { data: cancelRes, error: cancelErr } = await supabase.rpc('aiosell_cancel_booking', {
        p_hotel_id: hotelId,
        p_booking_id: bookingId,
        p_cm_booking_id: cmBookingId,
        p_channel: channel,
        p_target_status: 'CANCELLED'
      });

      if (cancelErr) throw new Error(cancelErr.message);

      const unlockedRooms = Array.isArray(cancelRes?.unlockedRooms) ? cancelRes.unlockedRooms : [];
      await broadcastSync({
        action: 'cancel',
        hotelId,
        bookingId,
        unlockedRoom: unlockedRooms[0] || null,
        unlockedRooms
      });

      return res.status(200).json({
        success: true,
        message: 'Reservation Cancelled Successfully',
        unlockedRoom: unlockedRooms[0] || null,
        unlockedRooms
      });
    }

    if (action === 'book' || action === 'modify') {
      const INVALID_TOKEN_RE = /^(null|undefined|nil|nan|none|n\/a|na|unknown|-+)$/i;
      const sanitizeGuestName = (raw) => {
        if (raw === null || raw === undefined) return '';
        return String(raw)
          .trim()
          .split(/\s+/)
          .filter((t) => t && !INVALID_TOKEN_RE.test(t))
          .join(' ')
          .trim();
      };
      const extractXmlGuest = (xml) => {
        if (typeof xml !== 'string' || !xml.includes('<')) return '';
        const g = xml.match(/<GivenName>([^<]+)<\/GivenName>/i)?.[1] || '';
        const s = xml.match(/<Surname>([^<]+)<\/Surname>/i)?.[1] || '';
        return sanitizeGuestName(`${g} ${s}`);
      };

      const guest = payload.guest || {};
      const firstClean = sanitizeGuestName(guest.firstName);
      const lastClean = sanitizeGuestName(guest.lastName);
      const primaryGuestName =
        sanitizeGuestName(`${firstClean} ${lastClean}`) ||
        sanitizeGuestName(guest.fullName || guest.name || guest.guestName) ||
        sanitizeGuestName(payload.rooms?.[0]?.guestName) ||
        sanitizeGuestName([payload.rooms?.[0]?.guest?.firstName, payload.rooms?.[0]?.guest?.lastName].filter(Boolean).join(' ')) ||
        extractXmlGuest(payload.payload) ||
        `Guest (${channel})`;

      const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
      const todayStr = istNow.toISOString().split('T')[0];
      const tomorrowStr = new Date(istNow.getTime() + 86400000).toISOString().split('T')[0];
      const checkIn = String(payload.checkin || payload.checkIn || todayStr).slice(0, 10);
      const checkOut = String(payload.checkout || payload.checkOut || tomorrowStr).slice(0, 10);
      const nights = Math.max(1, Math.round((new Date(checkOut) - new Date(checkIn)) / 86400000) || 1);

      const totalAmount = Number(payload.amount?.amountAfterTax) || Number(payload.amount?.amountBeforeTax) || 0;
      const totalCommission = Number(payload.amount?.commission) || 0;
      const isPayAtHotel = Boolean(payload.pah);
      const totalPaid = isPayAtHotel ? 0 : totalAmount;

      const rawRooms = Array.isArray(payload.rooms) && payload.rooms.length > 0 ? payload.rooms : [{}];
      const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
      const normalizeCat = (c) => {
        const s = String(c || '').toLowerCase();
        if (s.includes('penthouse')) return 'Penthouse';
        if (s.includes('suite')) return 'Executive Suite';
        if (s.includes('exec')) return 'Executive Room';
        if (s.includes('std') || s.includes('standard')) return 'Standard Room';
        if (s.includes('delux') || s.includes('dlx')) return 'Deluxe Room';
        return c ? String(c).trim() : 'Standard Room';
      };

      const expandedUnits = [];
      rawRooms.forEach((rm) => {
        const qty = Math.min(20, Math.max(1, Number(rm?.quantity ?? rm?.noOfRooms ?? rm?.numRooms ?? rm?.count ?? 1) || 1));
        const unitGuest =
          sanitizeGuestName(rm?.guestName) ||
          sanitizeGuestName(typeof rm?.guest === 'string' ? rm.guest : '') ||
          sanitizeGuestName([rm?.guest?.firstName, rm?.guest?.lastName].filter(Boolean).join(' ')) ||
          primaryGuestName;
        const unitPrice = Array.isArray(rm?.prices) && rm.prices.length > 0
          ? rm.prices.reduce((s, p) => s + (Number(p?.netAmountWithTax) || ((Number(p?.sellRate ?? p?.price ?? 0) || 0) + (Number(p?.tax ?? 0) || 0))), 0)
          : (Number(rm?.amountAfterTax ?? rm?.totalAmount ?? rm?.amount ?? 0) || 0);
        for (let i = 0; i < qty; i++) {
          expandedUnits.push({
            room_index: expandedUnits.length + 1,
            room_category: normalizeCat(rm?.roomCode || rm?.id || rm?.roomId || rm?.name || 'Standard Room'),
            rate_plan: String(rm?.rateplanCode || rm?.rateplan?.id || rm?.rateplanId || rm?.ratePlan || payload.rateplanCode || 'EP - Room Only').trim(),
            guest_name: unitGuest,
            adults: Math.max(1, Number(rm?.occupancy?.adults ?? rm?.adults ?? payload.adults) || 2),
            children: Math.max(0, Number(rm?.occupancy?.children ?? rm?.children ?? payload.children) || 0),
            weight: unitPrice > 0 ? (qty > 1 ? unitPrice / qty : unitPrice) : 0
          });
        }
      });

      const wSum = expandedUnits.reduce((s, u) => s + u.weight, 0);
      const splitVal = (tot) => {
        const clean = round2(Math.max(0, Number(tot) || 0));
        if (expandedUnits.length <= 1) return [clean];
        const parts = expandedUnits.map(u => round2(clean * (wSum > 0 ? u.weight / wSum : 1 / expandedUnits.length)));
        const rem = round2(clean - parts.reduce((s, v) => s + v, 0));
        if (rem !== 0) parts[0] = round2(Math.max(0, parts[0] + rem));
        return parts;
      };

      const amounts = splitVal(totalAmount);
      const paids = splitVal(totalPaid);
      const comms = splitVal(totalCommission);
      const specialRequests =
        typeof payload.specialRequests === 'string'
          ? payload.specialRequests
          : payload.specialRequests
          ? JSON.stringify(payload.specialRequests)
          : '';

      const pRooms = expandedUnits.map((u, idx) => ({
        room_index: u.room_index,
        room_category: u.room_category,
        rate_plan: u.rate_plan,
        guest_name: u.guest_name,
        adults: u.adults,
        children: u.children,
        amount: amounts[idx],
        paid: paids[idx],
        due: round2(Math.max(0, amounts[idx] - paids[idx])),
        commission: comms[idx]
      }));

      const { data: rpcRes, error: rpcErr } = await supabase.rpc('aiosell_upsert_multiroom_booking', {
        p_hotel_id: hotelId,
        p_booking: {
          booking_id: bookingId,
          cm_booking_id: cmBookingId,
          channel,
          source: `${channel} (Aiosell Channel Manager)`,
          action,
          check_in: checkIn,
          check_out: checkOut,
          nights,
          guest_email: guest.email || null,
          guest_phone: guest.phone || null,
          guest_country: guest.address?.country || 'India',
          special_requests: specialRequests,
          pah: isPayAtHotel,
          payment_mode: isPayAtHotel ? 'Pay at Hotel' : 'OTA Prepaid',
          payment_ref: cmBookingId,
          raw_payload: payload
        },
        p_rooms: pRooms
      });

      if (rpcErr) throw new Error(rpcErr.message);

      const allocatedRooms = (rpcRes?.allocatedRooms || []).map(r => r.roomNumber).filter(Boolean);
      await broadcastSync({
        action,
        hotelId,
        bookingId,
        allocatedRoom: allocatedRooms[0] || null,
        allocatedRooms,
        totalRooms: pRooms.length
      });

      const responseMessage =
        action === 'modify' ? 'Reservation Modified Successfully' : 'Reservation Updated Successfully';

      return res.status(200).json({
        success: true,
        message: responseMessage,
        bookingId,
        totalRooms: pRooms.length,
        allocatedRoom: allocatedRooms[0] || null,
        allocatedRooms
      });
    }

    return res.status(400).json({
      success: false,
      message: `Unsupported action '${action}'. Expected book, modify, or cancel.`
    });
  } catch (err) {
    console.error('Webhook processing error:', err);
    return res.status(500).json({
      success: false,
      message: err.message || 'Internal webhook processing error'
    });
  }
}
