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
