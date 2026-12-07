import React, { useState } from 'react';
import { Trash2, X, AlertTriangle, BedDouble } from 'lucide-react';
import { useDashboard } from '../../context/DashboardContext';
import { summarizeBookingGroup, extractRoomNumFromReservation } from '../../utils/bookingHelpers';

export default function DeleteReservationConfirmModal({
  isOpen,
  onClose,
  reservation,
  onDeleted
}) {
  const { reservations = [], deleteReservation } = useDashboard();
  const [isDeleting, setIsDeleting] = useState(false);

  if (!isOpen || !reservation) return null;

  const groupSummary = summarizeBookingGroup(reservation, reservations, { includeCancelled: true });
  const isMultiRoomGroup = groupSummary.isMultiRoom && groupSummary.siblings.length > 1;
  const roomNum = extractRoomNumFromReservation(reservation) || 'Unassigned';

  const handleConfirmDelete = async (deleteGroup = false) => {
    if (!deleteReservation || isDeleting) return;
    setIsDeleting(true);
    try {
      const res = await deleteReservation(reservation.id, { deleteGroup });
      if (res?.success) {
        if (typeof onDeleted === 'function') onDeleted(res);
        onClose();
      }
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
      onClick={() => !isDeleting && onClose()}
    >
      <div
        className="bg-white rounded-3xl border border-rose-200 w-full max-w-md shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-rose-600 px-6 py-4 flex items-center justify-between text-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight">Delete Reservation</h3>
              <p className="text-[11px] text-rose-100">Permanent removal from database</p>
            </div>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900 text-sm truncate">{reservation.guest || 'Guest'}</span>
              <span className="font-mono text-[11px] font-bold text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200">
                #{reservation.id}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1 font-semibold text-indigo-700">
                <BedDouble className="w-3.5 h-3.5" />
                Room #{roomNum}
              </span>
              <span>• {reservation.checkIn || reservation.check_in} → {reservation.checkOut || reservation.check_out}</span>
              <span>• ₹{Number(reservation.amount || reservation.total || 0).toLocaleString('en-IN')}</span>
            </div>
          </div>

          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">This action permanently deletes the reservation record.</p>
              <p className="mt-0.5 text-amber-800">
                Held rooms will automatically be freed back to <strong>VACANT &amp; READY</strong> if no other stay covers today.
              </p>
            </div>
          </div>

          {isMultiRoomGroup && (
            <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3 text-[11px] text-rose-900">
              This reservation belongs to a <strong>{groupSummary.totalRooms}-room booking group</strong> (Rooms: {groupSummary.roomNumbersLabel}). Choose whether to delete only Room #{roomNum} or all linked rooms.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isDeleting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold transition cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={isDeleting}
              onClick={() => handleConfirmDelete(false)}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 shadow-sm transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {isDeleting
                  ? 'Deleting...'
                  : isMultiRoomGroup
                    ? `Delete Only R${roomNum}`
                    : 'Delete Reservation'}
              </span>
            </button>

            {isMultiRoomGroup && (
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => handleConfirmDelete(true)}
                className="px-4 py-2 rounded-xl bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 shadow-sm transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete All {groupSummary.siblings.length} Rooms</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
