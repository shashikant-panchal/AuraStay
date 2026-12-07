/**
 * Shared PMS business-rule helpers (zero API calls, single source of truth):
 * - Cancelled/No-Show revenue exclusion
 * - Booking.com OTA payment-option suppression
 * - Driver WhatsApp message deep-linking
 * - High-clarity free-tier ID photo compression
 */
import { compressImageFile } from './imageCompression.js';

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
 * Compress a customer Aadhaar / ID proof photo or scan aggressively for Free-Tier Supabase storage.
 * Keeps Aadhaar/Passport/DL text & face legible (~760px max dim, <= 28 KB WebP/JPEG).
 */
export async function compressCustomerIdPhoto(file) {
  return compressImageFile(file, { maxDim: 760, maxBytes: 28 * 1024 });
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

/**
 * Normalize dates like 'YYYY-MM-DD', '2026-12-07T...', or 'DD/MM/YYYY' -> 'YYYY-MM-DD'.
 */
export function normalizeIsoDateOnly(rawDate) {
  if (!rawDate) return '';
  const str = String(rawDate).trim();
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  const dmyMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return '';
}

/**
 * Resolve accounting date ('YYYY-MM-DD') for a reservation based on Check-In vs Booked-On basis.
 */
export function getReservationAccountingDate(res, dateBasis = 'CHECK_IN') {
  if (!res) return '';
  if (dateBasis === 'BOOKED_ON') {
    return (
      normalizeIsoDateOnly(res.createdAt || res.created_at || res.bookedOn || res.booked_on) ||
      normalizeIsoDateOnly(res.checkIn || res.check_in)
    );
  }
  return (
    normalizeIsoDateOnly(res.checkIn || res.check_in) ||
    normalizeIsoDateOnly(res.createdAt || res.created_at || res.bookedOn || res.booked_on)
  );
}

/**
 * Format 'YYYY-MM' -> Full readable month name + year (e.g. '2026-12' -> 'December 2026').
 */
export function formatMonthLabel(monthKey) {
  const m = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey || 'Unknown Month';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Unified 5% GST calculator (2.5% CGST + 2.5% SGST).
 */
export function calculateGst5Breakdown(amount, { taxInclusive = true } = {}) {
  const cleanAmt = Math.max(0, Number(amount) || 0);
  if (taxInclusive) {
    const taxable = Math.round(cleanAmt / 1.05);
    const totalGst = Math.round(cleanAmt - taxable);
    const cgst = Math.round(totalGst / 2);
    const sgst = Math.max(0, totalGst - cgst);
    return { taxable, cgst, sgst, totalGst, total: Math.round(cleanAmt) };
  }
  const taxable = Math.round(cleanAmt);
  const cgst = Math.round(taxable * 0.025);
  const sgst = Math.round(taxable * 0.025);
  const totalGst = cgst + sgst;
  return { taxable, cgst, sgst, totalGst, total: taxable + totalGst };
}

/**
 * Normalize raw booking source/channel strings into clean Booking Site names
 * (e.g. 'Expedia Affiliate Network (Aiosell Channel Manager)' -> 'Expedia').
 */
export function normalizeBookingSite(rawSource) {
  const s = String(rawSource || '').trim();
  if (!s) return 'Direct Booking';
  const low = s.toLowerCase();
  if (low.includes('booking.com') || low.includes('bookingcom')) return 'Booking.com';
  if (low.includes('expedia') || low.includes('hotels.com')) return 'Expedia';
  if (low.includes('airbnb')) return 'Airbnb';
  if (low.includes('agoda')) return 'Agoda';
  if (low.includes('makemytrip') || low.includes('mmt')) return 'MakeMyTrip';
  if (low.includes('goibibo')) return 'Goibibo';
  if (low.includes('easemytrip')) return 'EaseMyTrip';
  if (low.includes('cleartrip')) return 'Cleartrip';
  if (low.includes('yatra')) return 'Yatra';
  if (low.includes('booking engine') || low.includes('website')) return 'Booking Engine';
  if (low.includes('walk-in') || low.includes('walkin')) return 'Direct Walk-In';
  if (low.includes('front desk') || low === 'direct' || low.includes('direct booking') || low === 'manual') {
    return 'Direct Booking';
  }
  const stripped = s.replace(/\s*\(Aiosell[^)]*\)\s*/gi, '').trim();
  if (!stripped) return 'Other OTA';
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

/**
 * Summarize reservation revenue month-wise strictly from cached reservations (0 extra API calls).
 * - Excludes CANCELLED / NO_SHOW bookings from active income/revenue
 * - Tracks cancelled count & cancelled amount separately per month and in totals
 * - Supports month filter ('YYYY-MM' | 'ALL'), From/To date-range filters, and Booking Site filter
 */
export function summarizeRevenueByMonth(
  reservations = [],
  { dateBasis = 'CHECK_IN', selectedMonth = 'ALL', fromDate = '', toDate = '', bookingSite = 'ALL' } = {}
) {
  const list = Array.isArray(reservations) ? reservations : [];
  const allMonthMap = new Map();
  const filteredMonthMap = new Map();
  const siteSet = new Set();
  const activeBookings = [];
  const cancelledBookings = [];

  const ensureBucket = (map, monthKey) => {
    if (!map.has(monthKey)) {
      map.set(monthKey, {
        monthKey,
        monthName: formatMonthLabel(monthKey),
        activeCount: 0,
        activeNights: 0,
        grossRevenue: 0,
        collectedAmount: 0,
        pendingAmount: 0,
        taxableTurnover: 0,
        cgst25: 0,
        sgst25: 0,
        gst5Amount: 0,
        cancelledCount: 0,
        cancelledAmount: 0
      });
    }
    return map.get(monthKey);
  };

  list.forEach((res) => {
    if (!res) return;
    const siteName = normalizeBookingSite(res.source);
    siteSet.add(siteName);
    const dateKey = getReservationAccountingDate(res, dateBasis);
    const monthKey = dateKey ? dateKey.slice(0, 7) : 'Unknown';
    if (monthKey !== 'Unknown') {
      ensureBucket(allMonthMap, monthKey);
    }

    const amt = round2Currency(
      res.amount !== undefined && res.amount !== null && !Number.isNaN(Number(res.amount))
        ? Number(res.amount)
        : Number(res.total || res.price || 0)
    );
    const rawPaid = res.paid !== undefined && res.paid !== null && !Number.isNaN(Number(res.paid))
      ? Number(res.paid)
      : Number(res.advance_paid || 0);
    const stPay = String(res.payment || '').trim().toUpperCase();
    const collected = rawPaid > 0 ? Math.min(amt, round2Currency(rawPaid)) : stPay === 'PAID' ? amt : 0;
    const nights = Math.max(1, Number(res.nights) || 1);
    const cancelled = isCancelledReservation(res);
    const active = !cancelled && isActiveRevenueReservation(res);
    const matchesSite = !bookingSite || bookingSite === 'ALL' || siteName === bookingSite;

    if (monthKey !== 'Unknown' && matchesSite) {
      const allB = ensureBucket(allMonthMap, monthKey);
      if (active) {
        allB.activeCount += 1;
        allB.activeNights += nights;
        allB.grossRevenue = round2Currency(allB.grossRevenue + amt);
        allB.collectedAmount = round2Currency(allB.collectedAmount + collected);
        allB.pendingAmount = round2Currency(Math.max(0, allB.grossRevenue - allB.collectedAmount));
        const gstInfo = calculateGst5Breakdown(amt, { taxInclusive: true });
        allB.taxableTurnover += gstInfo.taxable;
        allB.cgst25 += gstInfo.cgst;
        allB.sgst25 += gstInfo.sgst;
        allB.gst5Amount += gstInfo.totalGst;
      } else if (cancelled) {
        allB.cancelledCount += 1;
        allB.cancelledAmount = round2Currency(allB.cancelledAmount + amt);
      }
    }

    const matchesMonth = !selectedMonth || selectedMonth === 'ALL' || monthKey === selectedMonth;
    const matchesFrom = !fromDate || (dateKey && dateKey >= fromDate);
    const matchesTo = !toDate || (dateKey && dateKey <= toDate);

    if (!matchesSite || !matchesMonth || !matchesFrom || !matchesTo) return;

    const bucket = ensureBucket(filteredMonthMap, monthKey);
    if (active) {
      bucket.activeCount += 1;
      bucket.activeNights += nights;
      bucket.grossRevenue = round2Currency(bucket.grossRevenue + amt);
      bucket.collectedAmount = round2Currency(bucket.collectedAmount + collected);
      bucket.pendingAmount = round2Currency(Math.max(0, bucket.grossRevenue - bucket.collectedAmount));
      const gstInfo = calculateGst5Breakdown(amt, { taxInclusive: true });
      bucket.taxableTurnover += gstInfo.taxable;
      bucket.cgst25 += gstInfo.cgst;
      bucket.sgst25 += gstInfo.sgst;
      bucket.gst5Amount += gstInfo.totalGst;
      activeBookings.push({
        ...res,
        accountingDate: dateKey,
        monthKey,
        monthName: bucket.monthName,
        effectiveAmount: amt,
        effectivePaid: collected,
        effectivePending: round2Currency(Math.max(0, amt - collected))
      });
    } else if (cancelled) {
      bucket.cancelledCount += 1;
      bucket.cancelledAmount = round2Currency(bucket.cancelledAmount + amt);
      cancelledBookings.push({
        ...res,
        accountingDate: dateKey,
        monthKey,
        monthName: bucket.monthName,
        cancelledAmount: amt
      });
    }
  });

  const availableMonths = Array.from(allMonthMap.values())
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
    .map((m) => ({ monthKey: m.monthKey, monthName: m.monthName }));

  const monthlyBreakdown = Array.from(filteredMonthMap.values()).sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );

  const totals = monthlyBreakdown.reduce(
    (acc, m) => ({
      activeCount: acc.activeCount + m.activeCount,
      activeNights: acc.activeNights + m.activeNights,
      grossRevenue: round2Currency(acc.grossRevenue + m.grossRevenue),
      collectedAmount: round2Currency(acc.collectedAmount + m.collectedAmount),
      pendingAmount: round2Currency(acc.pendingAmount + m.pendingAmount),
      taxableTurnover: acc.taxableTurnover + m.taxableTurnover,
      cgst25: acc.cgst25 + m.cgst25,
      sgst25: acc.sgst25 + m.sgst25,
      gst5Amount: acc.gst5Amount + m.gst5Amount,
      cancelledCount: acc.cancelledCount + m.cancelledCount,
      cancelledAmount: round2Currency(acc.cancelledAmount + m.cancelledAmount)
    }),
    {
      activeCount: 0,
      activeNights: 0,
      grossRevenue: 0,
      collectedAmount: 0,
      pendingAmount: 0,
      taxableTurnover: 0,
      cgst25: 0,
      sgst25: 0,
      gst5Amount: 0,
      cancelledCount: 0,
      cancelledAmount: 0
    }
  );

  activeBookings.sort((a, b) => (b.accountingDate || '').localeCompare(a.accountingDate || ''));
  cancelledBookings.sort((a, b) => (b.accountingDate || '').localeCompare(a.accountingDate || ''));

  const availableSites = Array.from(siteSet).sort((a, b) => a.localeCompare(b));

  return {
    availableMonths,
    availableSites,
    monthlyBreakdown,
    activeBookings,
    cancelledBookings,
    totals
  };
}
