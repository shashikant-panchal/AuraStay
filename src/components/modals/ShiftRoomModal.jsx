import React, { useState, useEffect, useMemo } from 'react';
import { X, ArrowRight, BedDouble, AlertTriangle, ShieldCheck, Check } from 'lucide-react';
import { useDashboard } from '../../context/DashboardContext';
import { getLocalTodayStr, normalizeRoomNum, resolveRoomTodayState } from '../../utils/roomState';
import { compareRoomsByCategoryAndNumber } from '../../utils/roomSort';
import { extractRoomNumFromReservation, isCancelledReservation, isCheckedOutStatus } from '../../utils/bookingHelpers';

export default function ShiftRoomModal({ isOpen, onClose, sourceRoom = null, reservation = null }) {
  const { rooms = [], reservations = [], shiftRoom, showNotification } = useDashboard();

  const [targetRoomNumber, setTargetRoomNumber] = useState('');
  const [reason, setReason] = useState('Guest Requested Higher Floor');
  const [customReason, setCustomReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeRes = useMemo(() => {
    if (reservation) return reservation;
    if (sourceRoom?.activeReservation) return sourceRoom.activeReservation;
    const bId = sourceRoom?.booking_id || sourceRoom?.bookingId;
    if (bId) return reservations.find(r => String(r.id) === String(bId)) || null;
    return null;
  }, [reservation, sourceRoom, reservations]);

  const srcNum = useMemo(() => {
    if (sourceRoom) {
      const n = String(sourceRoom.room_number || sourceRoom.roomNumber || sourceRoom.number || '').trim();
      if (n) return n;
    }
    if (activeRes) {
      return extractRoomNumFromReservation(activeRes) || 'Unassigned';
    }
    return '';
  }, [sourceRoom, activeRes]);

  const todayStr = getLocalTodayStr();
  const resCheckIn = String(activeRes?.checkIn || activeRes?.check_in || todayStr).slice(0, 10);
  const resCheckOut = String(activeRes?.checkOut || activeRes?.check_out || '').slice(0, 10);
  const resStatus = String(activeRes?.status || sourceRoom?.effectiveStatus || sourceRoom?.status || '').toUpperCase();
  const isPreCheckIn = !['CHECKED_IN', 'CHECKEDIN', 'OCCUPIED'].includes(resStatus);
  const isFutureArrival = Boolean(isPreCheckIn && resCheckIn && resCheckIn > todayStr);

  useEffect(() => {
    if (isOpen) {
      setTargetRoomNumber('');
      setReason(isPreCheckIn ? 'Pre-Check-In Room Allocation Preference' : 'Guest Requested Higher Floor');
      setCustomReason('');
    }
  }, [isOpen, srcNum, activeRes?.id, isPreCheckIn]);

  // Conflict-free target rooms for either today's stay OR future pre-check-in date window
  const availableTargetRooms = useMemo(() => {
    if (!isOpen || (!sourceRoom && !activeRes)) return [];
    const srcNorm = normalizeRoomNum(srcNum);

    return rooms
      .filter(r => {
        const rNum = normalizeRoomNum(r.room_number || r.roomNumber);
        if (!rNum || (srcNorm && srcNorm !== 'unassigned' && rNum === srcNorm)) return false;

        const rStatusUpper = String(r.status || 'VACANT_READY').toUpperCase();
        if (['MAINTENANCE', 'OUT_OF_ORDER', 'BLOCKED'].includes(rStatusUpper)) return false;

        // If booking starts today/earlier (not a future stay), target room must be vacant & clean today
        if (!isFutureArrival) {
          const state = resolveRoomTodayState(r, reservations, todayStr);
          if (!state.isVacant) return false;
        }

        // Check reservation date overlaps on [resCheckIn, resCheckOut)
        if (activeRes && resCheckIn && resCheckOut) {
          const hasOverlap = (reservations || []).some(cand => {
            if (!cand || String(cand.id) === String(activeRes.id)) return false;
            if (isCancelledReservation(cand) || isCheckedOutStatus(cand.status)) return false;
            const candNum = normalizeRoomNum(extractRoomNumFromReservation(cand));
            if (candNum !== rNum) return false;
            const candIn = String(cand.checkIn || cand.check_in || todayStr).slice(0, 10);
            const candOut = String(cand.checkOut || cand.check_out || resCheckOut).slice(0, 10);
            const candSt = String(cand.status || '').toUpperCase();
            if (['CHECKED_IN', 'CHECKEDIN', 'OCCUPIED'].includes(candSt)) {
              const effEnd = candOut > todayStr ? candOut : todayStr;
              return resCheckIn <= effEnd;
            }
            return candIn < resCheckOut && candOut > resCheckIn;
          });
          if (hasOverlap) return false;
        }

        return true;
      })
      .sort(compareRoomsByCategoryAndNumber);
  }, [isOpen, sourceRoom, activeRes, srcNum, rooms, reservations, todayStr, isFutureArrival, resCheckIn, resCheckOut]);

  if (!isOpen || (!sourceRoom && !activeRes)) return null;

  const displayGuest =
    activeRes?.guest ||
    sourceRoom?.guestName ||
    sourceRoom?.activeReservation?.guest ||
    sourceRoom?.guest ||
    'Guest';
  const activeResId =
    activeRes?.id ||
    sourceRoom?.activeReservation?.id ||
    sourceRoom?.booking_id ||
    sourceRoom?.bookingId ||
    null;
  const resolvedSourceType =
    sourceRoom?.type ||
    sourceRoom?.category ||
    activeRes?.roomType ||
    activeRes?.room_type ||
    'Standard';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!targetRoomNumber) {
      showNotification('Please select a target room.', 'error');
      return;
    }

    const finalReason = reason === 'Other' ? (customReason.trim() || 'Room Shift') : reason;

    setIsSubmitting(true);
    try {
      const success = await shiftRoom(srcNum || 'Unassigned', targetRoomNumber, finalReason, activeResId);
      if (success) {
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden relative">

        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 to-indigo-950 text-white px-6 py-5 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <BedDouble className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] tracking-widest uppercase font-bold text-indigo-300">
                Front Office Operations
              </div>
                <h3 className="text-lg font-bold text-white">
                  Shift Room (Room Move)
                </h3>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">

          {/* Source Room Info Card */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500 font-medium">
                {isPreCheckIn
                  ? isFutureArrival
                    ? 'Upcoming Reserved Room (Pre-Check-In)'
                    : 'Reserved Room (Pending Check-In)'
                  : 'Current Occupied Room'}
              </div>
              <div className="text-xl font-bold font-mono text-slate-900 flex items-center gap-2 mt-0.5">
                <span>{srcNum && srcNum !== 'Unassigned' ? `Room #${srcNum}` : 'Unassigned'}</span>
                <span className="text-xs font-sans font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                  {resolvedSourceType}
                </span>
              </div>
              <div className="text-xs text-slate-600 mt-1">
                Guest: <strong className="text-slate-800">{displayGuest}</strong>
                {resCheckIn && resCheckOut && (
                  <span className="ml-2 text-[11px] text-slate-500 font-mono">
                    ({resCheckIn} → {resCheckOut})
                  </span>
                )}
              </div>
            </div>

            <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center">
              <ArrowRight className="w-4 h-4" />
            </div>
          </div>

          {/* Target Room Selection */}
          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1.5">
              Select Target Available Room <span className="text-rose-500">*</span>
            </label>
            {availableTargetRooms.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>No vacant ready rooms currently available to shift.</span>
              </div>
            ) : (
              <select
                value={targetRoomNumber}
                onChange={(e) => setTargetRoomNumber(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 bg-white"
              >
                <option value="">-- Choose destination room --</option>
                {availableTargetRooms.map(r => (
                  <option key={r.id || r.room_number} value={r.room_number || r.roomNumber}>
                    Room #{r.room_number || r.roomNumber} - {r.type || 'Standard'} ({r.floor || 'Floor 1'}) - ₹{r.price || 2000}/night
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Reason Selection */}
          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1.5">
              Reason for Shift <span className="text-rose-500">*</span>
            </label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 bg-white"
            >
              <option value="Pre-Check-In Room Allocation Preference">Pre-Check-In Room Allocation Preference</option>
              <option value="Guest Requested Higher Floor">Guest Requested Higher Floor</option>
              <option value="AC / Electrical Malfunction">AC / Electrical Malfunction</option>
              <option value="Plumbing / Water Pressure Issue">Plumbing / Water Pressure Issue</option>
              <option value="Complimentary Upgrade to Suite">Complimentary Upgrade to Suite</option>
              <option value="Noise / Disturbance Complaint">Noise / Disturbance Complaint</option>
              <option value="Housekeeping Deep Cleaning Needed">Housekeeping Deep Cleaning Needed</option>
              <option value="Other">Other Reason (Specify below)</option>
            </select>

            {reason === 'Other' && (
              <input
                type="text"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Enter specific room shift notes..."
                className="w-full mt-2 px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                required
              />
            )}
          </div>

          {/* Notice Note */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              {isFutureArrival ? (
                <>
                  Shifting this upcoming reservation reassigns the guest&apos;s room &amp; category for <strong>{resCheckIn} → {resCheckOut}</strong> without changing today&apos;s live room status.
                </>
              ) : (
                <>
                  Moving the room will automatically transfer the guest&apos;s reservation &amp; folio to the new room and mark Room #{srcNum} as <strong className="text-emerald-700">VACANT &amp; READY</strong> immediately.
                </>
              )}
            </span>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end space-x-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 font-bold text-xs transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !targetRoomNumber || availableTargetRooms.length === 0}
              className={`px-5 py-2.5 rounded-xl font-bold text-xs flex items-center space-x-1.5 transition ${!targetRoomNumber || availableTargetRooms.length === 0 || isSubmitting
                  ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/30'
                }`}
            >
              <Check className="w-4 h-4" />
              <span>{isSubmitting ? 'Shifting...' : 'Confirm Room Shift'}</span>
            </button>
          </div>

        </form>
      </div>
    </div>
  );
}

