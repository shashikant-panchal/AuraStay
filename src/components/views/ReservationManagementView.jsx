import React, { useState, useMemo } from 'react';
import { useDashboard } from '../../context/DashboardContext';
import {
  Building2,
  Search,
  Plus,
  RotateCcw,
  Filter,
  CreditCard,
  Calendar,
  Bed,
  Moon,
  LogOut,
  Info,
  Play,
  Trophy,
  User,
  ChevronDown,
  FileText,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  CalendarDays,
  LayoutDashboard,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Receipt,
  CalendarPlus,
  UserCheck,
  Printer,
  Edit3,
  Check,
  X,
  MessageCircle,
  ArrowRightLeft,
  Trash2
} from 'lucide-react';
import BookingPaymentsModal from '../modals/BookingPaymentsModal';
import FolioBillingModal from '../modals/FolioBillingModal';
import CheckInModal from '../modals/CheckInModal';
import CollectPaymentModal from '../modals/CollectPaymentModal';
import ShiftRoomModal from '../modals/ShiftRoomModal';
import DeleteReservationConfirmModal from '../modals/DeleteReservationConfirmModal';
import BookingVoucher from '../common/BookingVoucher';
import BookARoomView from './BookARoomView';
import {
  isBookingComSource,
  isCheckedOutStatus,
  isCancelledReservation,
  buildDriverWhatsAppUrl,
  summarizeBookingGroup,
  extractRoomNumFromReservation
} from '../../utils/bookingHelpers';
import { getLocalTodayStr } from '../../utils/roomState';

