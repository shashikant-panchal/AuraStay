/**
 * Shared PMS business-rule helpers (zero API calls, single source of truth):
 * - Cancelled/No-Show revenue exclusion
 * - Booking.com OTA payment-option suppression
 * - Driver WhatsApp message deep-linking
 * - High-clarity free-tier ID photo compression
 */
import { compressImageFile } from './imageCompression';

export function isCancelledStatus(status) {
  const s = String(status || '').trim().toUpperCase();
  return s === 'CANCELLED' || s === 'CANCELED' || s === 'NO_SHOW' || s === 'NOSHOW';
}

export function isCancelledReservation(res) {
  if (!res) return false;
  return isCancelledStatus(res.status || res.booking_status || res.bookingStatus);
}

export function isActiveRevenueReservation(res) {
  if (!res) return false;
  return !isCancelledReservation(res);
}

export function isCheckedOutStatus(status) {
  const s = String(status || '').trim().toUpperCase();
  return s === 'CHECKED_OUT' || s === 'CHECKEDOUT';
}

export function isBookingComSource(sourceOrRes) {
  if (!sourceOrRes) return false;
  if (typeof sourceOrRes === 'string') {
    const low = sourceOrRes.toLowerCase();
    return low.includes('booking.com') || low.includes('bookingcom');
  }
  const fields = [
    sourceOrRes.source,
    sourceOrRes.otaChannel,
    sourceOrRes.ota_channel,
    sourceOrRes.bookingSource,
    sourceOrRes.guestType,
    sourceOrRes.channel,
    sourceOrRes.activeReservation?.source,
    sourceOrRes.rawRes?.source
  ];
  return fields.some(val => {
    const low = String(val || '').toLowerCase();
    return low.includes('booking.com') || low.includes('bookingcom');
  });
}

