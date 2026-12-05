import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Phone,
  Mail,
  MapPin,
  ShieldCheck,
  Star,
  History,
  Check,
  Edit3,
  Car,
  MessageCircle,
  Building2
} from 'lucide-react';
import { useDashboard } from '../../context/DashboardContext';
import IdDocumentScanner from '../common/IdDocumentScanner';
import { isActiveRevenueReservation, buildDriverWhatsAppUrl, summarizeBookingGroup } from '../../utils/bookingHelpers';

export default function Guest360Modal({ isOpen, onClose, room, reservation }) {
  const {
    currentHotel,
    showNotification,
    reservations = [],
    updateReservationProfile,
    fetchReservationIdPhotos
  } = useDashboard();

  const liveReservation = reservation?.id
    ? reservations.find(r => String(r.id) === String(reservation.id))
    : null;
  const activeRes = liveReservation || reservation;
  const resId = activeRes?.id || room?.booking_id || room?.bookingId;

  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('India');
  const [organisation, setOrganisation] = useState('');
  const [gstin, setGstin] = useState('');
  const [idType, setIdType] = useState('Aadhaar Card');
  const [idNumber, setIdNumber] = useState('');
  const [vipTier, setVipTier] = useState('Regular');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [preferences, setPreferences] = useState('');
  const [idPhotos, setIdPhotos] = useState([]);
  const [isLoadingPhotos, setIsLoadingPhotos] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setIsEditing(false);
      setIdPhotos([]);
      return;
    }
    setGuestName(activeRes?.guest || activeRes?.name || room?.guest || 'Valued Guest');
    setPhone(activeRes?.guestPhone || activeRes?.guest_phone || activeRes?.phone || '');
    setEmail(activeRes?.guestEmail || activeRes?.guest_email || activeRes?.email || '');
    setCity(activeRes?.idCity || activeRes?.guest_id_city || '');
    setCountry(activeRes?.guestCountry || activeRes?.guest_country || 'India');
    setOrganisation(activeRes?.organisation || '');
    setGstin(activeRes?.gstin || '');
    setIdType(activeRes?.idType || activeRes?.guest_id_type || 'Aadhaar Card');
    setIdNumber(activeRes?.idNumber || activeRes?.guest_id_number || '');
    setVipTier(activeRes?.vipTier || activeRes?.vip_tier || 'Regular');
    setDriverName(activeRes?.driverName || activeRes?.driver_name || '');
    setDriverPhone(activeRes?.driverPhone || activeRes?.driver_phone || '');
    setPreferences(activeRes?.specialRequests || activeRes?.special_requests || activeRes?.notes || '');

    let cancelled = false;
    if (resId && fetchReservationIdPhotos && (activeRes?.hasIdPhoto || activeRes?.has_id_photo)) {
      setIsLoadingPhotos(true);
      fetchReservationIdPhotos(resId)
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
  }, [isOpen, resId, activeRes?.guest, activeRes?.hasIdPhoto, activeRes?.has_id_photo, room?.guest]);

  // Live Stay History & Accurate Lifetime Revenue (strictly excluding cancelled bookings!)
  const { guestHistory, lifetimeRevenue } = useMemo(() => {
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(guestName || '').trim().toLowerCase();

    const matched = (reservations || []).filter(r => {
      if (resId && String(r.id) === String(resId)) return true;
      const rPhone = String(r.guestPhone || r.guest_phone || '').replace(/\D/g, '');
      const rEmail = String(r.guestEmail || r.guest_email || '').trim().toLowerCase();
      const rName = String(r.guest || '').trim().toLowerCase();
      if (cleanPhone.length >= 8 && rPhone.endsWith(cleanPhone.slice(-10))) return true;
      if (cleanEmail && cleanEmail !== 'n/a' && rEmail && rEmail === cleanEmail) return true;
      if (cleanName && cleanName !== 'valued guest' && rName === cleanName) return true;
      return false;
    });

    const rev = matched
      .filter(isActiveRevenueReservation)
      .reduce((sum, r) => sum + (Number(r.amount || r.total) || 0), 0);

    return {
      guestHistory: matched.slice(0, 8),
      lifetimeRevenue: rev
    };
  }, [reservations, resId, phone, email, guestName]);

  if (!isOpen || !room) return null;

  const roomNum = String(room.room_number || room.roomNumber || room.number);

  const driverWaUrl = buildDriverWhatsAppUrl({
    driverName,
    driverPhone,
    guestName,
    guestPhone: phone,
    roomNumber: roomNum,
    hotelName: currentHotel?.name || 'Hotel',
    hotelAddress: currentHotel?.address || '',
    hotelPhone: currentHotel?.mobile || '',
    checkIn: activeRes?.checkIn || activeRes?.check_in || '',
    checkOut: activeRes?.checkOut || activeRes?.check_out || ''
  });

  const handleSave = async (e) => {
    e.preventDefault();
    const cleanName = guestName.trim();
    if (!cleanName) {
      showNotification('Customer name cannot be empty.', 'error');
      return;
    }

    if (resId && updateReservationProfile) {
      setIsSaving(true);
      try {
        const result = await updateReservationProfile(resId, {
          guest: cleanName,
          guest_phone: phone,
          guest_email: email,
          guest_id_city: city,
          guest_country: country,
          organisation,
          gstin,
          guest_id_type: idType,
          guest_id_number: idNumber,
          vip_tier: vipTier,
          driver_name: driverName,
          driver_phone: driverPhone,
          notes: preferences,
          special_requests: preferences,
          guest_id_photos: idPhotos
        });
        if (result?.success) {
          setIsEditing(false);
        }
      } finally {
        setIsSaving(false);
      }
    } else {
      setIsEditing(false);
      showNotification('Guest profile and identity details updated successfully.', 'success');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden relative max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-6 py-5 flex items-center justify-between shrink-0 gap-3">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 font-black text-lg shrink-0">
              {guestName.charAt(0) || 'G'}
            </div>
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-2">
                <h3 className="text-lg font-black tracking-wide truncate">{guestName}</h3>
                <span className="text-[10px] font-black uppercase tracking-wider bg-amber-500/20 border border-amber-400/40 text-amber-300 px-2 py-0.5 rounded-full flex items-center space-x-1">
                  <Star className="w-2.5 h-2.5 fill-amber-300" />
                  <span>{vipTier}</span>
                </span>
              </div>
              <p className="text-xs text-indigo-200/80">Room #{roomNum} • Guest 360° Complete Profile</p>
            </div>
          </div>
          <div className="flex items-center space-x-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsEditing(!isEditing)}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white transition-all flex items-center space-x-1 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{isEditing ? 'Cancel Edit' : 'Edit Profile'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {isEditing ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="guest@example.com"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">City / Region</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Bengaluru, Karnataka"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Country</label>
                  <input
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">VIP Tier</label>
                  <select
                    value={vipTier}
                    onChange={(e) => setVipTier(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none bg-white"
                  >
                    <option value="Regular">Regular</option>
                    <option value="Silver">Silver</option>
                    <option value="Gold VIP">Gold VIP</option>
                    <option value="Platinum">Platinum</option>
                    <option value="Corporate">Corporate</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Company / Organisation</label>
                  <input
                    type="text"
                    value={organisation}
                    onChange={(e) => setOrganisation(e.target.value)}
                    placeholder="Company name"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">GSTIN</label>
                  <input
                    type="text"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="29ABCDE1234F1Z5"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">ID Proof Type</label>
                  <select
                    value={idType}
                    onChange={(e) => setIdType(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none bg-white"
                  >
                    <option value="Aadhaar Card">Aadhaar Card</option>
                    <option value="Passport">Passport</option>
                    <option value="Driving License">Driving License</option>
                    <option value="Voter ID">Voter ID</option>
                    <option value="PAN Card">PAN Card</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">ID Proof Number</label>
                  <input
                    type="text"
                    value={idNumber}
                    onChange={(e) => setIdNumber(e.target.value)}
                    placeholder="XXXX-XXXX-4812"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none font-mono"
                  />
                </div>
              </div>

              {/* Customer ID Photo / Live Camera Scanner */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
                {isLoadingPhotos ? (
                  <p className="text-xs text-slate-500">Loading saved ID scans...</p>
                ) : (
                  <IdDocumentScanner
                    photos={idPhotos}
                    onChange={setIdPhotos}
                    maxPhotos={2}
                    guestName={guestName}
                    idType={idType}
                  />
                )}
              </div>

              {/* Driver Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 bg-emerald-50/50 border border-emerald-200 rounded-2xl p-3.5">
                <div>
                  <label className="block text-[11px] font-bold text-emerald-900 uppercase tracking-wider mb-1">Driver Name</label>
                  <input
                    type="text"
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    placeholder="Driver full name"
                    className="w-full px-3.5 py-2 rounded-xl border border-emerald-200 bg-white text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-emerald-500/30 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-emerald-900 uppercase tracking-wider mb-1">Driver Phone (WhatsApp)</label>
                  <input
                    type="text"
                    value={driverPhone}
                    onChange={(e) => setDriverPhone(e.target.value)}
                    placeholder="+91 98765 00000"
                    className="w-full px-3.5 py-2 rounded-xl border border-emerald-200 bg-white text-xs font-mono font-semibold text-slate-800 focus:ring-2 focus:ring-emerald-500/30 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Guest Preferences &amp; Notes</label>
                <textarea
                  rows={2}
                  value={preferences}
                  onChange={(e) => setPreferences(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-800 focus:ring-2 focus:ring-indigo-500/30 outline-none"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-indigo-900 hover:bg-indigo-950 disabled:opacity-50 text-white text-xs font-bold shadow-md shadow-indigo-900/20 flex items-center space-x-1 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving...' : 'Save Complete Profile'}</span>
                </button>
              </div>
            </form>
          ) : (
            <>
              {/* Profile Details Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Contact Phone</span>
                  <p className="text-xs font-bold text-slate-800 mt-1 flex items-center space-x-1">
                    <Phone className="w-3.5 h-3.5 text-indigo-600" />
                    <span>{phone || 'Not provided'}</span>
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Email Address</span>
                  <p className="text-xs font-bold text-slate-800 mt-1 flex items-center space-x-1 truncate">
                    <Mail className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span className="truncate">{email || 'Not provided'}</span>
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">City / Origin</span>
                  <p className="text-xs font-bold text-slate-800 mt-1 flex items-center space-x-1">
                    <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                    <span>{[city, country].filter(Boolean).join(', ') || 'India'}</span>
                  </p>
                </div>
                {(organisation || gstin) && (
                  <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 col-span-2 sm:col-span-3">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Company / GSTIN</span>
                    <p className="text-xs font-bold text-slate-800 mt-1 flex items-center space-x-1.5">
                      <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                      <span>{[organisation, gstin].filter(Boolean).join(' • ')}</span>
                    </p>
                  </div>
                )}
              </div>

              {/* ID Proof & KYC Card with Real Scan Preview */}
              <div className="bg-indigo-50/50 border border-indigo-200/60 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span className="text-xs font-black text-slate-800 uppercase tracking-wider">Government ID Proof &amp; Scans</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsEditing(true)}
                    className="text-[11px] font-bold text-indigo-700 hover:underline cursor-pointer"
                  >
                    {idPhotos.length > 0 ? 'Manage Scans' : '+ Add / Scan ID'}
                  </button>
                </div>

                <div className="flex items-center justify-between bg-white rounded-xl p-3 border border-indigo-100">
                  <div className="flex items-center space-x-3">
                    <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 font-mono text-xs font-black">
                      ID
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-800">{idType}</p>
                      <p className="text-xs text-slate-500 font-mono">{idNumber || 'Not Provided'}</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full border border-emerald-200">
                    {idPhotos.length > 0 ? `${idPhotos.length} SCAN(S)` : idNumber ? 'RECORDED' : 'PENDING'}
                  </span>
                </div>

                {isLoadingPhotos ? (
                  <p className="text-[11px] text-slate-500">Loading ID scan...</p>
                ) : idPhotos.length > 0 ? (
                  <IdDocumentScanner photos={idPhotos} readOnly compact guestName={guestName} idType={idType} />
                ) : null}
              </div>

              {/* Driver & WhatsApp Card */}
              <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-2xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <Car className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-black text-emerald-900 uppercase tracking-wider block">Driver Contact</span>
                    <p className="text-xs font-bold text-slate-800 mt-0.5">
                      {driverName || driverPhone ? `${driverName || 'Assigned Driver'}${driverPhone ? ` • ${driverPhone}` : ''}` : 'No driver assigned'}
                    </p>
                  </div>
                </div>
                {driverWaUrl ? (
                  <a
                    href={driverWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition shrink-0"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp Driver</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsEditing(true)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-[11px] font-bold hover:bg-emerald-50 cursor-pointer shrink-0"
                  >
                    + Add Driver
                  </button>
                )}
              </div>

              {/* Preferences */}
              {preferences && (
                <div className="bg-amber-50/50 border border-amber-200/60 rounded-2xl p-4">
                  <div className="flex items-center space-x-2 mb-2">
                    <Star className="w-4 h-4 text-amber-600 fill-amber-500" />
                    <span className="text-xs font-black text-amber-900 uppercase tracking-wider">Guest Preferences &amp; Remarks</span>
                  </div>
                  <p className="text-xs font-medium text-slate-700 leading-relaxed bg-white/80 p-3 rounded-xl border border-amber-100">
                    {preferences}
                  </p>
                </div>
              )}

              {/* Live Stay History (Excludes Cancelled from Lifetime Revenue) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <History className="w-4 h-4 text-slate-500" />
                    <span className="text-xs font-black text-slate-800 uppercase tracking-wider">
                      Stay History ({guestHistory.length} Booking{guestHistory.length === 1 ? '' : 's'})
                    </span>
                  </div>
                  <span className="text-[11px] font-bold text-slate-600">
                    Lifetime Revenue: ₹{lifetimeRevenue.toLocaleString('en-IN')}
                  </span>
                </div>

                {guestHistory.length === 0 ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-500">
                    No prior reservations recorded for this guest.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {guestHistory.map((stay, idx) => {
                      const isActive = isActiveRevenueReservation(stay);
                      const stayGroup = summarizeBookingGroup(stay, reservations);
                      return (
                        <div key={stay.id || idx} className="bg-slate-50 hover:bg-slate-100/80 transition-colors border border-slate-200/80 rounded-xl p-3 flex items-center justify-between">
                          <div className="flex items-center space-x-3">
                            <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-700 flex items-center justify-center text-xs font-bold">
                              {idx + 1}
                            </div>
                            <div>
                              <p className="text-xs font-bold text-slate-900">
                                {stay.room || `Room #${stay.room_number || '—'}`} • <span className="font-mono text-[11px] text-slate-500">#{stay.id}</span>
                                {stayGroup.isMultiRoom && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9.5px] font-black">
                                    Room {stay.roomIndex || 1}/{stayGroup.totalRooms} ({stayGroup.roomNumbersLabel})
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {String(stay.checkIn || stay.check_in || '').slice(0, 10)} → {String(stay.checkOut || stay.check_out || '').slice(0, 10)}
                              </p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className={`text-xs font-black font-mono ${isActive ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                              ₹{Number(stay.amount || 0).toLocaleString('en-IN')}
                            </p>
                            {stayGroup.isMultiRoom && isActive && (
                              <span className="block text-[9.5px] font-bold text-sky-700">
                                Full ({stayGroup.totalRooms} Rms): ₹{stayGroup.totalAmount.toLocaleString('en-IN')}
                              </span>
                            )}
                            <span className={`text-[10px] font-bold ${isActive ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {String(stay.status || 'CONFIRMED').replace('_', ' ')}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="bg-slate-50 border-t border-slate-200 px-6 py-4 flex items-center justify-between shrink-0">
          <p className="text-[11px] text-slate-500">
            {currentHotel?.name || 'Property PMS'} • Booking #{resId || 'Direct'}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-xs cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
