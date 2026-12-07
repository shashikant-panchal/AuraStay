import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

/**
 * Dedicated Inbound OTA Webhook Endpoint for Aiosell Channel Manager.
 * Strictly handles OTA events (book / modify / cancel / ping) with mandatory Basic Auth,
 * tenant hotel_id isolation, date-overlap double-booking protection, and minimal responses.
 */

const WEBHOOK_USERNAME = Deno.env.get("AAVASA_WEBHOOK_USERNAME") || "";
const WEBHOOK_PASSWORD = Deno.env.get("AAVASA_WEBHOOK_PASSWORD") || "";
const AIOSELL_USERNAME = Deno.env.get("AIOSELL_API_USERNAME") || "";
const AIOSELL_PASSWORD = Deno.env.get("AIOSELL_API_PASSWORD") || "";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const supabase = SUPABASE_URL && SUPABASE_SERVICE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
  : null;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { headers: corsHeaders, status });
}

function timingSafeEquals(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

function validateBasicAuth(req: Request): boolean {
  const hasPrimary = Boolean(WEBHOOK_USERNAME && WEBHOOK_PASSWORD);
  const hasSecondary = Boolean(AIOSELL_USERNAME && AIOSELL_PASSWORD);
  if (!hasPrimary && !hasSecondary) return false;
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Basic ")) return false;
  try {
    const b64 = authHeader.slice(6).trim();
    const decoded = atob(b64);
    const sepIdx = decoded.indexOf(":");
    if (sepIdx <= 0) return false;
    const user = decoded.slice(0, sepIdx);
    const pass = decoded.slice(sepIdx + 1);
    const okPrimary = hasPrimary && timingSafeEquals(user, WEBHOOK_USERNAME) && timingSafeEquals(pass, WEBHOOK_PASSWORD);
    const okSecondary = hasSecondary && timingSafeEquals(user, AIOSELL_USERNAME) && timingSafeEquals(pass, AIOSELL_PASSWORD);
    return okPrimary || okSecondary;
  } catch {
    return false;
  }
}

async function broadcastRealtimeSync(eventPayload: Record<string, unknown>) {
  try {
    const channel = supabase.channel("aurastay_sync_broadcast");
    await channel.send({
      type: "broadcast",
      event: "webhook_update",
      payload: {
        ...eventPayload,
        timestamp: new Date().toISOString()
      }
    });
    supabase.removeChannel(channel);
  } catch (err) {
    console.warn("[aiosell-webhook] Broadcast warning:", err);
  }
}

async function resolveHotelIdStrict(preferredHotelId?: string, hotelCode?: string): Promise<string | null> {
  const { data: hotels, error } = await supabase
    .from("hotels")
    .select("id, slug, status, aiosell_hotel_code")
    .order("created_at", { ascending: false });

  if (error || !Array.isArray(hotels) || hotels.length === 0) {
    return null;
  }

  const validHotels = hotels.filter(
    (h: any) => String(h.id || "").toLowerCase() !== "hotel_aurastay_01"
  );

  if (preferredHotelId && preferredHotelId.trim()) {
    const pref = preferredHotelId.trim().toLowerCase();
    const byId = validHotels.find(
      (h: any) =>
        String(h.id || "").toLowerCase() === pref ||
        String(h.slug || "").toLowerCase() === pref
    );
    if (byId) return byId.id;
  }

  const codeNorm = String(hotelCode || "").trim().toLowerCase();
  if (codeNorm) {
    // 1. Exact per-hotel Aiosell code / slug / id match
    const matched = validHotels.find(
      (h: any) =>
        String(h.aiosell_hotel_code || "").trim().toLowerCase() === codeNorm ||
        String(h.id || "").trim().toLowerCase() === codeNorm ||
        String(h.slug || "").trim().toLowerCase() === codeNorm
    );
    if (matched) return matched.id;

    // 2. Convenience matching for live hotelCode 'ff144346e6' or 'sandbox-pms'
    if (codeNorm === "ff144346e6" || codeNorm === "sandbox-pms") {
      const activeHotels = validHotels.filter((h: any) => !h.status || h.status === "ACTIVE");
      if (activeHotels.length >= 1) {
        return activeHotels[0].id;
      }
    }
  }

  // Fallback: If only 1 hotel exists, route to it
  const activeHotels = validHotels.filter((h: any) => !h.status || h.status === "ACTIVE");
  if (activeHotels.length === 1) {
    return activeHotels[0].id;
  }
  if (validHotels.length === 1) {
    return validHotels[0].id;
  }

  return null;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

const INVALID_NAME_TOKEN_RE = /^(null|undefined|nil|nan|none|n\/a|na|unknown|-+)$/i;

function sanitizeGuestName(raw: any): string {
  if (raw === null || raw === undefined) return "";
  const cleanedTokens = String(raw)
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t && !INVALID_NAME_TOKEN_RE.test(t));
  return cleanedTokens.join(" ").trim();
}

function extractXmlGuestName(rawXmlPayload: any): string {
  if (typeof rawXmlPayload !== "string" || !rawXmlPayload.includes("<")) return "";
  const given = rawXmlPayload.match(/<GivenName>([^<]+)<\/GivenName>/i)?.[1] || "";
  const surname = rawXmlPayload.match(/<Surname>([^<]+)<\/Surname>/i)?.[1] || "";
  return sanitizeGuestName([given, surname].filter(Boolean).join(" "));
}

function extractRequestGuestName(specialRequests: any): string {
  if (!specialRequests) return "";
  const str = typeof specialRequests === "string" ? specialRequests : JSON.stringify(specialRequests);
  const m = str.match(/(?:Primary traveler|Guest Name|Guest)\s*:\s*([^;\n|",}]+)/i);
  return sanitizeGuestName(m?.[1] || "");
}

function extractRoomGuestName(rm: any, fallbackGuestName: string): string {
  if (!rm || typeof rm !== "object") return sanitizeGuestName(fallbackGuestName) || fallbackGuestName;
  const fromGuestName = sanitizeGuestName(rm.guestName);
  if (fromGuestName) return fromGuestName;
  if (typeof rm.guest === "string") {
    const fromGuestStr = sanitizeGuestName(rm.guest);
    if (fromGuestStr) return fromGuestStr;
  }
  if (rm.guest && typeof rm.guest === "object") {
    const combined = sanitizeGuestName([rm.guest.firstName, rm.guest.lastName].filter(Boolean).join(" "));
    if (combined) return combined;
    const objFull = sanitizeGuestName(rm.guest.fullName || rm.guest.name || rm.guest.guestName);
    if (objFull) return objFull;
  }
  return sanitizeGuestName(fallbackGuestName) || fallbackGuestName;
}

function computeRawRoomPrice(rm: any): number {
  if (!rm || typeof rm !== "object") return 0;
  if (Array.isArray(rm.prices) && rm.prices.length > 0) {
    return rm.prices.reduce((sum: number, p: any) => {
      const netWithTax = Number(p?.netAmountWithTax);
      if (Number.isFinite(netWithTax) && netWithTax > 0) return sum + netWithTax;
      const sell = Number(p?.sellRate ?? p?.price ?? p?.amount ?? 0) || 0;
      const tax = Number(p?.tax ?? 0) || 0;
      const extra = Number(p?.extraAdultRate ?? 0) || 0;
      const svc = Number(p?.serviceCharge ?? 0) || 0;
      return sum + Math.max(0, sell + tax + extra + svc);
    }, 0);
  }
  const direct = Number(rm.amountAfterTax ?? rm.totalAmount ?? rm.amount ?? rm.rate ?? 0) || 0;
  return Math.max(0, direct);
}

function expandAiosellRoomUnits(payload: any, primaryGuestName: string) {
  let rawRooms = Array.isArray(payload?.rooms) && payload.rooms.length > 0
    ? payload.rooms
    : Array.isArray(payload?.rooms_payload) && payload.rooms_payload.length > 0
    ? payload.rooms_payload
    : null;

  if (!rawRooms && typeof payload?.payload === "string") {
    try {
      const nested = JSON.parse(payload.payload);
      if (Array.isArray(nested?.rooms) && nested.rooms.length > 0) {
        rawRooms = nested.rooms;
      }
    } catch {
      // Ignore unparseable nested payload (e.g. XML string)
    }
  }
  if (!rawRooms || rawRooms.length === 0) rawRooms = [{}];

  const topDeclaredCount = Number(
    payload?.num_rooms ?? payload?.noOfRooms ?? payload?.no_of_rooms ?? payload?.roomCount ?? 0
  ) || 0;

  const units: any[] = [];
  rawRooms.forEach((rm: any, idx: number) => {
    const qtyRaw = Number(
      rm?.quantity ?? rm?.noOfRooms ?? rm?.no_of_rooms ?? rm?.numRooms ?? rm?.roomCount ?? rm?.count ?? 1
    ) || 1;
    const repeatCount = rawRooms!.length === 1 && qtyRaw === 1 && topDeclaredCount > 1
      ? Math.min(20, topDeclaredCount)
      : Math.min(20, Math.max(1, qtyRaw));

    const rawRoomCode = String(
      rm?.roomCode || rm?.id || rm?.roomId || rm?.roomType || rm?.name || "Standard Room"
    ).trim();
    const ratePlan = String(
      rm?.rateplanCode || rm?.rateplan?.id || rm?.rateplanId || rm?.rateplan?.name || rm?.ratePlan || payload?.rateplanCode || "EP - Room Only"
    ).trim();
    const unitWeight = computeRawRoomPrice(rm);
    const guestName = extractRoomGuestName(rm, primaryGuestName);
    const adults = Math.max(1, Number(rm?.occupancy?.adults ?? rm?.adults ?? payload?.adults) || 2);
    const children = Math.max(0, Number(rm?.occupancy?.children ?? rm?.children ?? payload?.children) || 0);

    for (let c = 0; c < repeatCount; c++) {
      units.push({
        room_index: units.length + 1,
        room_category: normalizeCategory(rawRoomCode),
        rate_plan: ratePlan,
        guest_name: guestName,
        adults,
        children,
        raw_weight: repeatCount > 1 && idx === 0 && unitWeight > 0 ? unitWeight / repeatCount : unitWeight
      });
    }
  });

  return units;
}

function splitTotalByWeights(total: number, units: any[]): number[] {
  const n = units.length;
  if (n <= 0) return [];
  const cleanTotal = round2(Math.max(0, Number(total) || 0));
  if (n === 1) return [cleanTotal];

  const weightSum = units.reduce((s, u) => s + (u.raw_weight > 0 ? u.raw_weight : 0), 0);
  const shares = units.map((u) => {
    const ratio = weightSum > 0 ? (u.raw_weight > 0 ? u.raw_weight : 0) / weightSum : 1 / n;
    return round2(cleanTotal * ratio);
  });
  const allocated = round2(shares.reduce((s, v) => s + v, 0));
  const diff = round2(cleanTotal - allocated);
  if (diff !== 0) {
    shares[0] = round2(Math.max(0, shares[0] + diff));
  }
  return shares;
}

function normalizeCategory(rawRoomCode: string): string {
  const code = String(rawRoomCode || "").toLowerCase();
  if (code.includes("penthouse")) return "Penthouse";
  if (code.includes("suite")) return "Executive Suite";
  if (code.includes("exec")) return "Executive Room";
  if (code.includes("std") || code.includes("standard")) return "Standard Room";
  if (code.includes("delux") || code.includes("dlx")) return "Deluxe Room";
  return rawRoomCode ? String(rawRoomCode).trim() : "Standard Room";
}

function datesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  if (!aStart || !aEnd || !bStart || !bEnd) return false;
  return aStart < bEnd && aEnd > bStart;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return jsonResponse({ ok: true }, 200);
  }

  if (req.method !== "POST") {
    return jsonResponse(
      { success: false, message: "Method Not Allowed. Only authenticated POST webhook events are accepted." },
      405
    );
  }

  const hasAuthConfig =
    (WEBHOOK_USERNAME && WEBHOOK_PASSWORD) ||
    (AIOSELL_USERNAME && AIOSELL_PASSWORD);
  if (!supabase || !hasAuthConfig) {
    return jsonResponse({ success: false, message: "Server configuration incomplete." }, 503);
  }

  if (!validateBasicAuth(req)) {
    return jsonResponse({ success: false, message: "Unauthorized: Invalid Aiosell Basic Auth credentials." }, 401);
  }

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ success: false, message: "Invalid JSON webhook payload." }, 400);
  }

  const action = String(payload?.action || "").trim().toLowerCase();
  if (!action) {
    return jsonResponse({ success: false, message: "Missing required field: action." }, 400);
  }

  if (action === "ping" || action === "health") {
    return jsonResponse({ success: true, message: "Aiosell webhook endpoint active." }, 200);
  }

  if (!["book", "modify", "cancel"].includes(action)) {
    return jsonResponse(
      { success: false, message: `Unsupported webhook action '${action}'. Expected book, modify, cancel, or ping.` },
      400
    );
  }

  const bookingId = String(payload.bookingId || payload.cmBookingId || payload.cmbookingId || `OTA-${Date.now()}`).trim();
  const cmBookingId = String(payload.cmBookingId || payload.cmbookingId || bookingId).trim();
  const channel = String(payload.channel || "OTA Channel").trim();
  const hotelCode = String(payload.hotelCode || "").trim();

  try {
    // Check existing reservation (id or cm_booking_id) first to preserve tenant affinity on modify/cancel
    const { data: existingRes } = await supabase
      .from("reservations")
      .select("id, hotel_id, room_number, room, status, check_in, check_out")
      .or(`id.eq.${bookingId},cm_booking_id.eq.${cmBookingId}`)
      .limit(1)
      .maybeSingle();

    const resolvedHotelId =
      existingRes?.hotel_id ||
      (await resolveHotelIdStrict(payload.hotelId || payload.hotel_id, hotelCode));

    if (!resolvedHotelId) {
      return jsonResponse(
        {
          success: false,
          message: `No property mapped for hotelCode '${hotelCode || "unknown"}'. Configure aiosell_hotel_code in Aavasa Channel Manager.`
        },
        404
      );
    }

    // -------------------------------------------------------------
    // ACTION: CANCEL (Atomically cancels all rooms & unlocks physical rooms)
    // -------------------------------------------------------------
    if (action === "cancel") {
      const { data: cancelRes, error: cancelErr } = await supabase.rpc("aiosell_cancel_booking", {
        p_hotel_id: resolvedHotelId,
        p_booking_id: bookingId,
        p_cm_booking_id: cmBookingId,
        p_channel: channel,
        p_target_status: "CANCELLED"
      });

      if (cancelErr) {
        console.error("[aiosell-webhook] Cancel RPC failed:", cancelErr);
        return jsonResponse({ success: false, message: `Cancel failed: ${cancelErr.message}` }, 500);
      }

      const unlockedRooms = Array.isArray(cancelRes?.unlockedRooms) ? cancelRes.unlockedRooms : [];
      const unlockedRoom = unlockedRooms[0] || existingRes?.room_number || null;

      await broadcastRealtimeSync({
        action: "cancel",
        hotelId: resolvedHotelId,
        bookingId,
        channel,
        unlockedRoom,
        unlockedRooms,
        cancelledCount: cancelRes?.cancelledCount || 0
      });

      return jsonResponse(
        {
          success: true,
          message: "Reservation Cancelled Successfully",
          bookingId,
          cmBookingId,
          unlockedRoom,
          unlockedRooms,
          cancelledCount: cancelRes?.cancelledCount || 0,
          status: "CANCELLED"
        },
        200
      );
    }

    // -------------------------------------------------------------
    // ACTION: BOOK or MODIFY (Atomic multi-room allocation + advisory lock)
    // -------------------------------------------------------------
    const specialRequests =
      typeof payload.specialRequests === "string"
        ? payload.specialRequests
        : payload.specialRequests
        ? JSON.stringify(payload.specialRequests)
        : "";

    const guest = payload.guest || {};
    const primaryGuestName =
      sanitizeGuestName([guest.firstName, guest.lastName].filter(Boolean).join(" ")) ||
      sanitizeGuestName(guest.fullName || guest.name || guest.guestName) ||
      extractRoomGuestName(payload.rooms?.[0], "") ||
      extractXmlGuestName(payload.payload) ||
      extractRequestGuestName(specialRequests) ||
      `Guest (${channel})`;

    // Use IST (Asia/Kolkata) hotel business date so upcoming future OTA bookings never lock rooms early
    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const todayStr = istNow.toISOString().split("T")[0];
    const tomorrowStr = new Date(istNow.getTime() + 86400000).toISOString().split("T")[0];
    const checkIn = String(payload.checkin || payload.checkIn || todayStr).slice(0, 10);
    const checkOut = String(payload.checkout || payload.checkOut || tomorrowStr).slice(0, 10);
    const nights = Math.max(1, Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86400000) || 1);

    const isPayAtHotel = Boolean(payload.pah);
    const totalAmount = round2(Number(payload.amount?.amountAfterTax) || Number(payload.amount?.amountBeforeTax) || 0);
    const totalPaid = isPayAtHotel ? 0 : totalAmount;
    const totalCommission = round2(Number(payload.amount?.commission) || 0);

    const units = expandAiosellRoomUnits(payload, primaryGuestName);
    const amountShares = splitTotalByWeights(totalAmount, units);
    const paidShares = splitTotalByWeights(totalPaid, units);
    const commissionShares = splitTotalByWeights(totalCommission, units);

    const rpcRoomsPayload = units.map((u, i) => ({
      room_index: u.room_index,
      room_category: u.room_category,
      rate_plan: u.rate_plan,
      guest_name: u.guest_name,
      adults: u.adults,
      children: u.children,
      amount: amountShares[i],
      paid: paidShares[i],
      due: round2(Math.max(0, amountShares[i] - paidShares[i])),
      commission: commissionShares[i]
    }));

    const { data: upsertRes, error: rpcErr } = await supabase.rpc("aiosell_upsert_multiroom_booking", {
      p_hotel_id: resolvedHotelId,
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
        guest_country: guest.address?.country || "India",
        special_requests: specialRequests,
        pah: isPayAtHotel,
        payment_mode: isPayAtHotel ? "Pay at Hotel (Cash/Card/UPI)" : "Prepaid (OTA Virtual Card)",
        payment_ref: cmBookingId,
        raw_payload: payload
      },
      p_rooms: rpcRoomsPayload
    });

    if (rpcErr) {
      console.error("[aiosell-webhook] Upsert RPC failed:", rpcErr);
      return jsonResponse({ success: false, message: `Reservation save error: ${rpcErr.message}` }, 500);
    }

    const allocatedEntries = Array.isArray(upsertRes?.allocatedRooms) ? upsertRes.allocatedRooms : [];
    const allocatedRoomNumbers = allocatedEntries.map((r: any) => r.roomNumber).filter(Boolean);
    const allocatedRoomNumber = allocatedRoomNumbers[0] || null;

    await broadcastRealtimeSync({
      action,
      hotelId: resolvedHotelId,
      bookingId,
      cmBookingId,
      channel,
      allocatedRoom: allocatedRoomNumber,
      allocatedRooms: allocatedRoomNumbers,
      totalRooms: allocatedEntries.length || rpcRoomsPayload.length,
      checkIn,
      checkOut,
      guestName: primaryGuestName
    });

    return jsonResponse(
      {
        success: true,
        message: action === "modify" ? "Reservation Modified Successfully" : "Reservation Updated Successfully",
        bookingId,
        cmBookingId,
        totalRooms: allocatedEntries.length || rpcRoomsPayload.length,
        allocatedRoom: allocatedRoomNumber,
        allocatedRooms: allocatedRoomNumbers,
        status: allocatedEntries[0]?.status || "CONFIRMED"
      },
      200
    );
  } catch (err: any) {
    console.error("[aiosell-webhook] Error:", err);
    return jsonResponse({ success: false, message: err?.message || "Internal webhook error." }, 500);
  }
});