export function sanitizeWhatsAppDigits(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  // Default Indian country code (+91) for standard 10-digit mobile numbers
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

export function buildDriverWhatsAppUrl({
  driverName = '',
  driverPhone = '',
  guestName = '',
  guestPhone = '',
  roomNumber = '',
  hotelName = 'Hotel',
  hotelAddress = '',
  hotelPhone = '',
  pickupLocation = '',
  dropLocation = '',
  pickupTime = '',
  vehicleNumber = '',
  cabType = '',
  fare = '',
  checkIn = '',
  checkOut = '',
  notes = ''
} = {}) {
  const digits = sanitizeWhatsAppDigits(driverPhone);
  if (!digits) return '';

  const lines = [
    `Hello ${driverName ? driverName.trim() : 'Driver'},`,
    `Greetings from *${hotelName}*.`,
    ''
  ];

  if (pickupLocation || dropLocation) {
    lines.push('*Cab / Transfer Assignment Details:*');
    if (guestName) lines.push(`• Guest: ${guestName}${roomNumber ? ` (Room #${roomNumber})` : ''}`);
    if (guestPhone) lines.push(`• Guest Phone: ${guestPhone}`);
    if (pickupLocation) lines.push(`• Pickup: ${pickupLocation}`);
    if (dropLocation) lines.push(`• Drop: ${dropLocation}`);
    if (pickupTime) lines.push(`• Pickup Time: ${pickupTime}`);
    if (cabType) lines.push(`• Cab Type: ${cabType}`);
    if (vehicleNumber) lines.push(`• Vehicle No: ${vehicleNumber}`);
    if (fare) lines.push(`• Fare: ₹${Number(fare).toLocaleString('en-IN')}`);
  } else {
    lines.push('*Guest Stay & Coordination Details:*');
    if (guestName) lines.push(`• Guest: ${guestName}`);
    if (roomNumber) lines.push(`• Room: #${roomNumber}`);
    if (checkIn || checkOut) lines.push(`• Stay: ${checkIn || 'Today'} to ${checkOut || 'Checkout'}`);
    if (hotelAddress) lines.push(`• Property Address: ${hotelAddress}`);
  }

  if (notes) lines.push(`• Note: ${notes}`);
  if (hotelPhone) lines.push(`\nFront Desk Contact: ${hotelPhone}`);
  lines.push('\nThank you!');

  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildGuestDriverInfoWhatsAppUrl({
  guestName = '',
  guestPhone = '',
  driverName = '',
  driverPhone = '',
  vehicleNumber = '',
  cabType = '',
  pickupLocation = '',
  dropLocation = '',
  pickupTime = '',
  hotelName = 'Hotel'
} = {}) {
  const digits = sanitizeWhatsAppDigits(guestPhone);
  if (!digits) return '';

  const lines = [
    `Dear ${guestName || 'Guest'},`,
    `Your cab from *${hotelName}* has been arranged.`,
    '',
    `• Driver Name: ${driverName || 'Assigned Driver'}`,
    `• Driver Phone: ${driverPhone || 'Will call shortly'}`,
    vehicleNumber ? `• Vehicle No: ${vehicleNumber}` : null,
    cabType ? `• Vehicle: ${cabType}` : null,
    pickupTime ? `• Pickup Time: ${pickupTime}` : null,
    pickupLocation ? `• Pickup: ${pickupLocation}` : null,
    dropLocation ? `• Drop: ${dropLocation}` : null,
    '',
    'Have a pleasant journey!'
  ].filter(Boolean);

  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

/**
 * Compress a customer ID proof photo/scan for Free-Tier Supabase storage.
 * Keeps Aadhaar/Passport/DL text legible (~960px max dim, <= 55 KB WebP/JPEG).
 */
export async function compressCustomerIdPhoto(file) {
  return compressImageFile(file, { maxDim: 960, maxBytes: 55 * 1024 });
}

const MULTI_ROOM_SUFFIX_RE = /-R(\d+)$/i;

function round2Currency(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function extractRoomNumFromReservation(res) {
  if (!res) return '';
  const direct = String(res.room_number || res.roomNumber || '').trim();
  if (direct && !/unassigned/i.test(direct)) {
    const cleaned = direct.replace(/^Room\s*/i, '').trim();
    if (cleaned) return cleaned;
  }
  const fromRoom = String(res.room || '').match(/\b(\d+)\b/)?.[1];
  return fromRoom || '';
}

export function getReservationGroupKey(res) {
  if (!res) return '';
  const cm = String(res.cmBookingId || res.cm_booking_id || '').trim();
  if (cm) return cm;
  const rawId = String(res.id || '').trim();
  return rawId.replace(MULTI_ROOM_SUFFIX_RE, '') || rawId;
}

export function getSiblingReservations(reservation, allReservations = [], { includeCancelled = false } = {}) {
  if (!reservation) return [];
  const list = Array.isArray(allReservations) ? allReservations : [];
  const myId = String(reservation.id || '').trim();
  const myCm = String(reservation.cmBookingId || reservation.cm_booking_id || '').trim();
  const myBase = myId.replace(MULTI_ROOM_SUFFIX_RE, '');
  const myHotel = reservation.hotelId || reservation.hotel_id || '';
  const myIsCancelled = isCancelledReservation(reservation);

  const matched = list.filter((r) => {
    if (!r) return false;
    const rHotel = r.hotelId || r.hotel_id || '';
    if (myHotel && rHotel && rHotel !== myHotel) return false;

    const rId = String(r.id || '').trim();
    const rCm = String(r.cmBookingId || r.cm_booking_id || '').trim();
    const rBase = rId.replace(MULTI_ROOM_SUFFIX_RE, '');

    if (myCm && rCm && myCm === rCm) return true;
    if (myBase && rBase === myBase) {
      if (rId === myId) return true;
      if (MULTI_ROOM_SUFFIX_RE.test(rId) || MULTI_ROOM_SUFFIX_RE.test(myId)) return true;
    }
    return false;
  });

  let siblings = matched.length > 0 ? matched : [reservation];
  if (!includeCancelled && !myIsCancelled) {
    const activeOnly = siblings.filter((s) => !isCancelledReservation(s));
    if (activeOnly.length > 0) siblings = activeOnly;
  }

  return [...siblings].sort((a, b) => {
    const idxA = Number(a.roomIndex || a.room_index) || (MULTI_ROOM_SUFFIX_RE.test(String(a.id || '')) ? Number(String(a.id).match(MULTI_ROOM_SUFFIX_RE)[1]) : 1);
    const idxB = Number(b.roomIndex || b.room_index) || (MULTI_ROOM_SUFFIX_RE.test(String(b.id || '')) ? Number(String(b.id).match(MULTI_ROOM_SUFFIX_RE)[1]) : 1);
    if (idxA !== idxB) return idxA - idxB;
    const rmA = extractRoomNumFromReservation(a);
    const rmB = extractRoomNumFromReservation(b);
    return rmA.localeCompare(rmB, undefined, { numeric: true });
  });
}

export function summarizeBookingGroup(reservation, allReservations = [], { includeCancelled = false } = {}) {
  if (!reservation) {
    return {
      masterBookingId: '',
      siblings: [],
      allocatedCount: 0,
      totalRooms: 1,
      isMultiRoom: false,
      roomsDetail: [],
      roomNumbers: [],
      roomNumbersLabel: 'Unassigned',
      categoryBreakdown: 'Standard Room × 1',
      guestNames: [],
      totalAdults: 1,
      totalChildren: 0,
      totalAmount: 0,
      totalPaid: 0,
      totalDue: 0,
      paymentStatus: 'PENDING'
    };
  }

  const siblings = getSiblingReservations(reservation, allReservations, { includeCancelled });
  const myCm = String(reservation.cmBookingId || reservation.cm_booking_id || '').trim();
  const myBase = String(reservation.id || '').trim().replace(MULTI_ROOM_SUFFIX_RE, '');
  const masterBookingId = myCm || myBase || String(reservation.id || '');
  const declaredTotal = Math.max(
    siblings.length,
    ...siblings.map((s) => Number(s.totalRooms || s.total_rooms) || 1)
  );
  const isMultiRoom = siblings.length > 1 || declaredTotal > 1;

  const categoryCounts = new Map();
  const guestNameSet = new Set();
  const roomNumbers = [];
  let totalAdults = 0;
  let totalChildren = 0;
  let totalAmount = 0;
  let totalPaid = 0;

  const roomsDetail = siblings.map((s, idx) => {
    const rmNum = extractRoomNumFromReservation(s) || 'Pending';
    if (rmNum && rmNum !== 'Pending' && !roomNumbers.includes(rmNum)) roomNumbers.push(rmNum);
    const cat = String(s.roomType || s.room_type || 'Standard Room').trim();
    categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);

    const gName = String(s.guest || reservation.guest || 'Guest').trim();
    if (gName) guestNameSet.add(gName);

    const adults = Math.max(1, Number(s.adults) || 2);
    const children = Math.max(0, Number(s.children) || 0);
    totalAdults += adults;
    totalChildren += children;

    const amt = round2Currency(
      s.amount !== undefined && s.amount !== null && !Number.isNaN(Number(s.amount))
        ? Number(s.amount)
        : Number(s.total || 0)
    );
    const rawPaid = s.paid !== undefined && s.paid !== null && !Number.isNaN(Number(s.paid))
      ? Number(s.paid)
      : Number(s.advance_paid || 0);
    const stPay = String(s.payment || '').trim().toUpperCase();
    const effectivePaid = rawPaid > 0 ? round2Currency(rawPaid) : (stPay === 'PAID' ? amt : 0);

    totalAmount = round2Currency(totalAmount + amt);
    totalPaid = round2Currency(totalPaid + effectivePaid);

    return {
      id: s.id,
      roomIndex: Number(s.roomIndex || s.room_index) || idx + 1,
      roomNumber: rmNum,
      roomType: cat,
      ratePlan: s.ratePlan || s.rate_plan || 'EP - Room Only',
      guest: gName,
      adults,
      children,
      status: String(s.status || 'CONFIRMED').toUpperCase(),
      payment: stPay || (amt > 0 && effectivePaid >= amt ? 'PAID' : 'PENDING'),
      amount: amt,
      paid: effectivePaid,
      due: round2Currency(Math.max(0, amt - effectivePaid)),
      nights: Math.max(1, Number(s.nights) || 1),
      checkIn: String(s.checkIn || s.check_in || '').slice(0, 10),
      checkOut: String(s.checkOut || s.check_out || '').slice(0, 10)
    };
  });

  const categoryBreakdown = Array.from(categoryCounts.entries())
    .map(([cat, count]) => `${cat} × ${count}`)
    .join(', ');
  const roomsWithCategoryLabel = roomsDetail
    .map((rm) => `Room #${rm.roomNumber} (${String(rm.roomType || 'Standard').replace(/\s+Room$/i, '')})`)
    .join(', ');
  const totalDue = round2Currency(Math.max(0, totalAmount - totalPaid));
  const paymentStatus = totalAmount > 0 && totalDue <= 0.01
    ? 'PAID'
    : totalPaid > 0
      ? 'PARTIAL'
      : 'PENDING';

  return {
    masterBookingId,
    siblings,
    allocatedCount: siblings.length,
    totalRooms: declaredTotal,
    isMultiRoom,
    roomsDetail,
    roomNumbers,
    roomNumbersLabel: roomNumbers.length > 0 ? roomNumbers.join(', ') : 'Unassigned',
    roomsHashLabel: roomNumbers.length > 0 ? roomNumbers.map((n) => `#${n}`).join(', ') : 'Unassigned',
    roomsWithCategoryLabel: roomsWithCategoryLabel || 'Unassigned',
    categoryBreakdown: categoryBreakdown || `${reservation.roomType || reservation.room_type || 'Standard Room'} × 1`,
    guestNames: Array.from(guestNameSet),
    totalAdults,
    totalChildren,
    totalAmount,
    totalPaid,
    totalDue,
    paymentStatus
  };
}
