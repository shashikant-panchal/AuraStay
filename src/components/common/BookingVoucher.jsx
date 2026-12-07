import React, { useState, useEffect, useMemo } from 'react';
import { Printer, X, Edit3, Check, Layers } from 'lucide-react';
import aavasaLogo from '../../assets/aavasa-logo.webp';
import { useDashboard } from '../../context/DashboardContext';
import { summarizeBookingGroup, isCancelledStatus } from '../../utils/bookingHelpers';

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Architectural Neoclassical Hotel Emblem Logo matching Image 2 & 3
 */
export function HotelVoucherLogo({ className = "w-16 h-16", logoUrl, hotelName }) {
  return (
    <img
      src={logoUrl || aavasaLogo || "./aavasa-logo.webp"}
      alt={hotelName || "Property Logo"}
      className={`${className} object-contain rounded-md`}
      onError={(e) => {
        e.currentTarget.onerror = null;
        e.currentTarget.src = aavasaLogo || './aavasa-logo.webp';
      }}
    />
  );
}

/**
 * Complete, Un-clipped Booking Invoice & Tax Invoice
 * Automatically consolidates all rooms of a multi-room booking into one
 * complete invoice (with an optional Single Room toggle for screen preview/print).
 */
export default function BookingVoucher({
  room,
  reservation,
  folioItems = [],
  paymentEntries = [],
  discountPercent = 0,
  currentHotel = {},
  voucherType = 'BOOKING INVOICE',
  voucherNo,
  voucherDate,
  onClose
}) {
  const { reservations = [], updateReservationGuestName } = useDashboard();
  const liveReservation = reservation?.id
    ? reservations.find(r => String(r.id) === String(reservation.id))
    : null;

  const baseReservation = liveReservation ? { ...reservation, ...liveReservation } : reservation;

  // Group summary across all sibling rooms (0 extra API calls)
  const groupSummary = useMemo(
    () => summarizeBookingGroup(baseReservation, reservations),
    [baseReservation, reservations]
  );

  // Default to Complete Consolidated Booking Invoice whenever booking has >1 room
  const [invoiceScope, setInvoiceScope] = useState('consolidated'); // 'consolidated' | 'single'
  useEffect(() => {
    setInvoiceScope('consolidated');
  }, [reservation?.id]);

  const useConsolidated = groupSummary.isMultiRoom && invoiceScope === 'consolidated';

  // Currency state (defaults to Indian Rupee ₹)
  const [selectedCurrency, setSelectedCurrency] = useState(
    currentHotel?.currencySymbol || '₹'
  );

  const displayDocType = String(voucherType || 'BOOKING INVOICE').replace(/BOOKING VOUCHER/i, 'BOOKING INVOICE');

  const roomNum = String(room?.room_number || room?.roomNumber || room?.number || baseReservation?.room_number || String(baseReservation?.room || '').replace(/\D/g, '') || '101');
  const roomCategory = String(room?.category || room?.type || baseReservation?.room_type || baseReservation?.roomType || 'DELUXE ROOM').toUpperCase();
  const resolvedGuestName = baseReservation?.guest || reservation?.guest || reservation?.name || room?.guest || 'Valued Guest';

  const [localGuestName, setLocalGuestName] = useState(resolvedGuestName);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftGuestName, setDraftGuestName] = useState(resolvedGuestName);
  const [isSavingName, setIsSavingName] = useState(false);

  useEffect(() => {
    setLocalGuestName(resolvedGuestName);
    if (!isEditingName) {
      setDraftGuestName(resolvedGuestName);
    }
  }, [resolvedGuestName, reservation?.id]);

  const guestName = localGuestName;

  const handleSaveGuestName = async (e) => {
    e.preventDefault();
    const cleanName = draftGuestName.trim();
    if (!cleanName) return;
    if (cleanName === localGuestName) {
      setIsEditingName(false);
      return;
    }

    const resId = reservation?.id || liveReservation?.id;
    if (resId && updateReservationGuestName) {
      setIsSavingName(true);
      try {
        const result = await updateReservationGuestName(resId, cleanName);
        if (result?.success) {
          setLocalGuestName(result.guest || cleanName);
          setIsEditingName(false);
        }
      } finally {
        setIsSavingName(false);
      }
    } else {
      setLocalGuestName(cleanName);
      setIsEditingName(false);
    }
  };

  const phone = baseReservation?.phone || baseReservation?.guestPhone || baseReservation?.guest_phone || '';
  const email = baseReservation?.email || baseReservation?.guestEmail || baseReservation?.guest_email || '';
  const address = baseReservation?.address || baseReservation?.idCity || baseReservation?.guest_id_city || currentHotel?.city || 'Bengaluru';
  const organisation = baseReservation?.organisation || baseReservation?.company || 'Direct Guest';
  const gstin = baseReservation?.gstin || baseReservation?.gst || 'Unregistered / Direct';

  // Dates & Captured Check-In / Check-Out Timestamps
  const checkInRaw = baseReservation?.check_in || baseReservation?.checkIn || new Date().toISOString().split('T')[0];
  const checkOutRaw = baseReservation?.check_out || baseReservation?.checkOut || new Date(Date.now() + 86400000).toISOString().split('T')[0];
  const actualCheckInRaw = baseReservation?.actualCheckInTime || baseReservation?.actual_check_in_time || '';
  const actualCheckOutRaw = baseReservation?.actualCheckOutTime || baseReservation?.actual_check_out_time || '';

  const calculateNights = (start, end) => {
    try {
      const d1 = new Date(start);
      const d2 = new Date(end);
      const diffDays = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
      return diffDays > 0 ? diffDays : (baseReservation?.nights || 1);
    } catch {
      return baseReservation?.nights || 1;
    }
  };
  const nights = calculateNights(checkInRaw, checkOutRaw);

  const formatDateDDMMMYYYY = (dateInput) => {
    try {
      const d = dateInput ? new Date(dateInput) : new Date();
      if (isNaN(d.getTime())) return new Date().toLocaleDateString('en-GB');
      const day = String(d.getDate()).padStart(2, '0');
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${day}-${months[d.getMonth()]}-${d.getFullYear()}`;
    } catch {
      return new Date().toLocaleDateString('en-GB');
    }
  };

  const formatDateTime = (dateInput, defaultTime = '12:00 PM') => {
    try {
      const rawStr = dateInput ? String(dateInput).trim() : '';
      const hasExplicitTime = rawStr.includes('T') || /\d{2}:\d{2}/.test(rawStr);
      const normalized = rawStr.includes(' ') && !rawStr.includes('T') ? rawStr.replace(' ', 'T') : rawStr;
      const d = normalized ? new Date(normalized) : new Date();
      if (isNaN(d.getTime())) return `${formatDateDDMMMYYYY(new Date())} ${defaultTime}`;
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const day = String(d.getDate()).padStart(2, '0');
      if (hasExplicitTime) {
        const timeFormatted = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase();
        return `${months[d.getMonth()]} ${day}, ${d.getFullYear()} • ${timeFormatted}`;
      }
      return `${months[d.getMonth()]} ${day}, ${d.getFullYear()} (${defaultTime})`;
    } catch {
      return `${formatDateDDMMMYYYY(new Date())} ${defaultTime}`;
    }
  };

  const formatCapturedTimestamp = (ts) => {
    if (!ts) return '';
    try {
      const normalized = String(ts).trim().includes(' ') && !String(ts).includes('T')
        ? String(ts).trim().replace(' ', 'T')
        : String(ts).trim();
      const d = new Date(normalized);
      if (isNaN(d.getTime())) return String(ts);
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const day = String(d.getDate()).padStart(2, '0');
      const timeStr = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase();
      return `${day}-${months[d.getMonth()]}-${d.getFullYear()}, ${timeStr}`;
    } catch {
      return String(ts);
    }
  };

  const upperStatus = String(baseReservation?.status || 'CONFIRMED').toUpperCase();
  const displayBookingStatus =
    upperStatus === 'CHECKED_IN' || upperStatus === 'CHECKEDIN' || upperStatus === 'OCCUPIED'
      ? 'Checked-In (Occupied)'
      : upperStatus === 'CHECKED_OUT' || upperStatus === 'CHECKEDOUT'
        ? 'Checked-Out (Completed)'
        : isCancelledStatus(upperStatus)
          ? 'Cancelled'
          : 'Reserved (Confirmed — Awaiting Check-In)';

  const actualCheckInDisplay = actualCheckInRaw ? formatCapturedTimestamp(actualCheckInRaw) : 'Pending Check-In';
  const actualCheckOutDisplay = actualCheckOutRaw
    ? formatCapturedTimestamp(actualCheckOutRaw)
    : (upperStatus === 'CHECKED_IN' || upperStatus === 'OCCUPIED' ? 'In-House (Active Stay)' : 'Scheduled (Not Checked Out)');

  const displayDate = voucherDate || formatDateDDMMMYYYY(new Date());
  const displayVoucherNo = useConsolidated
    ? (groupSummary.masterBookingId || voucherNo || baseReservation?.id || `INV-${roomNum}`)
    : (voucherNo || baseReservation?.id || `INV-${roomNum}`);

  // Hotel Info
  const hotelName = currentHotel?.name || 'Hotel Admin';
  const operatingUnit = currentHotel?.operatingUnit || (currentHotel?.ownerName ? `Managed by ${currentHotel.ownerName}` : 'Hospitality Operations');
  const hotelAddress = currentHotel?.address || (currentHotel?.city ? `${currentHotel.city}, India` : 'India');
  const hotelPhone = currentHotel?.mobile || currentHotel?.phone || 'N/A';
  const hotelEmail = currentHotel?.email || 'N/A';
  const hotelWebsite = currentHotel?.website || '';

  // Optional GST toggle
  const [isGstEnabled, setIsGstEnabled] = useState(false);

  // Build itemized room rows (all sibling rooms when consolidated, or active room when single)
  const roomLineItems = useMemo(() => {
    if (useConsolidated && groupSummary.roomsDetail.length > 0) {
      return groupSummary.roomsDetail.map((rm) => {
        const isCurrentEdited = String(rm.id) === String(baseReservation?.id);
        const rmNights = calculateNights(rm.checkIn || checkInRaw, rm.checkOut || checkOutRaw);
        return {
          ...rm,
          guest: isCurrentEdited ? guestName : rm.guest,
          nights: rmNights,
          perNight: rmNights > 0 ? Math.round((rm.amount / rmNights) * 100) / 100 : rm.amount
        };
      });
    }

    const singleAmt = Number(
      baseReservation?.amount !== undefined && baseReservation?.amount !== null && !isNaN(Number(baseReservation.amount))
        ? baseReservation.amount
        : (baseReservation?.total !== undefined && baseReservation?.total !== null && !isNaN(Number(baseReservation.total))
            ? baseReservation.total
            : (baseReservation?.paid || room?.price || room?.tariff || 0))
    );
    const singleRawPaid = baseReservation?.paid !== undefined && baseReservation?.paid !== null && !isNaN(Number(baseReservation.paid))
      ? Number(baseReservation.paid)
      : Number(baseReservation?.advance_paid || 0);
    const singlePayStatus = String(baseReservation?.payment || '').toUpperCase();
    const singleEffectivePaid = singleRawPaid > 0 ? singleRawPaid : (singlePayStatus === 'PAID' ? singleAmt : 0);

    return [{
      id: baseReservation?.id || roomNum,
      roomIndex: 1,
      roomNumber: roomNum,
      roomType: roomCategory,
      ratePlan: baseReservation?.ratePlan || baseReservation?.rate_plan || baseReservation?.plan || 'EP - Room Only',
      guest: guestName,
      adults: Number(baseReservation?.adults) || 1,
      children: Number(baseReservation?.children) || 0,
      status: upperStatus,
      payment: singlePayStatus || (singleEffectivePaid >= singleAmt && singleAmt > 0 ? 'PAID' : 'PENDING'),
      amount: singleAmt,
      paid: singleEffectivePaid,
      due: Math.max(0, singleAmt - singleEffectivePaid),
      nights,
      perNight: nights > 0 ? Math.round((singleAmt / nights) * 100) / 100 : singleAmt
    }];
  }, [useConsolidated, groupSummary, baseReservation, roomNum, roomCategory, guestName, nights, checkInRaw, checkOutRaw, upperStatus, room]);

  // Extra incidental / F&B folio items (excluding the base 'Room Tariff' row)
  const extraChargesList = useMemo(
    () => (Array.isArray(folioItems) ? folioItems.filter(it => it && it.category !== 'Room Tariff') : []),
    [folioItems]
  );

  const extraChargesTotal = Math.round(
    extraChargesList.reduce((sum, it) => sum + (Number(it.amount) || (Number(it.rate) || 0) * (Number(it.qty) || 1)), 0) * 100
  ) / 100;

  const roomsTariffTotal = Math.round(roomLineItems.reduce((s, r) => s + (Number(r.amount) || 0), 0) * 100) / 100;
  const effectiveInvoiceAmount = Math.round((roomsTariffTotal + extraChargesTotal) * 100) / 100;

  const extraPaymentsFromLedger = useMemo(() => {
    if (!Array.isArray(paymentEntries) || paymentEntries.length === 0) return 0;
    const sum = paymentEntries.reduce((s, p) => s + (Number(p?.amount) || 0), 0);
    return Math.round(sum * 100) / 100;
  }, [paymentEntries]);

  const rawRoomsPaid = Math.round(roomLineItems.reduce((s, r) => s + (Number(r.paid) || 0), 0) * 100) / 100;
  const totalPaid = useConsolidated
    ? rawRoomsPaid
    : (extraPaymentsFromLedger > rawRoomsPaid ? Math.min(effectiveInvoiceAmount, extraPaymentsFromLedger) : rawRoomsPaid);
  const balanceDue = Math.round(Math.max(0, effectiveInvoiceAmount - totalPaid) * 100) / 100;

  const resolvedPaymentLabel = balanceDue <= 0.01 && effectiveInvoiceAmount > 0
    ? 'PAID IN FULL ✓'
    : totalPaid > 0
      ? 'PARTIALLY PAID'
      : 'PAYMENT PENDING';

  // Optional GST breakdown (tax-inclusive display: 5% GST = 2.5% CGST + 2.5% SGST)
  const taxableRoomRate = isGstEnabled ? Math.round((effectiveInvoiceAmount / 1.05) * 100) / 100 : effectiveInvoiceAmount;
  const gstAmount = isGstEnabled ? Math.round((effectiveInvoiceAmount - taxableRoomRate) * 100) / 100 : 0;
  const cgstAmount = isGstEnabled ? Math.round((gstAmount / 2) * 100) / 100 : 0;
  const sgstAmount = isGstEnabled ? Math.round((gstAmount / 2) * 100) / 100 : 0;

  const roomsCountDisplay = roomLineItems.length;
  const roomsDisplayList = roomLineItems.map(r => `#${r.roomNumber}`).join(', ');
  const roomsWithTypeDisplay = roomLineItems
    .map(r => `Room #${r.roomNumber} (${String(r.roomType || 'Standard').replace(/\s+ROOM$/i, '')})`)
    .join(', ');
  const totalAdultsDisplay = roomLineItems.reduce((s, r) => s + (Number(r.adults) || 1), 0);
  const totalChildrenDisplay = roomLineItems.reduce((s, r) => s + (Number(r.children) || 0), 0);
  const distinctOccupants = Array.from(new Set(roomLineItems.map(r => r.guest).filter(Boolean)));
  const categorySummaryText = useConsolidated
    ? groupSummary.categoryBreakdown
    : `${roomCategory} × 1`;

  const fmt = (val) => Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const handlePrintVoucher = () => {
    const printWindow = window.open('', '_blank', 'width=850,height=950');
    if (!printWindow) {
      window.print();
      return;
    }
    const basePath = window.location.origin + window.location.pathname.replace(/\/$/, '') + '/';
    const rawLogo = currentHotel?.logoUrl;
    const logoUrl = rawLogo && (rawLogo.startsWith('data:') || rawLogo.startsWith('http://') || rawLogo.startsWith('https://'))
      ? rawLogo
      : new URL(rawLogo || aavasaLogo || 'aavasa-logo.webp', basePath).href;

    const roomRowsHtml = roomLineItems.map((rm, idx) => `
      <tr>
        <td style="text-align:center; font-weight:700;">${idx + 1}</td>
        <td>
          <strong>Room #${escapeHtml(rm.roomNumber)} — ${escapeHtml(String(rm.roomType || '').toUpperCase())}</strong><br/>
          <small style="color:#475569;">Occupant: ${escapeHtml(rm.guest)} • Adults: ${rm.adults}${rm.children ? `, Children: ${rm.children}` : ''} • Plan: ${escapeHtml(rm.ratePlan)}</small><br/>
          <small style="color:#64748b;">${formatDateDDMMMYYYY(rm.checkIn || checkInRaw)} to ${formatDateDDMMMYYYY(rm.checkOut || checkOutRaw)}</small>
        </td>
        <td style="text-align:center;">${rm.nights} ${rm.nights === 1 ? 'Night' : 'Nights'}</td>
        <td style="text-align:right;">${escapeHtml(selectedCurrency)} ${fmt(rm.perNight)}</td>
        <td style="text-align:right; font-weight:700;">${escapeHtml(selectedCurrency)} ${fmt(rm.amount)}</td>
      </tr>
    `).join('');

    const extraRowsHtml = extraChargesList.map((it, idx) => {
      const lineAmt = Number(it.amount) || (Number(it.rate) || 0) * (Number(it.qty) || 1);
      return `
        <tr>
          <td style="text-align:center; font-weight:700;">${roomLineItems.length + idx + 1}</td>
          <td><strong>${escapeHtml(it.description || it.category || 'Additional Charge')}</strong><br/><small style="color:#64748b;">Category: ${escapeHtml(it.category || 'Service')}</small></td>
          <td style="text-align:center;">${Number(it.qty) || 1}</td>
          <td style="text-align:right;">${escapeHtml(selectedCurrency)} ${fmt(it.rate || lineAmt)}</td>
          <td style="text-align:right; font-weight:700;">${escapeHtml(selectedCurrency)} ${fmt(lineAmt)}</td>
        </tr>
      `;
    }).join('');

    const paymentRowsHtml = !useConsolidated && paymentEntries.length > 0
      ? paymentEntries.map((pay) => `
        <tr>
          <td>${escapeHtml(pay.date)}</td>
          <td><strong>${escapeHtml(pay.mode)}</strong></td>
          <td>${escapeHtml(pay.ref)}</td>
          <td>${escapeHtml(pay.note || 'Payment Received')}</td>
          <td style="text-align:right; font-weight:700; color:#047857;">${escapeHtml(selectedCurrency)} ${fmt(pay.amount)}</td>
        </tr>
      `).join('')
      : `
        <tr>
          <td>${escapeHtml(displayDate)}</td>
          <td><strong>${escapeHtml(baseReservation?.paymentMode || baseReservation?.payment_mode || 'Advance / OTA Prepaid')}</strong></td>
          <td>${escapeHtml(displayVoucherNo)}</td>
          <td>${useConsolidated ? `Consolidated Payment (${roomsCountDisplay} Rooms)` : 'Accommodation Payment'}</td>
          <td style="text-align:right; font-weight:700; color:${totalPaid > 0 ? '#047857' : '#d97706'};">${escapeHtml(selectedCurrency)} ${fmt(totalPaid)}</td>
        </tr>
      `;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>${escapeHtml(displayDocType)} - ${escapeHtml(displayVoucherNo)}</title>
        <style>
          @page { size: A4; margin: 12mm; }
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 24px; color: #1e293b; line-height: 1.45; font-size: 12px; }
          .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #034a7f; padding-bottom: 12px; margin-bottom: 16px; }
          .logo { max-height: 60px; object-fit: contain; }
          .hotel-details h1 { margin: 0; font-size: 20px; color: #083d63; text-transform: uppercase; letter-spacing: 0.5px; }
          .hotel-details p { margin: 2px 0; color: #475569; font-size: 11px; }
          .voucher-title { text-align: right; }
          .voucher-title h2 { margin: 0; font-size: 20px; color: #034a7f; text-transform: uppercase; }
          .meta-badge { font-family: monospace; font-weight: bold; background: #e0f2fe; color: #0369a1; padding: 3px 8px; border-radius: 4px; display: inline-block; margin-top: 4px; }
          .rooms-pill { font-weight: 800; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 2px 8px; border-radius: 4px; display: inline-block; margin-top: 4px; font-size: 11px; }
          .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 14px; }
          .box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 14px; }
          .box-title { font-weight: 800; text-transform: uppercase; font-size: 11px; color: #034a7f; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px; }
          .row { display: flex; justify-content: space-between; gap: 10px; margin-bottom: 4px; }
          .row .label { color: #64748b; font-weight: 500; white-space: nowrap; }
          .row .val { color: #0f172a; font-weight: 600; text-align: right; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; margin-bottom: 14px; font-size: 11.5px; }
          th { background: #034a7f; color: #ffffff; text-align: left; padding: 6px 10px; font-weight: 700; font-size: 11px; text-transform: uppercase; }
          td { padding: 6px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
          .totals-table { margin-left: auto; width: 350px; margin-top: 10px; }
          .totals-table td { padding: 4px 8px; }
          .total-row { font-size: 13px; font-weight: 800; color: #083d63; border-top: 2px solid #034a7f; }
          .terms { border-top: 1px solid #cbd5e1; padding-top: 10px; margin-top: 14px; font-size: 10.5px; color: #475569; }
          .terms h4 { margin: 0 0 4px 0; font-size: 11px; color: #0f172a; text-transform: uppercase; }
          .terms ul { margin: 0; padding-left: 18px; line-height: 1.5; }
          .footer-note { text-align: center; font-size: 10.5px; color: #64748b; margin-top: 16px; border-top: 1px solid #e2e8f0; padding-top: 8px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div style="display:flex; align-items:center; gap:12px;">
            <img src="${escapeHtml(logoUrl)}" alt="Aavasa" class="logo" onerror="this.style.display='none'" />
            <div class="hotel-details">
              <h1>${escapeHtml(hotelName)}</h1>
              <p><strong>${escapeHtml(operatingUnit)}</strong></p>
              <p>${escapeHtml(hotelAddress)}</p>
              <p>Phone: ${escapeHtml(hotelPhone)} | Email: ${escapeHtml(hotelEmail)}</p>
            </div>
          </div>
          <div class="voucher-title">
            <h2>${escapeHtml(displayDocType)}</h2>
            <div class="meta-badge">${escapeHtml(displayVoucherNo)}</div>
            <div class="rooms-pill">${roomsCountDisplay} ${roomsCountDisplay === 1 ? 'Room' : 'Rooms'} Booked (${escapeHtml(roomsDisplayList)})</div>
            <p style="margin:4px 0 0; color:#64748b; font-size:11px;">Invoice Date: ${escapeHtml(displayDate)}</p>
            <p style="margin:2px 0 0; color:#034a7f; font-size:10.5px; font-weight:700;">Status: ${escapeHtml(displayBookingStatus)}</p>
          </div>
        </div>

        <div class="grid-2">
          <div class="box">
            <div class="box-title">Guest Information</div>
            <div class="row"><span class="label">Primary Guest:</span><span class="val">${escapeHtml(guestName)}</span></div>
            ${distinctOccupants.length > 1 ? `<div class="row"><span class="label">Room Occupants:</span><span class="val">${escapeHtml(distinctOccupants.join(', '))}</span></div>` : ''}
            <div class="row"><span class="label">Mobile Number:</span><span class="val">${escapeHtml(phone || 'N/A')}</span></div>
            <div class="row"><span class="label">Email Address:</span><span class="val">${escapeHtml(email || 'N/A')}</span></div>
            <div class="row"><span class="label">City / Address:</span><span class="val">${escapeHtml(address)}</span></div>
            <div class="row"><span class="label">Organisation / GSTIN:</span><span class="val">${escapeHtml(organisation)} • ${escapeHtml(gstin)}</span></div>
          </div>

          <div class="box">
            <div class="box-title">Stay &amp; Room Summary (${roomsCountDisplay} ${roomsCountDisplay === 1 ? 'Room' : 'Rooms'})</div>
            <div class="row"><span class="label">Allotted Rooms (${roomsCountDisplay}):</span><span class="val">${escapeHtml(roomsWithTypeDisplay)}</span></div>
            <div class="row"><span class="label">Room Categories:</span><span class="val">${escapeHtml(categorySummaryText)}</span></div>
            <div class="row"><span class="label">Occupancy &amp; Stay:</span><span class="val">${totalAdultsDisplay} Adults${totalChildrenDisplay ? `, ${totalChildrenDisplay} Children` : ''} • ${nights} ${nights === 1 ? 'Night' : 'Nights'}</span></div>
            <div class="row"><span class="label">Scheduled Check-In:</span><span class="val">${formatDateDDMMMYYYY(checkInRaw)} (12:00 PM)</span></div>
            <div class="row"><span class="label">Actual Check-In Time:</span><span class="val" style="color:${actualCheckInRaw ? '#047857' : '#d97706'};">${escapeHtml(actualCheckInDisplay)}</span></div>
            <div class="row"><span class="label">Scheduled Check-Out:</span><span class="val">${formatDateDDMMMYYYY(checkOutRaw)} (11:00 AM)</span></div>
            <div class="row"><span class="label">Actual Check-Out Time:</span><span class="val" style="color:${actualCheckOutRaw ? '#034a7f' : '#64748b'};">${escapeHtml(actualCheckOutDisplay)}</span></div>
          </div>
        </div>

        <div style="font-weight: 800; text-transform: uppercase; font-size: 11px; color: #034a7f; margin-bottom: 4px;">
          Accommodation &amp; Itemized Charges (${roomsCountDisplay} ${roomsCountDisplay === 1 ? 'Room' : 'Rooms'})
        </div>
        <table>
          <thead>
            <tr>
              <th style="text-align:center; width:32px;">#</th>
              <th>Room &amp; Occupant Details</th>
              <th style="text-align:center;">Qty / Nights</th>
              <th style="text-align:right;">Rate</th>
              <th style="text-align:right;">Amount (${escapeHtml(selectedCurrency)})</th>
            </tr>
          </thead>
          <tbody>
            ${roomRowsHtml}
            ${extraRowsHtml}
          </tbody>
        </table>

        <table class="totals-table">
          <tr>
            <td style="color:#64748b;">Room Accommodation (${roomsCountDisplay} ${roomsCountDisplay === 1 ? 'Room' : 'Rooms'}):</td>
            <td style="text-align:right; font-weight:600;">${escapeHtml(selectedCurrency)} ${fmt(isGstEnabled ? Math.round((roomsTariffTotal / 1.05) * 100) / 100 : roomsTariffTotal)}</td>
          </tr>
          ${extraChargesTotal > 0 ? `
          <tr>
            <td style="color:#64748b;">Extra / F&amp;B Charges:</td>
            <td style="text-align:right; font-weight:600;">${escapeHtml(selectedCurrency)} ${fmt(extraChargesTotal)}</td>
          </tr>` : ''}
          ${isGstEnabled ? `
          <tr>
            <td style="color:#64748b;">CGST (2.5%):</td>
            <td style="text-align:right;">${escapeHtml(selectedCurrency)} ${fmt(cgstAmount)}</td>
          </tr>
          <tr>
            <td style="color:#64748b;">SGST (2.5%):</td>
            <td style="text-align:right;">${escapeHtml(selectedCurrency)} ${fmt(sgstAmount)}</td>
          </tr>` : ''}
          <tr class="total-row">
            <td>Complete Booking Total:</td>
            <td style="text-align:right;">${escapeHtml(selectedCurrency)} ${fmt(effectiveInvoiceAmount)}</td>
          </tr>
          <tr>
            <td style="color:#047857; font-weight:700;">Amount Paid:</td>
            <td style="text-align:right; font-weight:700; color:#047857;">${escapeHtml(selectedCurrency)} ${fmt(totalPaid)}</td>
          </tr>
          <tr>
            <td style="color:${balanceDue > 0.01 ? '#dc2626' : '#059669'}; font-weight:700;">Balance Due:</td>
            <td style="text-align:right; font-weight:700; color:${balanceDue > 0.01 ? '#dc2626' : '#059669'};">${escapeHtml(selectedCurrency)} ${fmt(balanceDue)} (${resolvedPaymentLabel})</td>
          </tr>
        </table>

        <div style="font-weight: 800; text-transform: uppercase; font-size: 10.5px; color: #034a7f; margin-bottom: 4px;">Payments &amp; Advances Record</div>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Payment Mode</th>
              <th>Reference</th>
              <th>Notes</th>
              <th style="text-align:right;">Amount Paid</th>
            </tr>
          </thead>
          <tbody>
            ${paymentRowsHtml}
          </tbody>
        </table>

        <div class="terms">
          <h4>Terms &amp; Conditions &amp; Property Policies</h4>
          <ul>
            <li><strong>Check-in Time:</strong> 12:00 PM | <strong>Check-out Time:</strong> 11:00 AM.</li>
            <li>Government-issued photo identification (Aadhaar Card / Passport / Driving License) is mandatory for all adult guests at check-in.</li>
            <li>Tariff is inclusive of applicable GST taxes. Any incidentals or extended stay charges are payable prior to departure.</li>
            <li>Early check-in and late check-out are subject to availability and property management approval.</li>
          </ul>
        </div>

        <div class="footer-note">
          Thank you for choosing <strong>${escapeHtml(hotelName)}</strong>. Managed by <strong>Aavasa — Hospitality Simplified</strong>.
        </div>

        <script>
          window.onload = function() {
            setTimeout(function() {
              window.focus();
              window.print();
            }, 300);
          };
        </script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  const voucherContent = (
    <div
      id="printable-booking-voucher"
      className="bg-white text-slate-800 p-6 sm:p-8 max-w-4xl mx-auto font-sans leading-normal text-xs"
      style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
    >
      {/* Action Toolbar: Print, Scope Toggle & Currency Switcher (Hidden in Print) */}
      <div className="no-print flex flex-wrap items-center justify-between pb-3 mb-3 border-b border-slate-100 text-xs gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handlePrintVoucher}
            className="px-3.5 py-1.5 bg-[#034a7f] hover:bg-[#023861] text-white rounded-xl font-bold text-xs flex items-center space-x-1.5 transition shadow-xs cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print {displayDocType.toLowerCase().includes('tax') ? 'Tax Invoice' : 'Booking Invoice'}</span>
          </button>

          {groupSummary.isMultiRoom && (
            <div className="flex items-center bg-emerald-50 border border-emerald-200 p-0.5 rounded-xl">
              <button
                type="button"
                onClick={() => setInvoiceScope('consolidated')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition cursor-pointer ${
                  invoiceScope === 'consolidated'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Complete Booking ({groupSummary.totalRooms} Rooms)</span>
              </button>
              <button
                type="button"
                onClick={() => setInvoiceScope('single')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  invoiceScope === 'single'
                    ? 'bg-slate-800 text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Room #{roomNum} Only
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsGstEnabled(!isGstEnabled)}
            className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center space-x-1.5 transition shadow-xs cursor-pointer ${
              isGstEnabled
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300'
            }`}
            title="Optional GST (5%: 2.5% CGST + 2.5% SGST)"
          >
            <span>{isGstEnabled ? '✓ GST (5%) Added' : '+ Add GST (5% Optional)'}</span>
          </button>
        </div>

        <div className="flex items-center space-x-2">
          <span className="text-slate-500 font-semibold">Currency:</span>
          <div className="flex items-center space-x-1 bg-slate-100 p-0.5 rounded-lg">
            {['₹', '$'].map((cur) => (
              <button
                key={cur}
                onClick={() => setSelectedCurrency(cur)}
                className={`px-2.5 py-0.5 rounded font-bold text-xs transition ${
                  selectedCurrency === cur ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {cur === '₹' ? '₹ INR' : '$ USD'}
              </button>
            ))}
          </div>

          {onClose && (
            <button
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 1. Header: Logo, Hotel Name & Voucher Title */}
      <div className="flex items-start justify-between pb-3">
        <div className="flex items-start space-x-3.5 max-w-[62%]">
          <div className="shrink-0 pt-0.5">
            <HotelVoucherLogo className="w-14 h-14" logoUrl={currentHotel?.logoUrl} hotelName={hotelName} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-[#083d63] tracking-tight leading-tight uppercase">
              {hotelName}
            </h1>
            <p className="text-[11px] font-semibold text-slate-700 mt-0.5">
              {operatingUnit}
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {hotelAddress}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              Phone: {hotelPhone} | Email: {hotelEmail} {hotelWebsite ? `| ${hotelWebsite}` : ''}
            </p>
          </div>
        </div>

        <div className="text-right shrink-0">
          <h2 className="text-xl sm:text-2xl font-black text-[#034a7f] tracking-wide uppercase">
            {displayDocType}
          </h2>
          <div className="mt-1 space-y-0.5 text-xs text-slate-800">
            <p>
              <span className="text-slate-500">Invoice / Reservation No.:</span>{' '}
              <strong className="font-mono font-black text-slate-900">{displayVoucherNo}</strong>
            </p>
            <p>
              <span className="text-slate-500">Date:</span>{' '}
              <strong className="font-bold text-slate-900">{displayDate}</strong>
            </p>
            <div className="pt-0.5 flex justify-end">
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-black text-[10.5px]">
                {roomsCountDisplay} {roomsCountDisplay === 1 ? 'Room' : 'Rooms'} Booked ({roomsDisplayList})
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Solid Blue Horizontal Divider */}
      <div className="border-b-2 border-[#034a7f] my-2"></div>

      {/* 2. Guest Information & Stay Information Dual Column Card */}
      <div className="border border-slate-300 grid grid-cols-1 sm:grid-cols-2 text-xs divide-y sm:divide-y-0 sm:divide-x divide-slate-300">
        {/* Left Box: Guest Information */}
        <div className="p-3 space-y-1">
          <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
            GUEST INFORMATION
          </h3>
          {isEditingName ? (
            <form onSubmit={handleSaveGuestName} className="no-print flex items-center gap-1.5 pb-1">
              <input
                type="text"
                value={draftGuestName}
                onChange={(e) => setDraftGuestName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setIsEditingName(false);
                    setDraftGuestName(guestName);
                  }
                }}
                placeholder="Enter customer's real name"
                autoFocus
                maxLength={150}
                className="flex-1 min-w-0 px-2.5 py-1 text-xs font-bold text-slate-900 bg-white border border-[#034a7f] rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              />
              <button
                type="submit"
                disabled={isSavingName || !draftGuestName.trim()}
                className="px-2.5 py-1 bg-[#034a7f] hover:bg-[#023861] disabled:opacity-50 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                title="Save customer name"
              >
                <Check className="w-3 h-3" />
                <span>{isSavingName ? '...' : 'Save'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEditingName(false);
                  setDraftGuestName(guestName);
                }}
                className="p-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg cursor-pointer shrink-0"
                title="Cancel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-black text-sm text-slate-900">{guestName}</p>
              <button
                type="button"
                onClick={() => {
                  setDraftGuestName(guestName);
                  setIsEditingName(true);
                }}
                className="no-print inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 hover:bg-sky-100 text-[#034a7f] border border-sky-200 text-[10px] font-bold transition cursor-pointer"
                title="Edit customer name for invoice & database"
              >
                <Edit3 className="w-2.5 h-2.5" />
                <span>Edit Name</span>
              </button>
            </div>
          )}
          {distinctOccupants.length > 1 && (
            <p className="text-slate-700">
              <span className="text-slate-500">All Room Occupants:</span>{' '}
              <strong className="font-semibold text-slate-800">{distinctOccupants.join(', ')}</strong>
            </p>
          )}
          <p className="text-slate-700">
            <span className="text-slate-500">Phone Number:</span>{' '}
            <strong className="font-semibold text-slate-800">{phone || 'N/A'}</strong>
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">Email:</span>{' '}
            <span className="font-semibold text-slate-800 break-all">{email || 'N/A'}</span>
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">Address:</span> {address}
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">Organisation:</span> {organisation}
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">GST:</span>{' '}
            <span className="font-mono font-semibold">{gstin}</span>
          </p>
        </div>

        {/* Right Box: Stay Information */}
        <div className="p-3 space-y-1">
          <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
            STAY &amp; ROOMS INFORMATION
          </h3>
          <p className="text-slate-700">
            <span className="text-slate-500">Booking Status:</span>{' '}
            <strong className="font-black text-slate-900">
              {displayBookingStatus}
            </strong>
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">Room Categories:</span>{' '}
            <strong className="font-semibold text-slate-900">{categorySummaryText}</strong>
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">Total Guests:</span>{' '}
            <strong className="font-semibold text-slate-800">
              {totalAdultsDisplay} Adults{totalChildrenDisplay > 0 ? `, ${totalChildrenDisplay} Children` : ''}
            </strong>
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">Scheduled Arrival:</span>{' '}
            <strong className="font-semibold text-slate-800">
              {formatDateTime(checkInRaw, '12:00 PM')}
            </strong>
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">Actual Check-In Time:</span>{' '}
            <strong className={`font-bold ${actualCheckInRaw ? 'text-emerald-700' : 'text-amber-600'}`}>
              {actualCheckInDisplay}
            </strong>
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">Scheduled Departure:</span>{' '}
            <strong className="font-semibold text-slate-800">
              {formatDateTime(checkOutRaw, '11:00 AM')}
            </strong>
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">Actual Check-Out Time:</span>{' '}
            <strong className={`font-bold ${actualCheckOutRaw ? 'text-[#034a7f]' : 'text-slate-600'}`}>
              {actualCheckOutDisplay}
            </strong>
          </p>
          <p className="text-slate-700">
            <span className="text-slate-500">Booking Source:</span>{' '}
            <strong className="font-semibold text-slate-800">
              {baseReservation?.source || 'Direct'}
            </strong>
          </p>
          <div className="pt-1 flex flex-wrap items-center gap-x-5 gap-y-1">
            <p className="text-sm font-black text-slate-900">
              Allotted Rooms ({roomsCountDisplay}): <span className="font-black text-[#034a7f]">{roomsWithTypeDisplay}</span>
            </p>
            <p className="text-sm font-black text-slate-900">
              Nights: <span className="font-black">{nights}</span>
            </p>
          </div>
        </div>
      </div>

      {/* 3. Itemized Charges Table (All Rooms in Booking + Extra Charges) */}
      <div className="mt-3 overflow-hidden border border-slate-300">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#0c4a6e] text-white uppercase text-[10px] tracking-wider font-bold">
              <th className="py-2 px-2 text-center border-r border-[#083d63] w-8">#</th>
              <th className="py-2 px-3 border-r border-[#083d63]">Room Type, Occupant &amp; Details</th>
              <th className="py-2 px-3 text-center border-r border-[#083d63]">Duration / Qty</th>
              <th className="py-2 px-3 text-right border-r border-[#083d63]">Tariff / Rate</th>
              <th className="py-2 px-3 text-right">Total Amount ({selectedCurrency})</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {roomLineItems.map((rm, idx) => (
              <tr key={rm.id || idx} className="align-top hover:bg-slate-50/50">
                <td className="py-2.5 px-2 text-center font-bold text-slate-700 border-r border-slate-200">
                  {idx + 1}
                </td>
                <td className="py-2.5 px-3 border-r border-slate-200">
                  <p className="font-black text-slate-900 text-xs">
                    Room #{rm.roomNumber} — {String(rm.roomType || 'Standard Room').toUpperCase()}
                  </p>
                  <p className="text-[10px] text-slate-600 mt-0.5 font-semibold">
                    Guest: {rm.guest} • Adults: {rm.adults} | Children: {rm.children}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    Plan: {rm.ratePlan} • {formatDateDDMMMYYYY(rm.checkIn || checkInRaw)} to {formatDateDDMMMYYYY(rm.checkOut || checkOutRaw)}
                  </p>
                </td>
                <td className="py-2.5 px-3 text-center font-semibold text-slate-700 border-r border-slate-200 text-xs">
                  {rm.nights} {rm.nights === 1 ? 'Night' : 'Nights'}
                </td>
                <td className="py-2.5 px-3 text-right font-mono font-medium text-slate-700 border-r border-slate-200 text-xs">
                  {fmt(rm.perNight)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 text-xs">
                  {selectedCurrency} {fmt(rm.amount)}
                </td>
              </tr>
            ))}
            {extraChargesList.map((item, idx) => {
              const qty = Number(item.qty) || 1;
              const lineAmt = Number(item.amount) || (Number(item.rate) || 0) * qty;
              return (
                <tr key={item.id || `ext-${idx}`} className="align-top bg-slate-50/40">
                  <td className="py-2.5 px-2 text-center font-bold text-slate-700 border-r border-slate-200">
                    {roomLineItems.length + idx + 1}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-200">
                    <p className="font-bold text-slate-900 text-xs">
                      {item.description || item.category || 'Additional Charge'}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Category: {item.category || 'Incidental / F&B'}
                    </p>
                  </td>
                  <td className="py-2.5 px-3 text-center font-semibold text-slate-700 border-r border-slate-200 text-xs">
                    {qty}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-medium text-slate-700 border-r border-slate-200 text-xs">
                    {fmt(item.rate || lineAmt)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 text-xs">
                    {selectedCurrency} {fmt(lineAmt)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 4. Complete Detailed Totals & Settlements Summary Box */}
      <div className="flex justify-end mt-3">
        <div className="w-80 border border-slate-300 text-xs divide-y divide-slate-200">
          <div className="flex justify-between items-center px-3 py-1.5 text-slate-700">
            <span>Room Tariff ({roomsCountDisplay} {roomsCountDisplay === 1 ? 'Room' : 'Rooms'})</span>
            <span className="font-mono font-semibold">
              {selectedCurrency} {fmt(isGstEnabled ? Math.round((roomsTariffTotal / 1.05) * 100) / 100 : roomsTariffTotal)}
            </span>
          </div>

          {extraChargesTotal > 0 && (
            <div className="flex justify-between items-center px-3 py-1.5 text-slate-700">
              <span>Extra / F&amp;B Charges</span>
              <span className="font-mono font-semibold">
                {selectedCurrency} {fmt(extraChargesTotal)}
              </span>
            </div>
          )}

          {isGstEnabled && (
            <>
              <div className="flex justify-between items-center px-3 py-1.5 text-slate-700">
                <span>CGST (2.5%)</span>
                <span className="font-mono font-semibold">
                  {selectedCurrency} {fmt(cgstAmount)}
                </span>
              </div>
              <div className="flex justify-between items-center px-3 py-1.5 text-slate-700">
                <span>SGST (2.5%)</span>
                <span className="font-mono font-semibold">
                  {selectedCurrency} {fmt(sgstAmount)}
                </span>
              </div>
            </>
          )}

          <div className="flex justify-between items-center px-3 py-2 bg-slate-50 font-bold text-slate-900">
            <span>{useConsolidated ? `Complete Total (${roomsCountDisplay} Rooms)` : 'Invoice Total'}</span>
            <span className="font-mono font-black text-sm text-slate-900">
              {selectedCurrency} {fmt(effectiveInvoiceAmount)}
            </span>
          </div>

          <div className="flex justify-between items-center px-3 py-1.5 text-slate-700">
            <span>Total Paid / Advance</span>
            <span className="font-mono font-bold text-emerald-700">
              {selectedCurrency} {fmt(totalPaid)}
            </span>
          </div>

          <div className={`flex justify-between items-center px-3 py-1.5 font-semibold ${
            balanceDue <= 0.01 ? 'text-emerald-800 bg-emerald-50/50' : 'text-amber-800 bg-amber-50/50'
          }`}>
            <span>Balance / Status</span>
            <span className="font-bold uppercase tracking-wider text-[10.5px]">
              {balanceDue > 0.01 ? `${selectedCurrency} ${fmt(balanceDue)} • ${resolvedPaymentLabel}` : resolvedPaymentLabel}
            </span>
          </div>
        </div>
      </div>

      {/* 5. Payment & Advances Receipts Record (Ledger) */}
      <div className="mt-4 pt-2 border-t border-slate-200">
        <h4 className="text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1.5">
          PAYMENTS &amp; ADVANCES RECORD
        </h4>
        <div className="border border-slate-200 rounded-xs overflow-hidden">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="bg-slate-100 font-bold text-slate-600 border-b border-slate-200">
                <th className="py-1.5 px-2.5">Date</th>
                <th className="py-1.5 px-2.5">Payment Mode</th>
                <th className="py-1.5 px-2.5">Reference / Auth No.</th>
                <th className="py-1.5 px-2.5">Notes</th>
                <th className="py-1.5 px-2.5 text-right">Amount Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {!useConsolidated && paymentEntries.length > 0 ? (
                paymentEntries.map((pay) => (
                  <tr key={pay.id}>
                    <td className="py-1.5 px-2.5 font-mono">{pay.date}</td>
                    <td className="py-1.5 px-2.5 font-bold">{pay.mode}</td>
                    <td className="py-1.5 px-2.5 font-mono text-slate-500">{pay.ref}</td>
                    <td className="py-1.5 px-2.5">{pay.note || 'Advance Deposit'}</td>
                    <td className="py-1.5 px-2.5 text-right font-mono font-bold text-emerald-700">
                      {selectedCurrency} {fmt(pay.amount)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="py-1.5 px-2.5 font-mono">{displayDate}</td>
                  <td className="py-1.5 px-2.5 font-bold">
                    {baseReservation?.paymentMode || baseReservation?.payment_mode || 'Advance / OTA Prepaid'}
                  </td>
                  <td className="py-1.5 px-2.5 font-mono text-slate-500">{displayVoucherNo}</td>
                  <td className="py-1.5 px-2.5">
                    {useConsolidated
                      ? `Consolidated Booking Receipt (${roomsCountDisplay} Rooms: ${roomsDisplayList})`
                      : 'Accommodation Payment Record'}
                  </td>
                  <td className={`py-1.5 px-2.5 text-right font-mono font-bold ${totalPaid > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {selectedCurrency} {fmt(totalPaid)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 6. Terms & Conditions Section */}
      <div className="mt-4 pt-2">
        <h4 className="text-[11px] font-black uppercase text-slate-800 tracking-wider">
          TERMS &amp; CONDITIONS &amp; PROPERTY POLICIES
        </h4>
        <ul className="text-[11px] text-slate-600 mt-1 list-disc pl-4 space-y-0.5">
          <li>Standard Check-in: 12:00 PM | Standard Check-out: 11:00 AM.</li>
          <li>Government photo identification (Aadhaar / Passport / DL) is mandatory for all adult guests at check-in.</li>
          <li>Tariff is inclusive of applicable taxes. Incidentals or room service are payable upon departure.</li>
        </ul>
      </div>

      {/* Bottom Horizontal Divider */}
      <div className="border-b border-[#034a7f] my-3"></div>

      {/* 7. Footer Note */}
      <div className="text-center text-[11px] text-slate-600 font-medium pb-2">
        Thank you for choosing <strong className="text-slate-800">{hotelName}</strong>. Powered by <strong className="text-slate-800">Aavasa — Hospitality Simplified</strong>.
      </div>
    </div>
  );

  if (onClose) {
    return (
      <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150">
        <div className="bg-white rounded-3xl max-w-4xl w-full shadow-2xl border border-slate-200 overflow-hidden my-6">
          {voucherContent}
        </div>
      </div>
    );
  }

  return voucherContent;
}
