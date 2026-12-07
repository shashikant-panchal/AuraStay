import React, { useState, useEffect } from 'react';
import aavasaLogo from '../../assets/aavasa-logo.webp';
import {
  X,
  Printer,
  Plus,
  CreditCard,
  DollarSign,
  Receipt,
  BedDouble,
  Calendar,
  User,
  ShieldCheck,
  CheckCircle2,
  Trash2,
  Download,
  Share2,
  Sparkles,
  ArrowRight,
  Edit3,
  Check,
  RotateCcw
} from 'lucide-react';
import { useDashboard } from '../../context/DashboardContext';
import BookingVoucher from '../common/BookingVoucher';
import {
  isBookingComSource,
  isCheckedOutStatus,
  isCancelledReservation,
  summarizeBookingGroup
} from '../../utils/bookingHelpers';

export default function FolioBillingModal({ isOpen, onClose, room, reservation, initialTab = 'charges' }) {
  const { 
    showNotification, 
    checkoutRoom, 
    requestCheckout,
    updateReservationPayment,
    updateReservationGuestName,
    revertCheckoutReservation,
    settleReservation,
    updateGroupReservationStatus,
    reservations = [],
    getFolio,
    saveFolio,
    currentHotel 
  } = useDashboard();

  const [activeTab, setActiveTab] = useState(initialTab || 'charges'); // charges | payments | invoice
  const [folioScope, setFolioScope] = useState('consolidated'); // 'consolidated' | 'single'
  const [voucherType, setVoucherType] = useState('BOOKING INVOICE');
  const [discountPercent, setDiscountPercent] = useState(0);
  const [isGstEnabled, setIsGstEnabled] = useState(false);

  // Inline customer name editing state
  const [isEditingGuestName, setIsEditingGuestName] = useState(false);
  const [draftGuestName, setDraftGuestName] = useState('');
  const [isSavingGuestName, setIsSavingGuestName] = useState(false);

  // New charge item state
  const [newCategory, setNewCategory] = useState('F&B');
  const [newDescription, setNewDescription] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [isPostingCharge, setIsPostingCharge] = useState(false);

  // New payment state
  const [payMode, setPayMode] = useState('UPI');
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');

  // Standard charges & payments
  const [folioItems, setFolioItems] = useState([]);
  const [paymentEntries, setPaymentEntries] = useState([]);

  // Sync / initialize folio items & payments whenever modal opens with room/reservation
  useEffect(() => {
    if (isOpen && room) {
      const roomNum = String(room.room_number || room.roomNumber || room.number || '101');
      const resId = reservation?.id || room?.booking_id || room?.activeReservation?.id || roomNum;
      const checkIn = reservation?.check_in || reservation?.checkIn || '2026-11-04';
      
      // Exact accommodation tariff from backend database (Channel Manager / reservations)
      const backendRoomAmount = Number(
        reservation?.amount !== undefined && reservation?.amount !== null && !isNaN(Number(reservation.amount))
          ? reservation.amount
          : (reservation?.total !== undefined && reservation?.total !== null && !isNaN(Number(reservation.total))
              ? reservation.total
              : (reservation?.paid || room.price || room.tariff || 0))
      );

      const paidAmt = Number(
        reservation?.paid !== undefined && reservation?.paid !== null && !isNaN(Number(reservation.paid))
          ? reservation.paid
          : (reservation?.advance_paid !== undefined && reservation?.advance_paid !== null && !isNaN(Number(reservation.advance_paid))
              ? reservation.advance_paid
              : backendRoomAmount)
      );

      const initialPayments = [
        {
          id: 'pay-1',
          date: checkIn,
          mode: reservation?.payment_mode || reservation?.payment_method || 'UPI',
          ref: reservation?.transaction_id || reservation?.id || 'ADV-PAY',
          amount: backendRoomAmount,
          note: 'Accommodation Tariff Payment'
        }
      ];

      const savedFolio = getFolio ? (getFolio(resId) || getFolio(roomNum)) : null;

      if (savedFolio && savedFolio.folioItems && savedFolio.folioItems.length > 0) {
        // Ensure Room Tariff strictly matches backendRoomAmount
        const syncedItems = savedFolio.folioItems.map(item =>
          item.category === 'Room Tariff'
            ? { ...item, rate: backendRoomAmount, amount: backendRoomAmount }
            : item
        );
        setFolioItems(syncedItems);
        setPaymentEntries(savedFolio.paymentEntries?.length ? savedFolio.paymentEntries : initialPayments);
        setDiscountPercent(savedFolio.discountPercent || 0);
        setIsGstEnabled(Boolean(savedFolio.isGstEnabled));
      } else {
        setFolioItems([
          { id: 'chg-1', date: checkIn, category: 'Room Tariff', description: `Room #${roomNum} - Accommodation Tariff`, rate: backendRoomAmount, qty: 1, amount: backendRoomAmount, gst: 12 }
        ]);
        setPaymentEntries(initialPayments);
        setDiscountPercent(0);
        setIsGstEnabled(false);
      }

      const isBookingComOnInit = isBookingComSource(reservation) || isBookingComSource(room);
      const safeInitialTab = isBookingComOnInit && initialTab === 'payments' ? 'charges' : (initialTab || 'charges');
      setActiveTab(safeInitialTab);
      setFolioScope('consolidated');
      setNewDescription('');
      setNewAmount('');
      setIsPostingCharge(false);
      setPayAmount('');
      setPayRef('');
      setIsEditingGuestName(false);
    }
  }, [isOpen, room, reservation]);

  if (!isOpen || !room) return null;

  const roomNum = String(room.room_number || room.roomNumber || room.number);
  const liveReservation = reservation?.id
    ? reservations.find(r => String(r.id) === String(reservation.id))
    : null;
  const effectiveRes = liveReservation || reservation;
  const isBookingCom = isBookingComSource(effectiveRes) || isBookingComSource(room);
  const isCheckedOut = isCheckedOutStatus(effectiveRes?.status);
  const isCancelled = isCancelledReservation(effectiveRes);
  const resIdForActions = effectiveRes?.id || room?.booking_id || room?.bookingId || room?.activeReservation?.id;
  const guestName = liveReservation?.guest || reservation?.guest || reservation?.name || room?.guest || 'In-House Guest';
  const phone = liveReservation?.guestPhone || liveReservation?.guest_phone || reservation?.phone || reservation?.guestPhone || '+91 98450 12345';

  const handleSaveHeaderGuestName = async (e) => {
    e.preventDefault();
    const cleanName = draftGuestName.trim();
    if (!cleanName) return;
    if (cleanName === guestName) {
      setIsEditingGuestName(false);
      return;
    }
    const resId = reservation?.id || room?.booking_id || room?.bookingId || room?.activeReservation?.id;
    if (!resId || !updateReservationGuestName) {
      setIsEditingGuestName(false);
      return;
    }
    setIsSavingGuestName(true);
    try {
      const result = await updateReservationGuestName(resId, cleanName);
      if (result?.success) {
        setIsEditingGuestName(false);
      }
    } finally {
      setIsSavingGuestName(false);
    }
  };
  // Multi-room grouping summary (0 extra API calls)
  const groupSummary = summarizeBookingGroup(effectiveRes, reservations);
  const useConsolidatedFolio = groupSummary.isMultiRoom && folioScope === 'consolidated';

  const checkIn = reservation?.check_in || reservation?.checkIn || '2026-11-04';
  const checkOut = reservation?.check_out || reservation?.checkOut || '2026-11-06';
  const backendRoomAmount = Number(
    effectiveRes?.amount !== undefined && effectiveRes?.amount !== null && !isNaN(Number(effectiveRes.amount))
      ? effectiveRes.amount
      : (effectiveRes?.total !== undefined && effectiveRes?.total !== null && !isNaN(Number(effectiveRes.total))
          ? effectiveRes.total
          : (effectiveRes?.paid || room?.price || room?.tariff || 0))
  );
  const paidAmt = Number(
    effectiveRes?.paid !== undefined && effectiveRes?.paid !== null && !isNaN(Number(effectiveRes.paid))
      ? effectiveRes.paid
      : (effectiveRes?.advance_paid !== undefined && effectiveRes?.advance_paid !== null && !isNaN(Number(effectiveRes.advance_paid))
          ? effectiveRes.advance_paid
          : (String(effectiveRes?.payment || '').toUpperCase() === 'PAID' ? backendRoomAmount : 0))
  );

  // Build itemized charges: in consolidated mode, list EVERY allocated room cleanly + extra charges
  const extraChargeItems = folioItems.filter(it => it && it.category !== 'Room Tariff');
  const roomTariffItems = useConsolidatedFolio && groupSummary.roomsDetail.length > 0
    ? groupSummary.roomsDetail.map((rm) => ({
        id: `room-chg-${rm.id}`,
        date: rm.checkIn || checkIn,
        category: 'Room Tariff',
        description: `Room #${rm.roomNumber} (${rm.roomType}) • ${rm.guest} • ${rm.ratePlan} (${rm.nights}N)`,
        rate: rm.amount,
        qty: 1,
        amount: rm.amount,
        gst: 12
      }))
    : (folioItems.some(it => it.category === 'Room Tariff')
        ? folioItems.filter(it => it.category === 'Room Tariff')
        : [{
            id: 'chg-1',
            date: checkIn,
            category: 'Room Tariff',
            description: `Room #${roomNum} (${effectiveRes?.room_type || effectiveRes?.roomType || room?.type || 'Standard Room'}) - Accommodation Tariff`,
            rate: backendRoomAmount,
            qty: 1,
            amount: backendRoomAmount,
            gst: 12
          }]);
  const displayedFolioItems = [...roomTariffItems, ...extraChargeItems];

  const extraManualPayments = paymentEntries.filter(p => p && p.note !== 'Accommodation Tariff Payment');
  const displayedPaymentEntries = useConsolidatedFolio && groupSummary.roomsDetail.length > 0
    ? [
        ...groupSummary.roomsDetail
          .filter(rm => rm.paid > 0)
          .map(rm => ({
            id: `pay-rm-${rm.id}`,
            date: rm.checkIn || checkIn,
            mode: effectiveRes?.payment_mode || effectiveRes?.paymentMode || 'OTA Prepaid / Advance',
            ref: rm.id,
            amount: rm.paid,
            note: `Room #${rm.roomNumber} (${rm.guest})`
          })),
        ...extraManualPayments
      ]
    : paymentEntries;

  // Calculations (Exact backend amounts + optional GST across displayed scope)
  const subtotalCharges = Math.round(displayedFolioItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;
  const discountAmount = Math.round((subtotalCharges * discountPercent) / 100);
  const netCharges = Math.round((subtotalCharges - discountAmount) * 100) / 100;
  
  // Tax calculation (CGST + SGST 5% unified: 2.5% CGST + 2.5% SGST)
  const cgstAmount = isGstEnabled ? Math.round(netCharges * 0.025) : 0;
  const sgstAmount = isGstEnabled ? Math.round(netCharges * 0.025) : 0;
  const grandTotal = Math.round((netCharges + cgstAmount + sgstAmount) * 100) / 100;

  const totalPaid = Math.round(displayedPaymentEntries.reduce((sum, p) => sum + (Number(p.amount) || 0), 0) * 100) / 100;
  const balanceDue = Math.round(Math.max(0, grandTotal - totalPaid) * 100) / 100;

  const checkedInGroupCount = groupSummary.roomsDetail.filter(rm => ['CHECKED_IN', 'CHECKEDIN', 'OCCUPIED'].includes(rm.status)).length;

  const handleAddCharge = (e) => {
    e.preventDefault();
    if (!newDescription.trim() || !newAmount || Number(newAmount) <= 0) {
      showNotification('Please enter a valid description and amount.', 'error');
      return;
    }

    const newItem = {
      id: `chg-${Date.now().toString().slice(-4)}`,
      date: new Date().toISOString().split('T')[0],
      category: newCategory,
      description: newDescription.trim(),
      rate: Number(newAmount),
      qty: 1,
      amount: Number(newAmount),
      gst: 5
    };

    const updatedItems = [...folioItems, newItem];
    setFolioItems(updatedItems);
    setNewDescription('');
    setNewAmount('');
    setIsPostingCharge(false);

    const resId = reservation?.id || room?.booking_id || room?.activeReservation?.id || roomNum;
    if (saveFolio) {
      saveFolio(resId, {
        reservationId: resId,
        roomNumber: roomNum,
        guestName,
        phone,
        folioItems: updatedItems,
        paymentEntries,
        discountPercent,
        isGstEnabled,
        cgstAmount,
        sgstAmount,
        subtotal: updatedItems.reduce((s, it) => s + (Number(it.amount) || 0), 0)
      });
    }

    showNotification(`Added ${newCategory} charge of ₹${newAmount} to Folio.`);
  };

  const handleRecordPayment = (e) => {
    e.preventDefault();
    if (isBookingCom) {
      showNotification('Manual payment recording is disabled for Booking.com reservations.', 'warning');
      return;
    }
    const amt = Number(payAmount) || balanceDue;
    if (amt <= 0) {
      showNotification('Please enter a payment amount.', 'error');
      return;
    }

    const newPayment = {
      id: `pay-${Date.now().toString().slice(-4)}`,
      date: new Date().toISOString().split('T')[0],
      mode: payMode,
      ref: payRef || `TXN-${Math.floor(100000 + Math.random() * 900000)}`,
      amount: amt,
      note: 'Folio Settlement'
    };

    const updatedPayments = [...paymentEntries, newPayment];
    setPaymentEntries(updatedPayments);
    setPayAmount('');
    setPayRef('');

    const resId = reservation?.id || room?.booking_id || room?.activeReservation?.id || roomNum;
    const updatedPaid = totalPaid + amt;
    const updatedDue = Math.max(0, grandTotal - updatedPaid);

    if (resId && updateReservationPayment) {
      updateReservationPayment(resId, {
        paid: updatedPaid,
        due: updatedDue,
        paymentStatus: updatedDue <= 0 ? 'PAID' : 'PARTIAL'
      });
    }

    if (saveFolio) {
      saveFolio(resId, {
        reservationId: resId,
        roomNumber: roomNum,
        guestName,
        phone,
        folioItems,
        paymentEntries: updatedPayments,
        discountPercent,
        isGstEnabled,
        cgstAmount,
        sgstAmount,
        subtotal: subtotalCharges,
        grandTotal,
        totalPaid: updatedPaid,
        balanceDue: updatedDue
      });
    }

    showNotification(`Payment of ₹${amt.toLocaleString('en-IN')} recorded successfully.`);
  };

  const handleCheckoutAndClose = async () => {
    const resId = reservation?.id || room.booking_id || room.bookingId || room.activeReservation?.id;
    if (requestCheckout) {
      onClose();
      requestCheckout({
        room,
        reservation,
        balanceDue,
        onConfirm: async () => {
          await checkoutRoom(roomNum, resId);
        }
      });
      return;
    }
    await checkoutRoom(roomNum, resId);
    onClose();
  };

  const handlePrint = () => {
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

    const hotelName = currentHotel?.name || 'Hotel PMS';
    const operatingUnit = currentHotel?.ownerName ? `Managed by ${currentHotel.ownerName}` : 'Front Desk & Guest Billing';
    const hotelAddress = currentHotel?.address || (currentHotel?.city ? `${currentHotel.city}, India` : 'India');
    const actualCheckInRaw = reservation?.actualCheckInTime || reservation?.actual_check_in_time || '';
    const actualCheckOutRaw = reservation?.actualCheckOutTime || reservation?.actual_check_out_time || '';
    const fmtPrintTs = (ts) => {
      if (!ts) return '';
      try {
        const normalized = String(ts).includes(' ') && !String(ts).includes('T') ? String(ts).replace(' ', 'T') : String(ts);
        const d = new Date(normalized);
        return Number.isNaN(d.getTime()) ? String(ts) : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
      } catch {
        return String(ts);
      }
    };
    const docTitle = String(voucherType || '').toLowerCase().includes('tax') ? 'Tax Invoice' : 'Booking Invoice';

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>${docTitle} - Room ${roomNum} - ${guestName}</title>
        <style>
          @page { size: A4; margin: 12mm; }
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 24px; color: #1e293b; line-height: 1.45; font-size: 12px; }
          .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #034a7f; padding-bottom: 12px; margin-bottom: 16px; }
          .logo { max-height: 60px; object-fit: contain; }
          .hotel-details h1 { margin: 0; font-size: 20px; color: #083d63; text-transform: uppercase; }
          .hotel-details p { margin: 2px 0; color: #475569; font-size: 11px; }
          .voucher-title { text-align: right; }
          .voucher-title h2 { margin: 0; font-size: 20px; color: #034a7f; text-transform: uppercase; }
          .meta-badge { font-family: monospace; font-weight: bold; background: #e0f2fe; color: #0369a1; padding: 3px 8px; border-radius: 4px; display: inline-block; margin-top: 4px; }
          .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 14px; }
          .box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 14px; }
          .box-title { font-weight: 800; text-transform: uppercase; font-size: 11px; color: #034a7f; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px; }
          .row { display: flex; justify-content: space-between; margin-bottom: 4px; }
          .row .label { color: #64748b; font-weight: 500; }
          .row .val { color: #0f172a; font-weight: 600; text-align: right; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; margin-bottom: 14px; font-size: 11.5px; }
          th { background: #034a7f; color: #ffffff; text-align: left; padding: 6px 10px; font-weight: 700; font-size: 11px; text-transform: uppercase; }
          td { padding: 6px 10px; border-bottom: 1px solid #e2e8f0; }
          .totals-table { margin-left: auto; width: 340px; margin-top: 10px; }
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
            <img src="${logoUrl}" alt="Aavasa" class="logo" onerror="this.style.display='none'" />
            <div class="hotel-details">
              <h1>${hotelName}</h1>
              <p><strong>${operatingUnit}</strong></p>
              <p>${hotelAddress}</p>
              <p>Phone: +91 79785 78046 | frontdesk@aavasa.com</p>
            </div>
          </div>
          <div class="voucher-title">
            <h2>${docTitle}</h2>
            <div class="meta-badge">FOL-2026-${roomNum}</div>
            <p style="margin:4px 0 0; color:#64748b; font-size:11px;">Date: ${new Date().toLocaleDateString('en-GB')}</p>
          </div>
        </div>

        <div class="grid-2">
          <div class="box">
            <div class="box-title">Guest Details</div>
            <div class="row"><span class="label">Guest Name:</span><span class="val">${guestName}</span></div>
            <div class="row"><span class="label">Mobile Number:</span><span class="val">${phone}</span></div>
            <div class="row"><span class="label">Allotted Room(s):</span><span class="val">${useConsolidatedFolio ? `${groupSummary.totalRooms} Rooms (${groupSummary.roomsWithCategoryLabel})` : `Room #${roomNum} (${effectiveRes?.room_type || effectiveRes?.roomType || room?.type || room?.category || 'Standard Room'})`}</span></div>
          </div>

          <div class="box">
            <div class="box-title">Stay Duration & Timings</div>
            <div class="row"><span class="label">Scheduled Check-In:</span><span class="val">${checkIn} (12:00 PM)</span></div>
            <div class="row"><span class="label">Actual Check-In Time:</span><span class="val">${actualCheckInRaw ? fmtPrintTs(actualCheckInRaw) : 'Pending Check-In'}</span></div>
            <div class="row"><span class="label">Scheduled Check-Out:</span><span class="val">${checkOut} (11:00 AM)</span></div>
            <div class="row"><span class="label">Actual Check-Out Time:</span><span class="val">${actualCheckOutRaw ? fmtPrintTs(actualCheckOutRaw) : 'Not Checked Out'}</span></div>
            <div class="row"><span class="label">Rate Plan:</span><span class="val">${reservation?.rate_plan || 'EP - Room Only'}</span></div>
          </div>
        </div>

        <div style="font-weight: 800; text-transform: uppercase; font-size: 11px; color: #034a7f; margin-bottom: 4px;">Itemized Charges (${displayedFolioItems.length})</div>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Category</th>
              <th>Description</th>
              <th style="text-align:right;">Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${displayedFolioItems.map(item => `
              <tr>
                <td>${item.date}</td>
                <td><span style="font-weight:600; color:#475569;">${item.category}</span></td>
                <td>${item.description}</td>
                <td style="text-align:right; font-weight:600;">₹ ${Number(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <table class="totals-table">
          <tr>
            <td style="color:#64748b;">Subtotal Charges:</td>
            <td style="text-align:right; font-weight:600;">₹ ${subtotalCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
          ${discountAmount > 0 ? `
          <tr>
            <td style="color:#d97706;">Discount (${discountPercent}%):</td>
            <td style="text-align:right; font-weight:600; color:#d97706;">-₹ ${discountAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>` : ''}
          ${isGstEnabled ? `
          <tr>
            <td style="color:#64748b;">CGST (2.5%):</td>
            <td style="text-align:right;">₹ ${cgstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
          <tr>
            <td style="color:#64748b;">SGST (2.5%):</td>
            <td style="text-align:right;">₹ ${sgstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>` : `
          <tr>
            <td style="color:#64748b;">GST / Taxes (0%):</td>
            <td style="text-align:right;">₹ 0.00</td>
          </tr>`}
          <tr class="total-row">
            <td>Grand Total:</td>
            <td style="text-align:right;">₹ ${grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
          <tr>
            <td style="color:#059669; font-weight:700;">Payments Recorded:</td>
            <td style="text-align:right; font-weight:700; color:#059669;">₹ ${totalPaid.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
        </table>

        ${displayedPaymentEntries.length > 0 ? `
          <div style="font-weight: 800; text-transform: uppercase; font-size: 11px; color: #034a7f; margin-top: 14px; margin-bottom: 4px;">Payment Transactions</div>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Mode</th>
                <th>Reference</th>
                <th style="text-align:right;">Paid (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${displayedPaymentEntries.map(p => `
                <tr>
                  <td>${p.date}</td>
                  <td><strong>${p.mode}</strong></td>
                  <td><span style="font-family:monospace; color:#64748b;">${p.ref || 'PAID'}</span></td>
                  <td style="text-align:right; font-weight:700; color:#059669;">₹ ${Number(p.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : ''}

        <div class="terms">
          <h4>Property Terms & Policies</h4>
          <ul>
            <li>Check-in: 12:00 PM | Check-out: 11:00 AM.</li>
            <li>Government-issued photo identification is mandatory for all adult guests during registration.</li>
            <li>All incidental expenses must be settled upon checkout.</li>
          </ul>
        </div>

        <div class="footer-note">
          Thank you for staying at <strong>${hotelName}</strong>. Managed by <strong>Aavasa — Hospitality Simplified</strong>.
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-3xl max-w-4xl w-full shadow-2xl border border-slate-200 overflow-hidden relative max-h-[92vh] flex flex-col">
        
        {/* Header */}
        <div className="no-print bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-6 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <h3 className="text-base font-black tracking-wide">Guest Folio & Booking Invoice</h3>
                <span className="text-[10px] font-mono bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-400/30">
                  FOL-2026-{roomNum}
                </span>
                {(() => {
                  const gSum = summarizeBookingGroup(reservation, reservations);
                  if (!gSum.isMultiRoom) return null;
                  return (
                    <span className="text-[10px] font-bold bg-emerald-500/20 text-emerald-200 px-2.5 py-0.5 rounded-full border border-emerald-400/30">
                      {gSum.totalRooms} Rooms Booked ({gSum.roomNumbersLabel}) • Complete Total: ₹{gSum.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  );
                })()}
              </div>
              {isEditingGuestName ? (
                <form onSubmit={handleSaveHeaderGuestName} className="flex items-center space-x-1.5 mt-1">
                  <span className="text-xs text-indigo-200/80">Room #{roomNum} •</span>
                  <input
                    type="text"
                    value={draftGuestName}
                    onChange={(e) => setDraftGuestName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setIsEditingGuestName(false);
                    }}
                    placeholder="Customer real name"
                    autoFocus
                    maxLength={150}
                    className="px-2 py-0.5 rounded-lg bg-white/15 border border-indigo-300/60 text-white placeholder-indigo-200/60 text-xs font-bold focus:outline-none focus:bg-white/20 w-44 sm:w-56"
                  />
                  <button
                    type="submit"
                    disabled={isSavingGuestName || !draftGuestName.trim()}
                    className="px-2 py-0.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-[11px] font-bold flex items-center space-x-1 cursor-pointer"
                    title="Save customer name"
                  >
                    <Check className="w-3 h-3" />
                    <span>{isSavingGuestName ? '...' : 'Save'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingGuestName(false)}
                    className="p-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                    title="Cancel"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                <div className="flex items-center space-x-2 mt-0.5 flex-wrap">
                  <p className="text-xs text-indigo-200/80">
                    {useConsolidatedFolio ? `Rooms #${groupSummary.roomNumbersLabel}` : `Room #${roomNum}`} • <strong className="text-white">{guestName}</strong> • {phone}
                  </p>
                  {(reservation?.id || room?.booking_id || room?.bookingId) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftGuestName(guestName);
                        setIsEditingGuestName(true);
                      }}
                      className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-indigo-100 text-[10px] font-bold inline-flex items-center space-x-1 transition cursor-pointer"
                      title="Edit customer name"
                    >
                      <Edit3 className="w-2.5 h-2.5" />
                      <span>Edit Name</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <button
              onClick={handlePrint}
              className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white transition-all flex items-center space-x-1.5 shadow-xs"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Document</span>
            </button>
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="no-print bg-slate-50 border-b border-slate-200 px-6 py-2 flex items-center justify-between shrink-0">
          <div className="flex space-x-2">
            <button
              onClick={() => setActiveTab('charges')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'charges'
                  ? 'bg-indigo-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
              }`}
            >
              Itemized Charges ({displayedFolioItems.length})
            </button>
            {!isBookingCom && (
              <button
                onClick={() => setActiveTab('payments')}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                  activeTab === 'payments'
                    ? 'bg-indigo-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                }`}
              >
                Payments &amp; Advances ({displayedPaymentEntries.length})
              </button>
            )}
            <button
              onClick={() => setActiveTab('invoice')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'invoice'
                  ? 'bg-indigo-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
              }`}
            >
              Booking Invoice / Tax Invoice
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {groupSummary.isMultiRoom && activeTab !== 'invoice' && (
              <div className="flex items-center bg-emerald-50 border border-emerald-200 p-0.5 rounded-xl">
                <button
                  type="button"
                  onClick={() => setFolioScope('consolidated')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    folioScope === 'consolidated' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  All {groupSummary.totalRooms} Rooms
                </button>
                <button
                  type="button"
                  onClick={() => setFolioScope('single')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    folioScope === 'single' ? 'bg-slate-800 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Room #{roomNum}
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setIsGstEnabled(!isGstEnabled)}
              className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center space-x-1.5 transition shadow-xs cursor-pointer ${
                isGstEnabled
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-300'
              }`}
              title="Toggle optional 5% GST (2.5% CGST + 2.5% SGST)"
            >
              <span>{isGstEnabled ? '✓ GST (5%) Added' : '+ Add GST (5% Optional)'}</span>
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {activeTab === 'charges' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">Folio Charge Breakdown</h4>
                  {groupSummary.isMultiRoom && (
                    <p className="text-[11px] font-semibold text-emerald-800 mt-0.5">
                      {useConsolidatedFolio
                        ? `Showing all ${groupSummary.totalRooms} allotted rooms: ${groupSummary.roomsWithCategoryLabel}`
                        : `Showing Room #${roomNum} only (of ${groupSummary.totalRooms} allotted rooms: ${groupSummary.roomsHashLabel})`}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => setIsPostingCharge(!isPostingCharge)}
                  className="px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-900 border border-amber-300 text-xs font-bold flex items-center space-x-1.5 transition-all"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isPostingCharge ? 'Cancel Add' : 'Post Extra Charge'}</span>
                </button>
              </div>

              {isPostingCharge && (
                <form onSubmit={handleAddCharge} className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 animate-in fade-in">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Category</label>
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium bg-white"
                    >
                      <option value="F&B">F&B / Food Service</option>
                      <option value="Laundry">Laundry / Dry Clean</option>
                      <option value="Mini-Bar">Mini-Bar / Snacks</option>
                      <option value="Extra Bed">Extra Bed / Mattress</option>
                      <option value="Transport">Airport Taxi / Travel</option>
                      <option value="Damage">Damage / Repair</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Description</label>
                    <input
                      type="text"
                      placeholder="e.g. In-Room Breakfast, Laundry 3 pcs"
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Amount (₹)</label>
                    <div className="flex space-x-2">
                      <input
                        type="number"
                        min="1"
                        placeholder="Amount"
                        value={newAmount}
                        onChange={(e) => setNewAmount(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold font-mono bg-white"
                        required
                      />
                      <button
                        type="submit"
                        className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-xs shrink-0"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Charges Table */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Description</th>
                      <th className="px-4 py-3 text-right">Rate</th>
                      <th className="px-4 py-3 text-right">GST %</th>
                      <th className="px-4 py-3 text-right">Total (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {displayedFolioItems.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="px-4 py-3 font-mono text-slate-600">{item.date}</td>
                        <td className="px-4 py-3">
                          <span className="bg-slate-100 text-slate-700 font-bold px-2 py-0.5 rounded-full text-[10px]">
                            {item.category}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800">{item.description}</td>
                        <td className="px-4 py-3 text-right font-mono">₹{Number(item.rate || 0).toLocaleString('en-IN')}</td>
                        <td className="px-4 py-3 text-right font-mono text-slate-500">{item.gst}%</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">₹{Number(item.amount || 0).toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'payments' && (
            <div className="space-y-4">
              <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">Payments Ledger</h4>
              
              {/* Add Payment Form */}
              <form onSubmit={handleRecordPayment} className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Mode</label>
                  <select
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium bg-white"
                  >
                    <option value="UPI">UPI / QR</option>
                    <option value="Cash">Cash</option>
                    <option value="Credit Card">Credit Card</option>
                    <option value="Debit Card">Debit Card</option>
                    <option value="Bank Transfer">Bank Transfer (NEFT)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Ref / Txn No.</label>
                  <input
                    type="text"
                    placeholder="e.g. UPI-998822"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Amount (₹)</label>
                  <div className="flex space-x-2">
                    <input
                      type="number"
                      placeholder={`Max ₹${balanceDue}`}
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold font-mono bg-white"
                      required
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-xs shrink-0"
                    >
                      Record Payment
                    </button>
                  </div>
                </div>
              </form>

              {/* Payments Table */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Mode</th>
                      <th className="px-4 py-3">Transaction Ref</th>
                      <th className="px-4 py-3">Remarks</th>
                      <th className="px-4 py-3 text-right">Amount Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {displayedPaymentEntries.map((pay) => (
                      <tr key={pay.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="px-4 py-3 font-mono text-slate-600">{pay.date}</td>
                        <td className="px-4 py-3">
                          <span className="bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full text-[10px]">
                            {pay.mode}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-700">{pay.ref}</td>
                        <td className="px-4 py-3 text-slate-600">{pay.note}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-800">
                          ₹{Number(pay.amount || 0).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* BOOKING INVOICE / TAX INVOICE TAB */}
          {activeTab === 'invoice' ? (
            <div className="space-y-4">
              {/* Document Type Switcher & Action Toolbar (Hidden in Print) */}
              <div className="no-print bg-slate-50 border border-slate-200/90 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-2xs">
                <div className="flex items-center space-x-2.5">
                  <span className="text-xs font-bold text-slate-600">Document Format:</span>
                  <div className="bg-slate-200/80 p-0.5 rounded-xl flex space-x-1">
                    <button
                      onClick={() => setVoucherType('BOOKING INVOICE')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                        voucherType === 'BOOKING INVOICE'
                          ? 'bg-[#034a7f] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Booking Invoice
                    </button>
                    <button
                      onClick={() => setVoucherType('TAX INVOICE')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                        voucherType === 'TAX INVOICE'
                          ? 'bg-[#034a7f] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Tax Invoice
                    </button>
                  </div>
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    onClick={handlePrint}
                    className="px-4 py-2 rounded-xl bg-[#034a7f] hover:bg-[#023358] text-white text-xs font-bold flex items-center space-x-1.5 shadow-sm transition-all hover:scale-[1.01]"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print {voucherType === 'BOOKING INVOICE' ? 'Booking Invoice' : 'Tax Invoice'}</span>
                  </button>
                </div>
              </div>

              {/* Booking Invoice & Tax Invoice Preview */}
              <div className="border border-slate-300 rounded-2xl overflow-hidden shadow-sm bg-white">
                <BookingVoucher
                  room={room}
                  reservation={{
                    ...reservation,
                    guest: guestName,
                    amount: backendRoomAmount,
                    total: backendRoomAmount
                  }}
                  folioItems={folioItems}
                  paymentEntries={paymentEntries}
                  currentHotel={currentHotel}
                  voucherType={voucherType}
                />
              </div>
            </div>
          ) : (
            /* Rendered for immediate background print capability when on charges/payments tab */
            <div className="hidden print:block">
              <BookingVoucher
                room={room}
                reservation={{
                  ...reservation,
                  guest: guestName,
                  amount: backendRoomAmount,
                  total: backendRoomAmount
                }}
                folioItems={folioItems}
                paymentEntries={paymentEntries}
                currentHotel={currentHotel}
                voucherType={voucherType}
              />
            </div>
          )}

          {/* Financial Summary Card (Only on charges and payments tabs, hidden in print) */}
          {activeTab !== 'invoice' && (
            <div className="no-print bg-slate-50 border border-slate-200/90 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center space-x-3">
                <span className="text-xs font-bold text-slate-700">Manager Discount:</span>
                <div className="flex space-x-1.5">
                  {[0, 5, 10, 15].map(pct => (
                    <button
                      key={pct}
                      onClick={() => setDiscountPercent(pct)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                        discountPercent === pct
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {pct === 0 ? 'None' : `${pct}%`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1 text-right text-xs">
                <div className="flex justify-between sm:justify-end space-x-6 text-slate-600">
                  <span>Subtotal:</span>
                  <span className="font-mono font-semibold">₹{subtotalCharges.toLocaleString('en-IN')}</span>
                </div>
                {discountPercent > 0 && (
                  <div className="flex justify-between sm:justify-end space-x-6 text-amber-700">
                    <span>Discount ({discountPercent}%):</span>
                    <span className="font-mono font-semibold">-₹{discountAmount.toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div className="flex justify-between sm:justify-end space-x-6 text-slate-600">
                  <span>Taxes {isGstEnabled ? '(CGST 2.5% + SGST 2.5% = 5%)' : '(GST 0% - Optional)'}:</span>
                  <span className={`font-mono font-semibold ${isGstEnabled ? 'text-slate-800' : 'text-slate-400'}`}>
                    ₹{(cgstAmount + sgstAmount).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between sm:justify-end space-x-6 border-t border-slate-200 pt-1 text-sm font-black text-slate-900">
                  <span>Total Amount:</span>
                  <span className="font-mono text-indigo-900">₹{grandTotal.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between sm:justify-end space-x-6 text-emerald-700 font-bold">
                  <span>Total Received:</span>
                  <span className="font-mono">₹{totalPaid.toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="no-print bg-slate-50 border-t border-slate-200 px-6 py-4 flex items-center justify-between shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs"
          >
            Close Folio
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            {!isBookingCom && !isCancelled && resIdForActions && settleReservation && (
              <button
                type="button"
                onClick={async () => {
                  const isPaidNow = String(effectiveRes?.payment || '').toUpperCase() === 'PAID';
                  await settleReservation(resIdForActions, { settle: !isPaidNow, paymentMode: payMode || 'UPI' });
                }}
                className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center space-x-1.5 transition cursor-pointer ${
                  String(effectiveRes?.payment || '').toUpperCase() === 'PAID'
                    ? 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{String(effectiveRes?.payment || '').toUpperCase() === 'PAID' ? 'Revert Settle' : 'Settle Full'}</span>
              </button>
            )}

            {isCheckedOut && resIdForActions && revertCheckoutReservation ? (
              <button
                type="button"
                onClick={async () => {
                  const res = await revertCheckoutReservation(resIdForActions);
                  if (res?.success) onClose();
                }}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs shadow-md flex items-center space-x-1.5 transition-all cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Revert Checkout</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleCheckoutAndClose}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-700 hover:from-rose-700 hover:to-rose-800 text-white font-bold text-xs shadow-md shadow-rose-600/20 flex items-center space-x-1.5 transition-all cursor-pointer"
                >
                  <BedDouble className="w-3.5 h-3.5" />
                  <span>Checkout Room #{roomNum}</span>
                </button>
                {checkedInGroupCount > 1 && updateGroupReservationStatus && (
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await updateGroupReservationStatus(resIdForActions, groupSummary.masterBookingId, 'CHECKED_OUT');
                      if (r?.success) onClose();
                    }}
                    className="px-4 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-bold text-xs shadow-md flex items-center space-x-1.5 transition-all cursor-pointer"
                  >
                    <BedDouble className="w-3.5 h-3.5" />
                    <span>Checkout All ({checkedInGroupCount})</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}

