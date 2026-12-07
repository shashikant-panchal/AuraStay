import React, { useState, useEffect } from 'react';
import {
  X,
  User,
  Phone,
  Mail,
  BedDouble,
  Receipt,
  FileText,
  Edit3,
  Check,
  ShieldCheck,
  Car,
  MessageCircle,
  RotateCcw,
  CheckCircle2,
  Building2,
  MapPin,
  Star,
  ArrowRightLeft,
  Trash2
} from 'lucide-react';
import { useDashboard } from '../../context/DashboardContext';
import IdDocumentScanner from '../common/IdDocumentScanner';
import ShiftRoomModal from './ShiftRoomModal';
import DeleteReservationConfirmModal from './DeleteReservationConfirmModal';
import {
  isBookingComSource,
  isCheckedOutStatus,
  isCancelledReservation,
  buildDriverWhatsAppUrl,
  summarizeBookingGroup
} from '../../utils/bookingHelpers';

export default function ReservationDetailsModal({
  isOpen,
  onClose,
  reservation,
  onOpenFolio,
  onOpenInvoice
}) {
  const {
    currentHotel,
    reservations = [],
    rooms = [],
    updateReservationProfile,
    fetchReservationIdPhotos,
    revertCheckoutReservation,
    settleReservation
  } = useDashboard();
  const [isShiftOpen, setIsShiftOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);

  const [idPhotos, setIdPhotos] = useState([]);
  const [isLoadingPhotos, setIsLoadingPhotos] = useState(false);

  const [formState, setFormState] = useState({
    guest: '',
    guest_phone: '',
    guest_email: '',
    guest_id_city: '',
    guest_country: 'India',
    vip_tier: 'Regular',
    organisation: '',
    gstin: '',
    guest_id_type: 'Aadhaar Card',
    guest_id_number: '',
    driver_name: '',
    driver_phone: '',
    notes: '',
    special_requests: ''
  });

  const liveReservation = reservation?.id
    ? reservations.find(r => String(r.id) === String(reservation.id))
    : null;
  const activeReservation = liveReservation ? { ...reservation, ...liveReservation } : reservation;
  const activeResId = activeReservation?.id;

  useEffect(() => {
    if (!isOpen || !activeReservation) {
      setIsEditingProfile(false);
      setIdPhotos([]);
      return;
    }

    setFormState({
      guest: activeReservation.guest || activeReservation.name || '',
      guest_phone: activeReservation.guest_phone || activeReservation.guestPhone || activeReservation.phone || '',
      guest_email: activeReservation.guest_email || activeReservation.guestEmail || activeReservation.email || '',
      guest_id_city: activeReservation.guest_id_city || activeReservation.idCity || '',
      guest_country: activeReservation.guest_country || activeReservation.guestCountry || 'India',
      vip_tier: activeReservation.vip_tier || activeReservation.vipTier || 'Regular',
      organisation: activeReservation.organisation || '',
      gstin: activeReservation.gstin || '',
      guest_id_type: activeReservation.guest_id_type || activeReservation.idType || 'Aadhaar Card',
      guest_id_number: activeReservation.guest_id_number || activeReservation.idNumber || '',
      driver_name: activeReservation.driver_name || activeReservation.driverName || '',
      driver_phone: activeReservation.driver_phone || activeReservation.driverPhone || '',
      notes: activeReservation.notes || '',
      special_requests: activeReservation.special_requests || activeReservation.specialRequests || ''
    });

    // Lazy-load ID scans ONLY when opening details AND booking has saved scans (0 calls otherwise!)
    let cancelled = false;
    if (activeResId && fetchReservationIdPhotos && (activeReservation.hasIdPhoto || activeReservation.has_id_photo)) {
      setIsLoadingPhotos(true);
      fetchReservationIdPhotos(activeResId)
        .then(list => {
          if (!cancelled) setIdPhotos(Array.isArray(list) ? list : []);
        })
        .finally(() => {
          if (!cancelled) setIsLoadingPhotos(false);
        });
    } else {
      setIdPhotos([]);
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, activeResId, activeReservation?.hasIdPhoto, activeReservation?.has_id_photo]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isEditingProfile) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, isEditingProfile]);

  if (!isOpen || !activeReservation) return null;

  const resId = activeReservation.id || 'N/A';
  const guestName = activeReservation.guest || activeReservation.name || 'Valued Guest';
  const phone = activeReservation.guest_phone || activeReservation.guestPhone || activeReservation.phone || 'N/A';
  const email = activeReservation.guest_email || activeReservation.guestEmail || activeReservation.email || 'N/A';
  const city = activeReservation.guest_id_city || activeReservation.idCity || '';
  const country = activeReservation.guest_country || activeReservation.guestCountry || 'India';
  const vipTier = activeReservation.vip_tier || activeReservation.vipTier || 'Regular';
  const organisation = activeReservation.organisation || '';
  const gstin = activeReservation.gstin || '';
  const idType = activeReservation.guest_id_type || activeReservation.idType || 'Aadhaar Card';
  const idNumber = activeReservation.guest_id_number || activeReservation.idNumber || '';
  const driverName = activeReservation.driver_name || activeReservation.driverName || '';
  const driverPhone = activeReservation.driver_phone || activeReservation.driverPhone || '';
  const notes = activeReservation.notes || '';
  const specialRequests = activeReservation.special_requests || activeReservation.specialRequests || '';

  const roomNum =
    activeReservation.room_number ||
    (activeReservation.rooms && activeReservation.rooms[0]) ||
    String(activeReservation.room || '').match(/\b(\d+)\b/)?.[1] ||
    'Unassigned';
  const roomCategory = activeReservation.room_type || activeReservation.roomType || 'Standard Room';
  const checkIn = activeReservation.check_in || activeReservation.checkIn || 'N/A';
  const checkOut = activeReservation.check_out || activeReservation.checkOut || 'N/A';
  const nights = activeReservation.nights || 1;
  const source = activeReservation.source || 'Direct Booking';
  const status = String(activeReservation.status || 'CONFIRMED').toUpperCase();
  const isBookingCom = isBookingComSource(activeReservation);
  const isCheckedOut = isCheckedOutStatus(status);
  const isCancelled = isCancelledReservation(activeReservation);

  const totalAmount = Number(activeReservation.amount !== undefined ? activeReservation.amount : (activeReservation.total || 0));
  const paidAmount = Number(activeReservation.paid !== undefined ? activeReservation.paid : (activeReservation.advance_paid || 0));
  const balanceDue = Math.max(0, totalAmount - paidAmount);
  const paymentStatus = String(
    activeReservation.payment || (totalAmount > 0 && paidAmount >= totalAmount ? 'PAID' : 'PENDING')
  ).toUpperCase();
  const paymentMode = activeReservation.payment_mode || activeReservation.paymentMode || 'UPI';

  const fmt = (val) => Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const groupSummary = summarizeBookingGroup(activeReservation, reservations);

  const formatTimestamp = (ts) => {
    if (!ts) return '';
    try {
      const normalized = String(ts).includes(' ') && !String(ts).includes('T') ? String(ts).replace(' ', 'T') : String(ts);
      const d = new Date(normalized);
      if (Number.isNaN(d.getTime())) return String(ts);
      return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
    } catch {
      return String(ts);
    }
  };

  const actualCheckInDisplay =
    activeReservation.actual_check_in_time || activeReservation.actualCheckInTime
      ? formatTimestamp(activeReservation.actual_check_in_time || activeReservation.actualCheckInTime)
      : status === 'CHECKED_IN' || status === 'OCCUPIED'
        ? 'In-House (Active)'
        : 'Pending Check-In';

  const actualCheckOutDisplay =
    activeReservation.actual_check_out_time || activeReservation.actualCheckOutTime
      ? formatTimestamp(activeReservation.actual_check_out_time || activeReservation.actualCheckOutTime)
      : status === 'CHECKED_OUT'
        ? 'Checked Out'
        : 'Scheduled';

  const driverWaUrl = buildDriverWhatsAppUrl({
    driverName: isEditingProfile ? formState.driver_name : driverName,
    driverPhone: isEditingProfile ? formState.driver_phone : driverPhone,
    guestName,
    guestPhone: phone !== 'N/A' ? phone : '',
    roomNumber: roomNum !== 'Unassigned' ? roomNum : '',
    hotelName: currentHotel?.name || 'Hotel',
    hotelAddress: currentHotel?.address || '',
    hotelPhone: currentHotel?.mobile || '',
    checkIn,
    checkOut
  });

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!formState.guest.trim()) return;
    if (!activeReservation.id || !updateReservationProfile) {
      setIsEditingProfile(false);
      return;
    }
    setIsSavingProfile(true);
    try {
      const result = await updateReservationProfile(activeReservation.id, {
        ...formState,
        guest_id_photos: idPhotos
      });
      if (result?.success) {
        setIsEditingProfile(false);
      }
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleRevertCheckout = async () => {
    if (!revertCheckoutReservation || !activeReservation.id) return;
    setIsActionLoading(true);
    try {
      await revertCheckoutReservation(activeReservation.id);
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleToggleSettle = async () => {
    if (!settleReservation || !activeReservation.id || isBookingCom) return;
    setIsActionLoading(true);
    try {
      await settleReservation(activeReservation.id, {
        settle: paymentStatus !== 'PAID',
        paymentMode: paymentMode || 'UPI'
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  const statusColors = {
    CONFIRMED: 'bg-sky-100 text-sky-800 border-sky-300',
    RESERVED: 'bg-violet-100 text-violet-800 border-violet-300',
    CHECKED_IN: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    OCCUPIED: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    CHECKED_OUT: 'bg-slate-100 text-slate-800 border-slate-300',
    CANCELLED: 'bg-rose-100 text-rose-800 border-rose-300'
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden relative max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-6 py-4 flex items-center justify-between shrink-0 gap-3">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-1.5">
                <h3 className="text-base font-black tracking-wide">Guest &amp; Reservation Profile</h3>
                <span className="text-[11px] font-mono bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-400/30">
                  #{resId}
                </span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusColors[status] || statusColors.CONFIRMED}`}>
                  {status}
                </span>
              </div>
              <p className="text-xs text-indigo-200/80 truncate">Room #{roomNum} • {guestName}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeReservation.id && (
              <button
                type="button"
                onClick={() => setIsEditingProfile(prev => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                  isEditingProfile
                    ? 'bg-amber-500 hover:bg-amber-600 text-white'
                    : 'bg-white/10 hover:bg-white/20 text-white border border-white/20'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{isEditingProfile ? 'Cancel Edit' : 'Edit Profile'}</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          {isEditingProfile ? (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="bg-indigo-50/60 border border-indigo-200 rounded-2xl p-4 space-y-3">
                <h4 className="text-[11px] font-black text-indigo-950 uppercase tracking-wider flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Complete Guest Identity &amp; Contact</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Full Customer Name *</label>
                    <input
                      type="text"
                      required
                      maxLength={150}
                      value={formState.guest}
                      onChange={e => setFormState(p => ({ ...p, guest: e.target.value }))}
                      placeholder="Real customer name for invoice"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Mobile Phone</label>
                    <input
                      type="text"
                      value={formState.guest_phone}
                      onChange={e => setFormState(p => ({ ...p, guest_phone: e.target.value }))}
                      placeholder="+91 98765 43210"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Email Address</label>
                    <input
                      type="email"
                      value={formState.guest_email}
                      onChange={e => setFormState(p => ({ ...p, guest_email: e.target.value }))}
                      placeholder="guest@example.com"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">City / Origin</label>
                    <input
                      type="text"
                      value={formState.guest_id_city}
                      onChange={e => setFormState(p => ({ ...p, guest_id_city: e.target.value }))}
                      placeholder="Bengaluru, Karnataka"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Country</label>
                    <input
                      type="text"
                      value={formState.guest_country}
                      onChange={e => setFormState(p => ({ ...p, guest_country: e.target.value }))}
                      placeholder="India"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">VIP / Loyalty Tier</label>
                    <select
                      value={formState.vip_tier}
                      onChange={e => setFormState(p => ({ ...p, vip_tier: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="Regular">Regular</option>
                      <option value="Silver">Silver</option>
                      <option value="Gold VIP">Gold VIP</option>
                      <option value="Platinum">Platinum</option>
                      <option value="Corporate">Corporate</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Company / Organisation</label>
                    <input
                      type="text"
                      value={formState.organisation}
                      onChange={e => setFormState(p => ({ ...p, organisation: e.target.value }))}
                      placeholder="Company name (for GST invoice)"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">GSTIN</label>
                    <input
                      type="text"
                      value={formState.gstin}
                      onChange={e => setFormState(p => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                      placeholder="29ABCDE1234F1Z5"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:border-indigo-500 uppercase"
                    />
                  </div>
                </div>
              </div>

              {/* KYC & ID Scan Section */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <h4 className="text-[11px] font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Government ID Proof &amp; Scan</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">ID Proof Type</label>
                    <select
                      value={formState.guest_id_type}
                      onChange={e => setFormState(p => ({ ...p, guest_id_type: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="Aadhaar Card">Aadhaar Card</option>
                      <option value="Passport">Passport</option>
                      <option value="Driving License">Driving License</option>
                      <option value="Voter ID">Voter ID</option>
                      <option value="PAN Card">PAN Card</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">ID Proof Number</label>
                    <input
                      type="text"
                      value={formState.guest_id_number}
                      onChange={e => setFormState(p => ({ ...p, guest_id_number: e.target.value }))}
                      placeholder="XXXX-XXXX-1234"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {isLoadingPhotos ? (
                  <div className="text-[11px] text-slate-500 py-2">Loading saved ID photos...</div>
                ) : (
                  <IdDocumentScanner
                    photos={idPhotos}
                    onChange={setIdPhotos}
                    maxPhotos={2}
                    guestName={formState.guest || guestName}
                    idType={formState.guest_id_type || idType}
                  />
                )}
              </div>

              {/* Driver Details & WhatsApp Section */}
              <div className="bg-emerald-50/50 border border-emerald-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[11px] font-black text-emerald-950 uppercase tracking-wider flex items-center gap-1.5">
                    <Car className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Driver Details &amp; WhatsApp</span>
                  </h4>
                  {driverWaUrl && (
                    <a
                      href={driverWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp Driver</span>
                    </a>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Driver Name</label>
                    <input
                      type="text"
                      value={formState.driver_name}
                      onChange={e => setFormState(p => ({ ...p, driver_name: e.target.value }))}
                      placeholder="e.g. Ramesh Kumar"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Driver Phone (WhatsApp)</label>
                    <input
                      type="text"
                      value={formState.driver_phone}
                      onChange={e => setFormState(p => ({ ...p, driver_phone: e.target.value }))}
                      placeholder="+91 98765 00000"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              </div>

              {/* Notes & Special Requests */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Front Desk Notes</label>
                  <textarea
                    rows={2}
                    value={formState.notes}
                    onChange={e => setFormState(p => ({ ...p, notes: e.target.value }))}
                    placeholder="Internal remarks..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Special Requests</label>
                  <textarea
                    rows={2}
                    value={formState.special_requests}
                    onChange={e => setFormState(p => ({ ...p, special_requests: e.target.value }))}
                    placeholder="Extra bed, early check-in, meal preferences..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsEditingProfile(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile || !formState.guest.trim()}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isSavingProfile ? 'Saving Profile...' : 'Save Complete Profile'}</span>
                </button>
              </div>
            </form>
          ) : (
            <>
              {/* Guest & Property Allocation Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-0.5">Primary Guest</span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-indigo-600" />
                      {guestName}
                    </p>
                    {vipTier && vipTier !== 'Regular' && (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold">
                        <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                        {vipTier}
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-0.5">Allotted Room(s) &amp; Category</span>
                  <p className="text-sm font-black text-slate-900 flex items-center gap-1.5 flex-wrap">
                    <BedDouble className="w-3.5 h-3.5 text-indigo-600" />
                    <span>
                      {groupSummary.isMultiRoom
                        ? `${groupSummary.totalRooms} Rooms: ${groupSummary.roomsWithCategoryLabel}`
                        : `Room #${roomNum} (${roomCategory})`}
                    </span>
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-0.5">Contact Phone</span>
                  <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    {phone}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-0.5">Contact Email</span>
                  <p className="font-semibold text-slate-800 flex items-center gap-1.5 truncate">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{email}</span>
                  </p>
                </div>
                {(city || country) && (
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-0.5">Location</span>
                    <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {[city, country].filter(Boolean).join(', ')}
                    </p>
                  </div>
                )}
                {(organisation || gstin) && (
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-0.5">Company / GSTIN</span>
                    <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      {[organisation, gstin].filter(Boolean).join(' • ')}
                    </p>
                  </div>
                )}
              </div>

              {/* KYC & Customer ID Photos */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[10px] font-black text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Customer KYC &amp; ID Proof</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => setIsEditingProfile(true)}
                    className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 underline cursor-pointer"
                  >
                    {idPhotos.length > 0 ? 'Update / Add Scan' : '+ Add / Scan ID Photo'}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-bold text-slate-800">
                    {idType || 'Govt ID'}
                  </span>
                  <span className="font-mono font-bold text-slate-700">
                    {idNumber || 'ID number not recorded'}
                  </span>
                </div>
                {isLoadingPhotos ? (
                  <div className="text-[11px] text-slate-500">Loading ID scan preview...</div>
                ) : idPhotos.length > 0 ? (
                  <IdDocumentScanner
                    photos={idPhotos}
                    readOnly
                    compact
                    guestName={guestName}
                    idType={idType}
                  />
                ) : (
                  <p className="text-[11px] text-slate-500">No ID photo uploaded yet. Click &ldquo;Edit Profile&rdquo; to upload or scan via camera.</p>
                )}
              </div>

              {/* Driver Details & WhatsApp */}
              <div className="bg-emerald-50/50 p-4 rounded-2xl border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <Car className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-black text-emerald-900 uppercase tracking-wider block">
                      Driver &amp; Transfer Contact
                    </span>
                    {driverName || driverPhone ? (
                      <p className="text-xs font-bold text-slate-900 mt-0.5">
                        {driverName || 'Assigned Driver'}{' '}
                        {driverPhone && <span className="font-mono text-emerald-800">• {driverPhone}</span>}
                      </p>
                    ) : (
                      <p className="text-[11px] text-slate-500 mt-0.5">No driver added yet</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {driverWaUrl ? (
                    <a
                      href={driverWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp Driver</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(true)}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-bold transition cursor-pointer"
                    >
                      + Add Driver
                    </button>
                  )}
                </div>
              </div>

              {/* Multi-Room Breakdown Panel (shown whenever booking has >1 room) */}
              {groupSummary.isMultiRoom && (
                <div className="bg-emerald-50/50 border border-emerald-200 rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="text-[10px] font-black text-emerald-950 uppercase tracking-wider">
                      Complete Multi-Room Booking ({groupSummary.totalRooms} Rooms • #{groupSummary.masterBookingId})
                    </h4>
                    <span className="text-[11px] font-black text-emerald-800">
                      Combined Total: ₹{fmt(groupSummary.totalAmount)} ({groupSummary.totalAdults} Adults)
                    </span>
                  </div>
                  <div className="overflow-x-auto bg-white rounded-xl border border-emerald-200/80">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-emerald-50 text-emerald-900 font-bold uppercase text-[9.5px] border-b border-emerald-100">
                        <tr>
                          <th className="py-1.5 px-2.5">Room #</th>
                          <th className="py-1.5 px-2.5">Category</th>
                          <th className="py-1.5 px-2.5">Guest / Plan</th>
                          <th className="py-1.5 px-2.5">Status</th>
                          <th className="py-1.5 px-2.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {groupSummary.roomsDetail.map((rm) => (
                          <tr key={rm.id} className={String(rm.id) === String(resId) ? 'bg-sky-50/60 font-semibold' : ''}>
                            <td className="py-1.5 px-2.5 font-mono font-bold text-slate-900">R{rm.roomNumber}</td>
                            <td className="py-1.5 px-2.5 text-slate-700">{rm.roomType}</td>
                            <td className="py-1.5 px-2.5 text-slate-800">
                              <span>{rm.guest}</span>
                              <span className="text-[10px] text-slate-400 block">{rm.ratePlan} • {rm.adults}A{rm.children ? ` ${rm.children}C` : ''}</span>
                            </td>
                            <td className="py-1.5 px-2.5 font-bold text-slate-700">{rm.status.replace('_', ' ')}</td>
                            <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-900">₹{fmt(rm.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Stay Timings & Audit Dates */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2.5">
                <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Stay &amp; Check-In / Check-Out Schedule</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200/80">
                    <span className="text-[10px] text-slate-400 block">Check-In Date</span>
                    <span className="font-bold text-slate-900">{checkIn}</span>
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200/80">
                    <span className="text-[10px] text-slate-400 block">Check-Out Date</span>
                    <span className="font-bold text-slate-900">{checkOut}</span>
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200/80">
                    <span className="text-[10px] text-slate-400 block">Stay Duration</span>
                    <span className="font-bold text-slate-900">{nights} Night(s)</span>
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-slate-200/80">
                    <span className="text-[10px] text-slate-400 block">Booking Source</span>
                    <span className="font-bold text-slate-900 truncate block">{source}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                  <div className="flex items-center justify-between px-3 py-1.5 bg-white rounded-lg border border-slate-200/60">
                    <span className="text-slate-500">Actual Check-In:</span>
                    <span className="font-semibold text-slate-800">{actualCheckInDisplay}</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-1.5 bg-white rounded-lg border border-slate-200/60">
                    <span className="text-slate-500">Actual Check-Out:</span>
                    <span className="font-semibold text-slate-800">{actualCheckOutDisplay}</span>
                  </div>
                </div>
              </div>

              {/* Financial Breakdown (Exact Backend Data) */}
              <div className="bg-gradient-to-br from-indigo-50/50 via-sky-50/30 to-slate-50 p-4 rounded-2xl border border-indigo-100 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-[10px] font-black text-indigo-950 uppercase tracking-wider">
                    Financials (From Database)
                  </h4>
                  {isBookingCom ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                      Booking.com — OTA Managed (Manual Payment Disabled)
                    </span>
                  ) : (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      paymentStatus === 'PAID' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}>
                      Payment: {paymentStatus} ({paymentMode})
                    </span>
                  )}
                </div>

                <div className={`grid ${isBookingCom ? (groupSummary.isMultiRoom ? 'grid-cols-2' : 'grid-cols-1') : 'grid-cols-3'} gap-3 text-center`}>
                  <div className="bg-white p-3 rounded-xl border border-indigo-100 shadow-2xs">
                    <span className="text-[10px] text-slate-500 block">
                      {groupSummary.isMultiRoom ? `Room #${roomNum} Tariff` : 'Booking Total'}
                    </span>
                    <span className="text-base font-black text-slate-900 font-mono">₹{fmt(totalAmount)}</span>
                  </div>
                  {groupSummary.isMultiRoom && isBookingCom && (
                    <div className="bg-white p-3 rounded-xl border border-emerald-200 shadow-2xs">
                      <span className="text-[10px] text-emerald-700 font-bold block">
                        Complete Booking ({groupSummary.totalRooms} Rooms)
                      </span>
                      <span className="text-base font-black text-emerald-900 font-mono">₹{fmt(groupSummary.totalAmount)}</span>
                    </div>
                  )}
                  {!isBookingCom && (
                    <>
                      <div className="bg-white p-3 rounded-xl border border-emerald-100 shadow-2xs">
                        <span className="text-[10px] text-slate-500 block">
                          Paid / Advance {groupSummary.isMultiRoom ? `(All ${groupSummary.totalRooms}: ₹${fmt(groupSummary.totalPaid)})` : ''}
                        </span>
                        <span className="text-base font-black text-emerald-700 font-mono">₹{fmt(paidAmount)}</span>
                      </div>
                      <div className="bg-white p-3 rounded-xl border border-amber-100 shadow-2xs">
                        <span className="text-[10px] text-slate-500 block">
                          Balance Due {groupSummary.isMultiRoom ? `(All ${groupSummary.totalRooms}: ₹${fmt(groupSummary.totalDue)})` : ''}
                        </span>
                        <span className="text-base font-black text-amber-700 font-mono">₹{fmt(balanceDue)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Notes / Special Requests (if present) */}
              {(notes || specialRequests) && (
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5">
                  {notes && (
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Notes</span>
                      <p className="text-slate-700 italic">{notes}</p>
                    </div>
                  )}
                  {specialRequests && (
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Special Requests</span>
                      <p className="text-slate-700">{specialRequests}</p>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="bg-slate-50 border-t border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {!isCancelled && !isCheckedOut && (
              <button
                type="button"
                disabled={isActionLoading}
                onClick={() => setIsShiftOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center space-x-1.5 transition shadow-xs cursor-pointer"
                title="Shift / Reassign Room before or during stay"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Shift Room</span>
              </button>
            )}

            {isCheckedOut && revertCheckoutReservation && (
              <button
                type="button"
                disabled={isActionLoading}
                onClick={handleRevertCheckout}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-xs flex items-center space-x-1.5 transition shadow-xs cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Revert Checkout</span>
              </button>
            )}

            {!isBookingCom && !isCancelled && settleReservation && (
              <button
                type="button"
                disabled={isActionLoading}
                onClick={handleToggleSettle}
                className={`px-3.5 py-2 rounded-xl font-bold text-xs flex items-center space-x-1.5 transition shadow-xs cursor-pointer disabled:opacity-50 ${
                  paymentStatus === 'PAID'
                    ? 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{paymentStatus === 'PAID' ? 'Revert Settle' : 'Settle Full'}</span>
              </button>
            )}

            {onOpenFolio && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFolio({ ...activeReservation, guest: guestName });
                }}
                className="px-3.5 py-2 rounded-xl bg-[#0e4860] hover:bg-[#135d7c] text-white font-bold text-xs flex items-center space-x-1.5 transition shadow-xs cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Open Folio &amp; Ledger</span>
              </button>
            )}
            {onOpenInvoice && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenInvoice({ ...activeReservation, guest: guestName });
                }}
                className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold text-xs flex items-center space-x-1.5 transition shadow-xs cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-indigo-600" />
                <span>{groupSummary.isMultiRoom ? `Complete Invoice (${groupSummary.totalRooms} Rooms)` : 'Booking Invoice'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={isActionLoading}
              onClick={() => setIsDeleteOpen(true)}
              className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs flex items-center space-x-1.5 transition cursor-pointer"
              title="Permanently Delete Reservation"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl text-slate-700 font-bold text-xs transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      <ShiftRoomModal
        isOpen={isShiftOpen}
        onClose={() => setIsShiftOpen(false)}
        reservation={activeReservation}
        sourceRoom={rooms.find(r => String(r.roomNumber || r.room_number) === String(activeReservation.room_number || activeReservation.roomNumber || '')) || null}
      />

      <DeleteReservationConfirmModal
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        reservation={activeReservation}
        onDeleted={() => onClose()}
      />
    </div>
  );
}