export default function ReservationManagementView({ isSubTab = false }) {
  const {
    setIsTourOpen,
    showNotification,
    navigateTo,
    reservations: contextReservations = [],
    setReservations,
    addReservation,
    updateReservationGuestName,
    updateReservationPayment,
    openReservationDetails,
    revertCheckoutReservation,
    settleReservation,
    checkOutReservation,
    updateGroupReservationStatus,
    requestCheckout,
    currentHotel,
    rooms = [],
    hasMoreReservations = false,
    loadMoreReservations,
    isLoadingMoreReservations = false
  } = useDashboard();

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Mode: 'list' or 'book-a-room'
  const [viewMode, setViewMode] = useState('list');
  const [isFolioModalOpen, setIsFolioModalOpen] = useState(false);
  const [folioActiveRsvn, setFolioActiveRsvn] = useState(null);

  const fmtTimeOnly = (ts) => {
    if (!ts) return '';
    try {
      const normalized = String(ts).includes(' ') && !String(ts).includes('T') ? String(ts).replace(' ', 'T') : String(ts);
      const d = new Date(normalized);
      if (Number.isNaN(d.getTime())) return String(ts);
      return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    } catch {
      return String(ts);
    }
  };

  const fmtDateTimeShort = (ts) => {
    if (!ts) return '';
    try {
      const normalized = String(ts).includes(' ') && !String(ts).includes('T') ? String(ts).replace(' ', 'T') : String(ts);
      const d = new Date(normalized);
      if (Number.isNaN(d.getTime())) return String(ts);
      return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
    } catch {
      return String(ts);
    }
  };

  const reservations = (contextReservations || []).map(r => {
    const totalAmount = Number(r.amount) || 2000;
    const isPaid = r.payment === 'PAID';
    const paidVal = r.paid !== undefined ? Number(r.paid) : (isPaid ? totalAmount : 0);
    const dueVal = r.due !== undefined ? Number(r.due) : Math.max(0, totalAmount - paidVal);
    const cIn = r.checkIn || r.check_in || 'Today';
    const cOut = r.checkOut || r.check_out || 'Tomorrow';
    const roomNum = r.room_number || (String(r.room || '').match(/\b(\d+)\b/)?.[1] || '101');
    const createdIso = r.createdAt || r.created_at || '';

    return {
      ...r,
      id: r.id,
      hash: r.hash || `AST-B-${r.id || Date.now()}`,
      guest: r.guest,
      guestType: r.source || 'Direct',
      source: r.source || 'Direct',
      phone: r.guestPhone || r.guest_phone || r.phone || '—',
      guestPhone: r.guestPhone || r.guest_phone || r.phone || '',
      email: r.guestEmail || r.guest_email || r.email || '',
      checkIn: cIn,
      check_in: cIn,
      checkOut: cOut,
      check_out: cOut,
      actualCheckInTime: r.actualCheckInTime || r.actual_check_in_time || '',
      actual_check_in_time: r.actualCheckInTime || r.actual_check_in_time || '',
      actualCheckOutTime: r.actualCheckOutTime || r.actual_check_out_time || '',
      actual_check_out_time: r.actualCheckOutTime || r.actual_check_out_time || '',
      createdAt: createdIso ? String(createdIso).slice(0, 10) : cIn,
      createdTime: createdIso ? fmtTimeOnly(createdIso) : 'Direct Booking',
      stayPeriod: `${cIn} — ${cOut}`,
      checkInOut: `${cIn} → ${cOut}`,
      roomType: r.room_type || r.room || 'Standard Room',
      ratePlan: r.ratePlan || r.rate_plan || 'EP PLAN',
      room_number: roomNum,
      rooms: [r.room || roomNum],
      status: String(r.status || 'CONFIRMED').toUpperCase(),
      payment: isPaid ? 'PAID' : (paidVal > 0 ? 'PARTIAL' : 'PENDING'),
      amount: totalAmount,
      total: totalAmount,
      paid: paidVal,
      due: dueVal,
      note: r.notes || r.note || null,
      highlight: false,
      invoiceNumber: r.id ? `INV-${r.id}` : null
    };
  });
  const todayStr = getLocalTodayStr();
  const groupSiblingsMap = useMemo(() => {
    const map = new Map();
    reservations.forEach(r => {
      const key = String(r.cmBookingId || r.cm_booking_id || r.id || '').trim();
      if (!key) return;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    });
    return map;
  }, [reservations]);

  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchType, setSearchType] = useState('ALL');
  const [filterCategory, setFilterCategory] = useState('Recent');

  // Selected reservation for Booking Payments Modal
  const [selectedPaymentReservation, setSelectedPaymentReservation] = useState(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);

  // Inspection modal
  const [inspectedReservation, setInspectedReservation] = useState(null);

  // Invoice modal
  const [invoiceModalData, setInvoiceModalData] = useState(null);

  // Check In, Shift, Delete & Front Desk Payment Modals
  const [checkInModalRes, setCheckInModalRes] = useState(null);
  const [collectPaymentModalRes, setCollectPaymentModalRes] = useState(null);
  const [shiftModalRes, setShiftModalRes] = useState(null);
  const [deleteModalRes, setDeleteModalRes] = useState(null);

  // Inline Customer Name Edit State (table & inspector modal)
  const [editingGuestResId, setEditingGuestResId] = useState(null);
  const [editingGuestDraft, setEditingGuestDraft] = useState('');
  const [isSavingGuestName, setIsSavingGuestName] = useState(false);

  const handleSaveInlineGuestName = async (resId, e) => {
    if (e) e.preventDefault();
    const cleanName = editingGuestDraft.trim();
    if (!cleanName || !updateReservationGuestName) return;
    setIsSavingGuestName(true);
    try {
      const result = await updateReservationGuestName(resId, cleanName);
      if (result?.success) {
        setEditingGuestResId(null);
        setInspectedReservation(prev =>
          prev && String(prev.id) === String(resId) ? { ...prev, guest: result.guest || cleanName } : prev
        );
        setInvoiceModalData(prev =>
          prev && String(prev.id) === String(resId) ? { ...prev, guest: result.guest || cleanName } : prev
        );
        setFolioActiveRsvn(prev =>
          prev && String(prev.id) === String(resId) ? { ...prev, guest: result.guest || cleanName } : prev
        );
      }
    } finally {
      setIsSavingGuestName(false);
    }
  };

  const handleOpenPayments = (res) => {
    if (isBookingComSource(res)) {
      showNotification('Manual payment option is disabled for Booking.com reservations.', 'warning');
      return;
    }
    setSelectedPaymentReservation(res);
    setIsPaymentModalOpen(true);
  };

  const handleUpdatePayment = (resId, newPaid, newDue) => {
    if (updateReservationPayment) {
      updateReservationPayment(resId, {
        paid: newPaid,
        due: newDue,
        paymentStatus: newDue <= 0 ? 'PAID' : 'PENDING'
      });
    } else if (setReservations) {
      setReservations(prev => prev.map(r => {
        if (r.id === resId) {
          return {
            ...r,
            paid: newPaid,
            due: newDue,
            payment: newDue <= 0 ? 'PAID' : 'PENDING',
            status: newDue === 0 && r.status === 'CONFIRMED' ? 'CONFIRMED' : r.status
          };
        }
        return r;
      }));
    }
  };

  const handleResetFilters = () => {
    setSearchKeyword('');
    setSearchType('ALL');
    setFilterCategory('Recent');
    showNotification('Search and filters reset to default');
  };

  const handleSaveNewReservation = (newRsvn) => {
    if (addReservation) {
      addReservation(newRsvn);
    } else if (setReservations) {
      setReservations(prev => [newRsvn, ...prev]);
    }
  };

  const filteredReservations = useMemo(() => {
    return reservations.filter(r => {
      // Filter tab
      const todayStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      const nowD = new Date();
      const todayIso = new Date(nowD.getTime() - nowD.getTimezoneOffset() * 60000).toISOString().split('T')[0];
      if (filterCategory === "Today's Arrival") {
        const matches = (r.checkIn && r.checkIn === todayIso) || (r.stayPeriod && r.stayPeriod.includes(todayStr));
        if (!matches) return false;
      }
      if (filterCategory === "In House" && !['CHECKED_IN', 'CHECKEDIN', 'OCCUPIED'].includes(r.status)) return false;
      if (filterCategory === "Today's Departure") {
        const matches = (r.checkOut && r.checkOut === todayIso) || (r.stayPeriod && r.stayPeriod.includes(todayStr));
        if (!matches) return false;
      }
      if (filterCategory === "Future") {
        const isFuture = (r.checkIn && r.checkIn > todayIso) || ['CONFIRMED', 'PENDING', 'RESERVED'].includes(r.status);
        if (!isFuture) return false;
      }
      if (filterCategory === "Maintenance") return false;

      // Keyword search
      if (!searchKeyword.trim()) return true;
      const q = searchKeyword.toLowerCase();
      if (searchType === 'BOOKING_ID') return r.id.toLowerCase().includes(q);
      if (searchType === 'GUEST_NAME') return r.guest.toLowerCase().includes(q);
      if (searchType === 'ROOM') return r.rooms.some(rm => rm.includes(q)) || r.roomType.toLowerCase().includes(q);

      return (
        r.id.toLowerCase().includes(q) ||
        r.guest.toLowerCase().includes(q) ||
        (r.hash && r.hash.toLowerCase().includes(q)) ||
        r.roomType.toLowerCase().includes(q) ||
        r.rooms.some(rm => rm.includes(q))
      );
    });
  }, [reservations, filterCategory, searchKeyword, searchType]);

  const totalPages = Math.max(1, Math.ceil(filteredReservations.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedReservations = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredReservations.slice(start, start + pageSize);
  }, [filteredReservations, safePage, pageSize]);

  // If in Book A Room mode (Screenshots 2, 3, 4, 5)
  if (viewMode === 'book-a-room') {
    return (
      <BookARoomView
        onBack={() => setViewMode('list')}
        onSaveReservation={handleSaveNewReservation}
      />
    );
  }

  // LIST VIEW (Screenshot 1)
  return (
    <div className="space-y-4 animate-in fade-in duration-200">

      {/* 1. Top Breadcrumb (Exact match with Screenshot 1) */}
      {!isSubTab && (
        <div className="flex items-center space-x-1.5 text-xs text-slate-500 pb-1 border-b border-slate-200">
          <span
            onClick={() => navigateTo('master-service-home')}
            className="hover:text-slate-900 cursor-pointer transition flex items-center gap-1"
          >
            🏠 Home
          </span>
          <span>/</span>
          <span className="font-semibold text-slate-900">
            Reservation Management
          </span>
        </div>
      )}

      {/* 2. Title Row & Action Buttons (Screenshot 1: Reset & Create Reservation) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
        <div>
          <div className="flex items-center space-x-2 mb-1.5">
            <span className="text-[10px] font-bold text-sky-800 bg-sky-50 border border-sky-300 px-2 py-0.5 rounded tracking-wider">
              AURASTAY PMS
            </span>
            <span className="text-[10.5px] font-bold text-slate-400 flex items-center gap-1 uppercase tracking-wider">
              <Trophy className="w-3.5 h-3.5 text-amber-500" /> MASTERY: 0%
            </span>
          </div>

          <div className="flex items-center space-x-2.5">
            <h1 className="text-xl font-black text-slate-900 tracking-tight">
              Reservations
            </h1>
            <button
              onClick={() => setIsTourOpen(true)}
              className="flex items-center space-x-1 text-xs font-bold text-sky-600 hover:text-sky-800 transition"
            >
              <Play className="w-3 h-3 fill-sky-600 text-sky-600" />
              <span>Tour</span>
            </button>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Comprehensive booking tracking and management.
          </p>
        </div>

        <div className="flex items-center space-x-2.5">
          {/* Reset button (Exact text & icon from Screenshot 1) */}
          <button
            onClick={handleResetFilters}
            className="flex items-center space-x-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg border border-slate-300 shadow-2xs transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          {/* Create Reservation button (Exact Screenshot 1: Calendar/Plus Icon) */}
          <button
            onClick={() => setViewMode('book-a-room')}
            className="flex items-center space-x-1.5 px-4 py-2 bg-[#0e4860] hover:bg-[#135d7c] text-white text-xs font-semibold rounded-lg shadow-sm transition"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>Create Reservation</span>
          </button>
        </div>
      </div>

      {/* 3. Five Top Metric Cards (Exact Screenshot 1) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">

        {/* Card 1: TODAY'S UNALLOCATED */}
        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
              TODAY'S UNALLOCATED <Info className="w-3 h-3 text-slate-400" />
            </span>
          </div>
          <div className="text-2xl font-black text-rose-500">
            {contextReservations.filter(r => r.status === 'PENDING').length}
          </div>
          <div className="flex items-center space-x-1 text-xs font-semibold text-slate-500 mt-2">
            <Bed className="w-3.5 h-3.5 text-slate-400" />
            <span>{contextReservations.filter(r => r.status === 'PENDING').length} Rooms</span>
          </div>
        </div>

        {/* Card 2: TODAY'S ARRIVAL */}
        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
              TODAY'S ARRIVAL <Info className="w-3 h-3 text-emerald-600/70" />
            </span>
            <div className="text-emerald-600">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">
            {contextReservations.filter(r => r.status === 'CONFIRMED').length}
          </div>
          <div className="flex items-center space-x-1 text-xs font-semibold text-slate-500 mt-2">
            <Bed className="w-3.5 h-3.5 text-slate-400" />
            <span>{contextReservations.filter(r => r.status === 'CONFIRMED').length} Rooms</span>
          </div>
        </div>

        {/* Card 3: IN HOUSE */}
        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-700 flex items-center gap-1">
              IN HOUSE <Info className="w-3 h-3 text-sky-600/70" />
            </span>
            <div className="text-sky-600">
              <Bed className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">
            {rooms.filter(r => r.status === 'OCCUPIED').length}
          </div>
          <div className="flex items-center space-x-1 text-xs font-semibold text-slate-500 mt-2">
            <Bed className="w-3.5 h-3.5 text-slate-400" />
            <span>{rooms.filter(r => r.status === 'OCCUPIED').length} Rooms</span>
          </div>
        </div>

        {/* Card 4: TODAY'S STAY OVER */}
        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-purple-700 flex items-center gap-1">
              TODAY'S STAY OVER <Info className="w-3 h-3 text-purple-600/70" />
            </span>
            <div className="text-purple-600">
              <Moon className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">
            {rooms.filter(r => r.status === 'DIRTY').length}
          </div>
          <div className="flex items-center space-x-1 text-xs font-semibold text-slate-500 mt-2">
            <Bed className="w-3.5 h-3.5 text-slate-400" />
            <span>{rooms.filter(r => r.status === 'DIRTY').length} Rooms</span>
          </div>
        </div>

        {/* Card 5: TODAY'S DEPARTURES */}
        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700 flex items-center gap-1">
              TODAY'S DEPARTURES <Info className="w-3 h-3 text-rose-600/70" />
            </span>
            <div className="text-rose-600">
              <LogOut className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900">
            {rooms.filter(r => r.checkOut && r.checkOut <= new Date().toISOString().split('T')[0]).length}
          </div>
          <div className="flex items-center space-x-1 text-xs font-semibold text-slate-500 mt-2">
            <Bed className="w-3.5 h-3.5 text-slate-400" />
            <span>{rooms.filter(r => r.checkOut && r.checkOut <= new Date().toISOString().split('T')[0]).length} Rooms</span>
          </div>
        </div>

      </div>

      {/* 4. FIND BOOKING BY: Card (Screenshot 1) */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs">
        <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider block mb-2">
          FIND BOOKING BY:
        </label>
        <div className="max-w-xs">
          <select
            value={searchType}
            onChange={(e) => setSearchType(e.target.value)}
            className="w-full text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-sky-500 shadow-2xs"
          >
            <option value="ALL">Select Search Type</option>
            <option value="BOOKING_ID">Booking ID</option>
            <option value="GUEST_NAME">Guest Name</option>
            <option value="ROOM">Room / Category</option>
          </select>
        </div>
      </div>

      {/* 5. Main Reservation Table Card (Screenshots 1, 2, 3) */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">

        {/* Table Search & Tab Filter Bar */}
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">

          {/* Keyword Search Input */}
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search keyword"
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
            {['Recent', "Today's Arrival", 'In House', "Today's Departure", 'Future', 'Maintenance'].map(cat => (
              <button
                key={cat}
                onClick={() => setFilterCategory(cat)}
                className={`px-3 py-1.5 rounded-lg transition ${filterCategory === cat
                  ? 'bg-[#0e4860] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
              >
                {cat}
              </button>
            ))}

            <button
              onClick={() => showNotification('Advanced filter drawer opened')}
              className="p-1.5 ml-1 border border-teal-200 text-teal-600 hover:bg-teal-50 rounded-lg transition"
              title="Filter settings"
            >
              <Filter className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px] select-none bg-slate-50/50">
                <th className="py-3 px-4">
                  <div className="flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                    <span>BOOKING ID</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-4">
                  <div className="flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                    <span>GUEST NAME</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                {/* Mint Green Highlighted Header (Screenshot 2) */}
                <th className="py-3 px-4 bg-[#e6f7f2] text-teal-900 border-x border-teal-100">
                  <div className="flex items-center space-x-1 cursor-pointer font-extrabold">
                    <span>CREATED AT</span>
                    <span className="text-xs text-teal-600 font-black">⇅</span>
                  </div>
                </th>
                <th className="py-3 px-4">
                  <div className="flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                    <span>STAY PERIOD</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-4">
                  <div className="flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                    <span>CHECK-IN/OUT</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-4">
                  <div className="flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                    <span>ALLOTTED ROOMS</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-4">
                  <div className="flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                    <span>STATUS</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-4">
                  <div className="flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                    <span>TOTAL</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-4">
                  <div className="flex items-center space-x-1 cursor-pointer hover:text-slate-900">
                    <span>OUTSTANDING</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-4 text-center">
                  <span>ACTIONS</span>
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {paginatedReservations.map((res) => {
                const isHighlight = res.highlight;
                const groupKey = String(res.cmBookingId || res.cm_booking_id || res.id || '').trim();
                const allGroupRows = groupSiblingsMap.get(groupKey) || [res];
                const activeGroupRows = allGroupRows.filter(s => !isCancelledReservation(s));
                const declaredRoomsCount = Math.max(activeGroupRows.length, Number(res.totalRooms || res.total_rooms) || 1);
                const isMultiRoomGroup = declaredRoomsCount > 1;
                const pendingGroupRows = activeGroupRows.filter(s => ['CONFIRMED', 'PENDING', 'RESERVED'].includes(String(s.status || '').toUpperCase()));
                const checkedInGroupRows = activeGroupRows.filter(s => ['CHECKED_IN', 'CHECKEDIN', 'OCCUPIED'].includes(String(s.status || '').toUpperCase()));
                const groupRoomNumbers = activeGroupRows.map(s => s.room_number || (Array.isArray(s.rooms) ? s.rooms[0] : '')).filter(Boolean);
                const canBulkCheckIn = isMultiRoomGroup && pendingGroupRows.length > 1 && String(res.checkIn || '').slice(0, 10) <= todayStr;
                const canBulkCheckOut = isMultiRoomGroup && checkedInGroupRows.length > 1;

                return (
                  <tr
                    key={res.id}
                    className={`transition ${isHighlight
                      ? 'bg-rose-50/40 border-l-4 border-l-rose-500 hover:bg-rose-50/70'
                      : 'hover:bg-slate-50/80'
                      }`}
                  >
                    {/* 1. BOOKING ID */}
                    <td className="py-3.5 px-4 align-top">
                      <div
                        onClick={() => setInspectedReservation(res)}
                        className="font-bold text-sky-800 hover:text-sky-950 cursor-pointer hover:underline"
                      >
                        {res.id}
                      </div>
                      {isMultiRoomGroup && (
                        <div className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9.5px] font-black">
                          Room {res.roomIndex || res.room_index || 1}/{declaredRoomsCount}
                        </div>
                      )}
                      {res.hash && (
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          HASH: {res.hash}
                        </div>
                      )}
                    </td>

                    {/* 2. GUEST NAME */}
                    <td className="py-3.5 px-4 align-top">
                      <div className="flex items-start space-x-2">
                        <div className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 shrink-0 mt-0.5">
                          <User className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          {editingGuestResId === res.id ? (
                            <form
                              onSubmit={(e) => handleSaveInlineGuestName(res.id, e)}
                              className="flex items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="text"
                                value={editingGuestDraft}
                                onChange={(e) => setEditingGuestDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') setEditingGuestResId(null);
                                }}
                                autoFocus
                                maxLength={150}
                                placeholder="Real customer name"
                                className="w-36 px-2 py-0.5 text-xs font-bold text-slate-900 bg-white border border-sky-600 rounded-md focus:outline-none focus:ring-1 focus:ring-sky-500"
                              />
                              <button
                                type="submit"
                                disabled={isSavingGuestName || !editingGuestDraft.trim()}
                                className="p-1 bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white rounded-md cursor-pointer"
                                title="Save customer name"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingGuestResId(null)}
                                className="p-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-md cursor-pointer"
                                title="Cancel"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </form>
                          ) : (
                            <div className="flex items-center gap-1.5 group/name">
                              <span
                                onClick={() => setInspectedReservation(res)}
                                className="font-bold text-slate-900 hover:text-sky-800 cursor-pointer"
                              >
                                {res.guest}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingGuestResId(res.id);
                                  setEditingGuestDraft(res.guest || '');
                                }}
                                className="p-0.5 text-slate-400 hover:text-sky-700 hover:bg-sky-50 rounded transition cursor-pointer"
                                title="Edit customer name for invoice & database"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                          <div className="flex items-center space-x-1 text-[10.5px] text-slate-400 mt-0.5">
                            <span className="font-semibold">{res.guestType}</span>
                            <span>🚶</span>
                          </div>
                          {isMultiRoomGroup && groupRoomNumbers.length > 0 && (
                            <div className="mt-1 inline-flex items-center gap-1 bg-sky-50 border border-sky-200 text-sky-800 px-2 py-0.5 rounded text-[10px] font-bold">
                              <span>{declaredRoomsCount} Rooms: {groupRoomNumbers.map(n => `R${n}`).join(', ')}</span>
                            </div>
                          )}

                          {/* Yellow Note (Screenshot 2: Hiten Palreja, Mr Manoj) */}
                          {res.note && (
                            <div className="mt-1.5 inline-flex items-center space-x-1 bg-amber-50 border border-amber-200/90 text-amber-800 px-2 py-0.5 rounded text-[10px] font-bold">
                              <span>📒 NOTE:</span>
                              <span className="font-medium">{res.note}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* 3. CREATED AT */}
                    <td className="py-3.5 px-4 align-top whitespace-nowrap bg-teal-50/20 border-x border-teal-50">
                      <div className="font-bold text-slate-800">{res.createdAt}</div>
                      <div className="text-[10.5px] text-slate-400">{res.createdTime}</div>
                    </td>

                    {/* 4. STAY PERIOD */}
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <span className="font-semibold text-slate-700">{res.stayPeriod}</span>
                    </td>

                    {/* 5. CHECK-IN/OUT TIMINGS */}
                    <td className="py-3.5 px-4 align-top whitespace-nowrap text-[11px] text-slate-600">
                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-800">{res.checkInOut}</div>
                        {res.actualCheckInTime ? (
                          <div className="text-[10px] font-bold text-emerald-700">
                            In: {fmtDateTimeShort(res.actualCheckInTime)}
                          </div>
                        ) : (
                          <div className="text-[10px] font-medium text-violet-600">
                            In: Pending Check-In
                          </div>
                        )}
                        {res.actualCheckOutTime && (
                          <div className="text-[10px] font-bold text-sky-700">
                            Out: {fmtDateTimeShort(res.actualCheckOutTime)}
                          </div>
                        )}
                      </div>
                    </td>

                    {/* 6. ALLOTTED ROOMS & DETAILS */}
                    <td className="py-3.5 px-4 align-top">
                      {(() => {
                        const gSum = summarizeBookingGroup(res, contextReservations);
                        const selfCleanNum = extractRoomNumFromReservation(res) || res.room_number || 'Pending';
                        return (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {gSum.isMultiRoom ? (
                                gSum.roomsDetail.map((rm) => {
                                  const isSelf = String(rm.id) === String(res.id);
                                  return (
                                    <span
                                      key={rm.id || rm.roomNumber}
                                      className={`px-2 py-0.5 rounded text-[10px] font-black inline-flex items-center gap-1 ${
                                        isSelf
                                          ? 'bg-[#0e4860] text-white'
                                          : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                      }`}
                                      title={`${rm.roomType} • ${rm.guest}`}
                                    >
                                      <span>Room #{rm.roomNumber}</span>
                                      <span className="opacity-75 font-semibold text-[9px]">
                                        ({String(rm.roomType || '').replace(/\s+Room$/i, '')})
                                      </span>
                                    </span>
                                  );
                                })
                              ) : (
                                <span className="bg-[#0e4860] text-white px-2 py-0.5 rounded text-[10px] font-black inline-flex items-center gap-1">
                                  <span>Room #{selfCleanNum}</span>
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-bold text-slate-700">
                              {gSum.isMultiRoom ? gSum.categoryBreakdown : res.roomType}
                            </div>
                            <span className="inline-block bg-slate-100 text-slate-600 font-bold px-1.5 py-0.5 rounded text-[10px]">
                              {res.ratePlan}
                            </span>
                          </div>
                        );
                      })()}
                    </td>

                    {/* 7. STATUS */}
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <div>
                        {(res.status === 'CHECKED_IN' || res.status === 'CHECKEDIN' || res.status === 'OCCUPIED') && (
                          <span className="inline-flex items-center space-x-1 bg-indigo-100 text-indigo-800 font-black px-2.5 py-0.5 rounded-full text-[10px] tracking-wide">
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-600" />
                            <span>OCCUPIED</span>
                          </span>
                        )}
                        {(res.status === 'CONFIRMED' || res.status === 'PENDING' || res.status === 'RESERVED') && (
                          <span className="inline-flex items-center space-x-1 bg-violet-100 text-violet-800 font-black px-2.5 py-0.5 rounded-full text-[10px] tracking-wide">
                            <span className="w-1.5 h-1.5 rounded-full bg-violet-600" />
                            <span>RESERVED</span>
                          </span>
                        )}
                        {res.status === 'CHECKOUT DUE' && (
                          <span className="inline-flex items-center space-x-1 bg-amber-100 text-amber-800 font-black px-2.5 py-0.5 rounded-full text-[10px] tracking-wide">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                            <span>CHECKOUT DUE</span>
                          </span>
                        )}
                        {(res.status === 'CHECKED_OUT' || res.status === 'CHECKEDOUT') && (
                          <span className="inline-flex items-center space-x-1 bg-slate-200 text-slate-700 font-black px-2.5 py-0.5 rounded-full text-[10px] tracking-wide">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
                            <span>CHECKED OUT</span>
                          </span>
                        )}
                        {res.status === 'CANCELLED' && (
                          <span className="inline-flex items-center space-x-1 bg-rose-100 text-rose-700 font-black px-2.5 py-0.5 rounded-full text-[10px] tracking-wide">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                            <span>CANCELLED</span>
                          </span>
                        )}

                        {/* Booking Invoice link */}
                        {res.invoiceNumber && (
                          <div
                            onClick={() => setInvoiceModalData(res)}
                            className="text-[10px] font-bold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer mt-1"
                            title={isMultiRoomGroup ? `Open Complete Consolidated Invoice (${declaredRoomsCount} Rooms)` : 'Open Booking Invoice'}
                          >
                            {isMultiRoomGroup ? `Invoice (${declaredRoomsCount} Rms)` : res.invoiceNumber}
                          </div>
                        )}
                      </div>
                    </td>

                    {/* 8. TOTAL - CLICKABLE TO OPEN BOOKING PAYMENTS MODAL (DISABLED FOR BOOKING.COM) */}
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      {isBookingComSource(res) ? (
                        <div className="space-y-0.5">
                          <span className="font-black text-xs text-slate-900 block">
                            ₹{res.total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </span>
                          {isMultiRoomGroup && (
                            <span className="inline-block text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 mr-1">
                              All {declaredRoomsCount} Rms: ₹{activeGroupRows.reduce((s, r) => s + (Number(r.total ?? r.amount) || 0), 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </span>
                          )}
                          <span className="inline-block text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                            Booking.com OTA
                          </span>
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <button
                            onClick={() => handleOpenPayments(res)}
                            className="group flex items-center space-x-1.5 px-2 py-1 -mx-2 rounded-lg hover:bg-sky-50 text-slate-900 transition text-left cursor-pointer"
                            title="Click to view & collect payments"
                          >
                            <span className="font-black text-xs text-slate-900 group-hover:text-sky-700">
                              ₹{res.total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </span>
                            <CreditCard className="w-3.5 h-3.5 text-slate-400 group-hover:text-sky-600 transition" />
                          </button>
                          {isMultiRoomGroup && (
                            <span className="inline-block text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                              All {declaredRoomsCount} Rms: ₹{activeGroupRows.reduce((s, r) => s + (Number(r.total ?? r.amount) || 0), 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    {/* 9. OUTSTANDING */}
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      {isCancelledReservation(res) ? (
                        <span className="text-slate-400 text-[11px] font-medium">Cancelled</span>
                      ) : isBookingComSource(res) ? (
                        <span className="text-blue-700 text-[10.5px] font-bold">OTA Managed</span>
                      ) : res.due > 0 ? (
                        <span className="font-bold text-xs text-rose-600">
                          ₹{res.due.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      ) : (
                        <span className="text-emerald-600 font-bold text-xs">Settled</span>
                      )}
                    </td>

                    {/* 10. FRONT DESK ACTIONS (Check-In, Check-Out, Revert Checkout, Settle, Profile & Invoice) */}
                    <td className="py-3.5 px-4 align-top whitespace-nowrap text-center">
                      <div className="flex items-center justify-center flex-wrap gap-1.5">
                        {(['CONFIRMED', 'PENDING', 'RESERVED'].includes(res.status)) && (
                          <>
                            <button
                              onClick={() => setCheckInModalRes(res)}
                              className="px-2.5 py-1 bg-violet-600 hover:bg-violet-700 text-white rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition shadow-xs cursor-pointer"
                              title="Check In Guest with Room & Time (Marks Room Occupied)"
                            >
                              <UserCheck className="w-3 h-3" />
                              <span>Check In</span>
                            </button>
                            {canBulkCheckIn && updateGroupReservationStatus && (
                              <button
                                onClick={() => updateGroupReservationStatus(res.id, groupKey, 'CHECKED_IN')}
                                className="px-2.5 py-1 bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition shadow-xs cursor-pointer"
                                title={`Check in all ${pendingGroupRows.length} linked rooms at once`}
                              >
                                <UserCheck className="w-3 h-3" />
                                <span>Check In All ({pendingGroupRows.length})</span>
                              </button>
                            )}
                            <button
                              onClick={() => setShiftModalRes(res)}
                              className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition cursor-pointer"
                              title="Shift / Change Assigned Room Before Check-In"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              <span>Shift</span>
                            </button>
                          </>
                        )}
                        {(['CHECKEDIN', 'CHECKED_IN', 'OCCUPIED'].includes(res.status)) && (
                          <>
                            <button
                              onClick={() => {
                                setFolioActiveRsvn(res);
                                setIsFolioModalOpen(true);
                              }}
                              className="px-2.5 py-1 bg-sky-700 hover:bg-sky-800 text-white rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition shadow-xs cursor-pointer"
                              title="Open Room Folio & Billing"
                            >
                              <span>Folio</span>
                            </button>
                            <button
                              onClick={() => setShiftModalRes(res)}
                              className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition cursor-pointer"
                              title="Shift Guest to Another Room"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              <span>Shift</span>
                            </button>
                            <button
                              onClick={() => {
                                const rNum = res.room_number || res.room;
                                const rObj = rooms.find(rm => String(rm.roomNumber || rm.room_number) === String(rNum));
                                if (requestCheckout) {
                                  requestCheckout({
                                    room: rObj || { roomNumber: rNum, category: res.room_type },
                                    reservation: res,
                                    balanceDue: Math.max(0, Number(res.amount || 0) - Number(res.paid || 0)),
                                    onConfirm: async () => {
                                      if (checkOutReservation) {
                                        await checkOutReservation(res.id);
                                      }
                                    }
                                  });
                                } else if (checkOutReservation) {
                                  checkOutReservation(res.id);
                                }
                              }}
                              className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition shadow-xs cursor-pointer"
                              title="Check Out Guest & Capture Departure Time"
                            >
                              <LogOut className="w-3 h-3" />
                              <span>Check Out</span>
                            </button>
                            {canBulkCheckOut && updateGroupReservationStatus && (
                              <button
                                onClick={() => updateGroupReservationStatus(res.id, groupKey, 'CHECKED_OUT')}
                                className="px-2.5 py-1 bg-rose-800 hover:bg-rose-900 text-white rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition shadow-xs cursor-pointer"
                                title={`Check out all ${checkedInGroupRows.length} linked rooms at once`}
                              >
                                <LogOut className="w-3 h-3" />
                                <span>Check Out All ({checkedInGroupRows.length})</span>
                              </button>
                            )}
                          </>
                        )}

                        {isCheckedOutStatus(res.status) && revertCheckoutReservation && (
                          <button
                            onClick={() => revertCheckoutReservation(res.id)}
                            className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition cursor-pointer"
                            title="Revert accidental checkout and restore stay status"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Revert Checkout</span>
                          </button>
                        )}

                        {!isBookingComSource(res) && !isCancelledReservation(res) && (
                          <>
                            {res.due > 0 && (
                              <button
                                onClick={() => setCollectPaymentModalRes(res)}
                                className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition border border-indigo-200 cursor-pointer"
                                title="Collect Front Desk Payment"
                              >
                                <Receipt className="w-3 h-3" />
                                <span>Collect ₹</span>
                              </button>
                            )}
                            {settleReservation && (
                              <button
                                onClick={() =>
                                  settleReservation(res.id, {
                                    settle: res.payment !== 'PAID',
                                    paymentMode: res.paymentMode || 'UPI'
                                  })
                                }
                                className={`px-2 py-1 rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition border cursor-pointer ${
                                  res.payment === 'PAID'
                                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
                                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                                }`}
                                title={res.payment === 'PAID' ? 'Revert payment settlement back to Pending' : 'Mark booking settled in full'}
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>{res.payment === 'PAID' ? 'Revert Settle' : 'Settle'}</span>
                              </button>
                            )}
                          </>
                        )}

                        {openReservationDetails && (
                          <button
                            onClick={() => openReservationDetails(res)}
                            className="px-2 py-1 bg-white hover:bg-indigo-50 text-indigo-700 rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition border border-indigo-200 cursor-pointer"
                            title="Edit Complete Profile, ID Scans & Driver Info"
                          >
                            <User className="w-3 h-3" />
                            <span>Profile</span>
                          </button>
                        )}

                        {(res.driverPhone || res.driver_phone) && (
                          <a
                            href={buildDriverWhatsAppUrl({
                              driverName: res.driverName || res.driver_name,
                              driverPhone: res.driverPhone || res.driver_phone,
                              guestName: res.guest,
                              guestPhone: res.phone,
                              roomNumber: res.room_number,
                              hotelName: currentHotel?.name || 'Hotel',
                              hotelAddress: currentHotel?.address || '',
                              hotelPhone: currentHotel?.mobile || '',
                              checkIn: res.checkIn,
                              checkOut: res.checkOut
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition"
                            title={`WhatsApp Driver (${res.driverName || res.driver_name || res.driverPhone || res.driver_phone})`}
                          >
                            <MessageCircle className="w-3 h-3" />
                          </a>
                        )}

                        <button
                          onClick={() => setInvoiceModalData(res)}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10.5px] font-bold flex items-center space-x-1 transition border border-slate-300 cursor-pointer"
                          title="View & Print Official Booking Invoice"
                        >
                          <Printer className="w-3 h-3 text-slate-600" />
                          <span>Invoice</span>
                        </button>

                        <button
                          onClick={() => setDeleteModalRes(res)}
                          className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg transition cursor-pointer"
                          title="Delete Reservation"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </td>

                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Table Pagination & Controls */}
        <div className="p-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Showing {filteredReservations.length > 0 ? (safePage - 1) * pageSize + 1 : 0} to {Math.min(safePage * pageSize, filteredReservations.length)} of {filteredReservations.length} entries
            </span>
            {hasMoreReservations && typeof loadMoreReservations === 'function' && (
              <button
                type="button"
                disabled={isLoadingMoreReservations}
                onClick={loadMoreReservations}
                className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-bold text-[11px] disabled:opacity-50 cursor-pointer transition"
              >
                {isLoadingMoreReservations ? 'Loading older bookings...' : 'Load Older Bookings'}
              </button>
            )}
          </div>

          <div className="flex items-center space-x-1 font-semibold">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage(1)}
              className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-3 py-1 rounded border border-sky-300 bg-sky-50 text-sky-800 font-bold">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage(totalPages)}
              className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>

            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="ml-2 border border-slate-200 rounded px-2 py-1 bg-white text-slate-700 font-semibold outline-none cursor-pointer"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>

      </div>

      {/* 6. Bottom Bar (Screenshot 3 & 4) */}
      <div className="rounded-xl bg-[#091b29] text-white p-3.5 flex items-center justify-between shadow-xs">

        <div className="flex items-center space-x-2 text-xs">
          <div className="w-5 h-5 rounded-full bg-white flex items-center justify-center text-[#091b29] font-black text-[10px]">
            b
          </div>
          <span className="font-semibold text-slate-300">
            Powered by <strong className="text-white">Dama Digital</strong>
          </span>
        </div>
      </div>

      {/* BOOKING PAYMENTS MODAL */}
      <BookingPaymentsModal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        reservation={selectedPaymentReservation}
        onUpdatePayment={handleUpdatePayment}
      />

      {/* RESERVATION INSPECTOR MODAL */}
      {inspectedReservation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-[#0e4860] text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base">Reservation Details</h3>
                <p className="text-xs text-sky-200 font-mono">#{inspectedReservation.id}</p>
              </div>
              <button
                onClick={() => setInspectedReservation(null)}
                className="text-white/80 hover:text-white p-1 rounded-lg"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-400 font-medium block">Guest Name</span>
                  {editingGuestResId === `modal-${inspectedReservation.id}` ? (
                    <form
                      onSubmit={(e) => handleSaveInlineGuestName(inspectedReservation.id, e)}
                      className="flex items-center gap-1 mt-0.5"
                    >
                      <input
                        type="text"
                        value={editingGuestDraft}
                        onChange={(e) => setEditingGuestDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditingGuestResId(null);
                        }}
                        autoFocus
                        maxLength={150}
                        className="flex-1 min-w-0 px-2 py-0.5 text-xs font-bold text-slate-900 bg-white border border-sky-600 rounded-md focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={isSavingGuestName || !editingGuestDraft.trim()}
                        className="p-1 bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white rounded-md cursor-pointer"
                        title="Save"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingGuestResId(null)}
                        className="p-1 bg-slate-200 hover:bg-slate-300 text-slate-600 rounded-md cursor-pointer"
                        title="Cancel"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-slate-900 text-sm">{inspectedReservation.guest}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingGuestResId(`modal-${inspectedReservation.id}`);
                          setEditingGuestDraft(inspectedReservation.guest || '');
                        }}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-[10px] font-bold cursor-pointer"
                        title="Edit customer name"
                      >
                        <Edit3 className="w-2.5 h-2.5" />
                        <span>Edit</span>
                      </button>
                    </div>
                  )}
                </div>
                <div>
                  <span className="text-slate-400 font-medium block">Phone</span>
                  <span className="font-bold text-slate-900">{inspectedReservation.phone}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-medium block">Stay Period</span>
                  <span className="font-bold text-slate-800">{inspectedReservation.stayPeriod}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-medium block">Allotted Room(s)</span>
                  {(() => {
                    const gSum = summarizeBookingGroup(inspectedReservation, contextReservations);
                    return (
                      <span className="font-bold text-slate-800">
                        {gSum.isMultiRoom
                          ? `${gSum.totalRooms} Rooms: ${gSum.roomsWithCategoryLabel}`
                          : `Room #${extractRoomNumFromReservation(inspectedReservation) || 'Unassigned'} (${inspectedReservation.roomType})`}
                      </span>
                    );
                  })()}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-sky-50 rounded-xl border border-sky-200 text-sky-900">
                <div>
                  <span className="font-bold block">Total Tariff: ₹{inspectedReservation.total.toLocaleString()}</span>
                  {isBookingComSource(inspectedReservation) ? (
                    <span className="text-[11px] text-blue-700 font-semibold">Booking.com (OTA Managed)</span>
                  ) : (
                    <span className="text-[11px] text-sky-700">Paid: ₹{inspectedReservation.paid.toLocaleString()}</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {openReservationDetails && (
                    <button
                      onClick={() => {
                        const target = inspectedReservation;
                        setInspectedReservation(null);
                        openReservationDetails(target);
                      }}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-xs shadow-2xs cursor-pointer"
                    >
                      Edit Full Profile &amp; ID
                    </button>
                  )}
                  {!isCancelledReservation(inspectedReservation) && !isCheckedOutStatus(inspectedReservation.status) && (
                    <button
                      onClick={() => {
                        const target = inspectedReservation;
                        setInspectedReservation(null);
                        setShiftModalRes(target);
                      }}
                      className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg font-bold text-xs shadow-2xs cursor-pointer inline-flex items-center gap-1"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      <span>Shift Room</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const target = inspectedReservation;
                      setInspectedReservation(null);
                      setDeleteModalRes(target);
                    }}
                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg font-bold text-xs shadow-2xs cursor-pointer inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                  <button
                    onClick={() => {
                      setFolioActiveRsvn(inspectedReservation);
                      setIsFolioModalOpen(true);
                      setInspectedReservation(null);
                    }}
                    className="px-3 py-1.5 bg-[#0e4860] hover:bg-[#135d7c] text-white rounded-lg font-bold text-xs shadow-2xs cursor-pointer"
                  >
                    Open Folio &amp; Ledger
                  </button>
                  {isCheckedOutStatus(inspectedReservation.status) && revertCheckoutReservation && (
                    <button
                      onClick={async () => {
                        const r = await revertCheckoutReservation(inspectedReservation.id);
                        if (r?.success) setInspectedReservation(null);
                      }}
                      className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-bold text-xs shadow-2xs cursor-pointer"
                    >
                      Revert Checkout
                    </button>
                  )}
                  {!isBookingComSource(inspectedReservation) && !isCancelledReservation(inspectedReservation) && (
                    <button
                      onClick={() => {
                        setInspectedReservation(null);
                        handleOpenPayments(inspectedReservation);
                      }}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs shadow-2xs cursor-pointer"
                    >
                      Collect Payment
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                onClick={() => setInspectedReservation(null)}
                className="px-4 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-700 font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OFFICIAL BOOKING INVOICE MODAL */}
      {invoiceModalData && (
        <BookingVoucher
          currentHotel={currentHotel}
          reservation={invoiceModalData}
          room={{
            room_number: invoiceModalData.room_number || (invoiceModalData.rooms && invoiceModalData.rooms[0]) || invoiceModalData.room || '101',
            category: invoiceModalData.roomType || invoiceModalData.room_type || 'Standard Room'
          }}
          voucherType="BOOKING INVOICE"
          onClose={() => setInvoiceModalData(null)}
        />
      )}

      {/* Interactive Folio & Ledger Modal */}
      {isFolioModalOpen && folioActiveRsvn && (
        <FolioBillingModal
          isOpen={isFolioModalOpen}
          onClose={() => {
            setIsFolioModalOpen(false);
            setFolioActiveRsvn(null);
          }}
          room={rooms.find(r => String(r.roomNumber || r.room_number) === String(folioActiveRsvn.room_number) || (folioActiveRsvn.rooms && folioActiveRsvn.rooms.includes(r.roomNumber))) || {
            room_number: folioActiveRsvn.room_number || folioActiveRsvn.rooms?.[0] || '101',
            price: Number(folioActiveRsvn.amount !== undefined ? folioActiveRsvn.amount : folioActiveRsvn.total) || 2500,
            guest: folioActiveRsvn.guest
          }}
          reservation={{
            ...folioActiveRsvn,
            id: folioActiveRsvn.id,
            guest: folioActiveRsvn.guest,
            phone: folioActiveRsvn.phone,
            email: folioActiveRsvn.email,
            check_in: folioActiveRsvn.checkIn || 'Today',
            check_out: folioActiveRsvn.checkOut || 'Upcoming',
            actualCheckInTime: folioActiveRsvn.actualCheckInTime,
            actualCheckOutTime: folioActiveRsvn.actualCheckOutTime,
            amount: Number(folioActiveRsvn.amount !== undefined ? folioActiveRsvn.amount : folioActiveRsvn.total) || 2500,
            total: Number(folioActiveRsvn.amount !== undefined ? folioActiveRsvn.amount : folioActiveRsvn.total) || 2500,
            price: Number(folioActiveRsvn.amount !== undefined ? folioActiveRsvn.amount : folioActiveRsvn.total) || 2500,
            paid: Number(folioActiveRsvn.paid) || 0,
            payment: folioActiveRsvn.due <= 0 ? 'PAID' : 'PENDING',
            rate_plan: folioActiveRsvn.ratePlan || 'EP - European Plan'
          }}
        />
      )}

      {/* Admin Check-In Modal */}
      {checkInModalRes && (
        <CheckInModal
          isOpen={Boolean(checkInModalRes)}
          onClose={() => setCheckInModalRes(null)}
          reservation={checkInModalRes}
        />
      )}

      {/* Admin Collect Payment Modal */}
      {collectPaymentModalRes && (
        <CollectPaymentModal
          isOpen={Boolean(collectPaymentModalRes)}
          onClose={() => setCollectPaymentModalRes(null)}
          reservation={collectPaymentModalRes}
        />
      )}

      {/* Room Shift Modal (Pre-Check-In & Occupied) */}
      {shiftModalRes && (
        <ShiftRoomModal
          isOpen={Boolean(shiftModalRes)}
          onClose={() => setShiftModalRes(null)}
          reservation={shiftModalRes}
          sourceRoom={rooms.find(r => String(r.roomNumber || r.room_number) === String(shiftModalRes.room_number || '')) || null}
        />
      )}

      {/* Permanent Delete Reservation Modal */}
      {deleteModalRes && (
        <DeleteReservationConfirmModal
          isOpen={Boolean(deleteModalRes)}
          onClose={() => setDeleteModalRes(null)}
          reservation={deleteModalRes}
        />
      )}

    </div>
  );
}
