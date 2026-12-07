import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useDashboard } from '../../context/DashboardContext';
import {
  Search,
  Filter,
  Plus,
  BedDouble,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Sparkles,
  ChevronDown,
  ChevronUp,
  MoreVertical,
  User,
  Phone,
  Calendar,
  CreditCard,
  Receipt,
  ArrowRight,
  ShieldAlert,
  Wrench,
  Check,
  RefreshCw,
  SlidersHorizontal,
  LayoutGrid,
  List,
  Star,
  DollarSign,
  Utensils,
  Trash2,
  FileText,
  UserCheck,
  RotateCcw,
  MessageCircle
} from 'lucide-react';

import ShiftRoomModal from '../modals/ShiftRoomModal';
import ExtendStayModal from '../modals/ExtendStayModal';
import QuickBalanceModal from '../modals/QuickBalanceModal';
import Guest360Modal from '../modals/Guest360Modal';
import FolioBillingModal from '../modals/FolioBillingModal';
import BlockRoomModal from '../modals/BlockRoomModal';
import RoomActionsModal from '../modals/RoomActionsModal';
import CheckInModal from '../modals/CheckInModal';
import TodayGlanceRevenueCard from '../dashboard/TodayGlanceRevenueCard';
import MonthlyRevenueBreakdownCard from '../common/MonthlyRevenueBreakdownCard';
import { compareCategoryNames, compareRoomNumbers } from '../../utils/roomSort';
import { getLocalTodayStr, resolveRoomTodayState } from '../../utils/roomState';
import {
  isBookingComSource,
  isCheckedOutStatus,
  isCancelledReservation,
  buildDriverWhatsAppUrl,
  summarizeBookingGroup
} from '../../utils/bookingHelpers';

export default function DashboardView() {
  const {
    currentHotel,
    rooms = [],
    reservations = [],
    navigateTo,
    showNotification,
    setIsCreateReservationModalOpen,
    setIsCreateRoomModalOpen,
    openEditRoomModal,
    requestDeleteRoom,
    updateHousekeepingCleanliness,
    checkoutRoom,
    requestCheckout,
    openReservationDetails,
    revertCheckoutReservation,
    settleReservation
  } = useDashboard();

  // Active filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFloor, setSelectedFloor] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | RESERVED | OCCUPIED | VACANT | DIRTY | BLOCKED
  const [viewDensity, setViewDensity] = useState('3D'); // '3D' | 'COMPACT'

  // Accordion collapsed state
  const [collapsedCategories, setCollapsedCategories] = useState({});

  // Room Actions Modal State
  const [actionModalRoom, setActionModalRoom] = useState(null);

  // Modal active targets
  const [modalRoom, setModalRoom] = useState(null);
  const [modalRes, setModalRes] = useState(null);

  // Modals Visibility
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [isExtendModalOpen, setIsExtendModalOpen] = useState(false);
  const [isQuickBalanceOpen, setIsQuickBalanceOpen] = useState(false);
  const [isGuest360Open, setIsGuest360Open] = useState(false);
  const [isFolioModalOpen, setIsFolioModalOpen] = useState(false);
  const [folioInitialTab, setFolioInitialTab] = useState('charges');
  const [isCheckInModalOpen, setIsCheckInModalOpen] = useState(false);
  const [isBlockModalOpen, setIsBlockModalOpen] = useState(false);

  const todayStr = getLocalTodayStr();

  const formatRoomTimestamp = (ts) => {
    if (!ts) return '';
    try {
      const normalized = String(ts).includes(' ') && !String(ts).includes('T')
        ? String(ts).replace(' ', 'T')
        : String(ts);
      const d = new Date(normalized);
      if (Number.isNaN(d.getTime())) return String(ts);
      return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
    } catch {
      return String(ts);
    }
  };

  // Enriched rooms list: single source of truth via resolveRoomTodayState.
  // Future upcoming bookings (check_in > todayStr) NEVER mark a room OCCUPIED or RESERVED today!
  const enrichedRooms = useMemo(() => {
    return rooms.map(r => {
      const state = resolveRoomTodayState(r, reservations, todayStr);
      const { effectiveStatus, isOccupied, isReserved, activeReservation: activeRes, upcomingReservation } = state;

      const roomNum = String(r.room_number || r.roomNumber || r.id);
      const rawFloor = String(r.floor || '').trim();
      const floor = rawFloor
        ? (/^\d+$/.test(rawFloor) ? `Floor ${rawFloor}` : rawFloor)
        : 'Floor 1';
      const category = r.type || r.category || 'Standard Room';
      const totalResAmt = Number(activeRes?.amount) || Number(r.price || r.tariff) || 2500;
      const paidResAmt = Number(activeRes?.paid) || 0;

      return {
        ...r,
        roomNumber: roomNum,
        category,
        floor,
        effectiveStatus,
        activeReservation: activeRes,
        groupSummary: (activeRes && (isOccupied || isReserved)) ? summarizeBookingGroup(activeRes, reservations) : null,
        upcomingReservation,
        actualCheckInTime: activeRes?.actualCheckInTime || activeRes?.actual_check_in_time || '',
        actualCheckOutTime: activeRes?.actualCheckOutTime || activeRes?.actual_check_out_time || '',
        bookingSource: activeRes?.source || r.otaChannel || r.ota_channel || 'Direct',
        guestName: (isOccupied || isReserved)
          ? (activeRes?.guest || activeRes?.name || r.guest || (isReserved ? 'Reserved Guest' : 'In-House Guest'))
          : null,
        stayDates: (activeRes && (isOccupied || isReserved))
          ? `${activeRes.check_in || activeRes.checkIn || 'Today'} → ${activeRes.check_out || activeRes.checkOut || 'Tomorrow'}`
          : (upcomingReservation ? `${upcomingReservation.check_in || upcomingReservation.checkIn} → ${upcomingReservation.check_out || upcomingReservation.checkOut}` : null),
        tariff: Number(r.price || r.tariff || activeRes?.price || 2500),
        balanceDue: (activeRes && (isOccupied || isReserved)) ? Math.max(0, totalResAmt - paidResAmt) : 0
      };
    });
  }, [rooms, reservations, todayStr]);

  // Dynamic filter options
  const uniqueFloors = useMemo(() => {
    const set = new Set(enrichedRooms.map(r => r.floor).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [enrichedRooms]);

  const uniqueCategories = useMemo(() => {
    const set = new Set(enrichedRooms.map(r => r.category).filter(Boolean));
    return ['ALL', ...Array.from(set).sort(compareCategoryNames)];
  }, [enrichedRooms]);

  // Filtered rooms
  const filteredRooms = useMemo(() => {
    return enrichedRooms.filter(r => {
      // Floor filter
      if (selectedFloor !== 'ALL' && r.floor !== selectedFloor) return false;

      // Category filter
      if (selectedCategory !== 'ALL' && r.category !== selectedCategory) return false;

      // Status filter
      if (statusFilter !== 'ALL' && r.effectiveStatus !== statusFilter) return false;

      // Search query (matches room #, current/upcoming guest, phone, booking ID, category, driver)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesNum = r.roomNumber.toLowerCase().includes(q);
        const matchesGuest = r.guestName && r.guestName.toLowerCase().includes(q);
        const matchesUpcomingGuest = r.upcomingReservation?.guest && String(r.upcomingReservation.guest).toLowerCase().includes(q);
        const matchesPhone =
          String(r.activeReservation?.guestPhone || r.activeReservation?.guest_phone || '').toLowerCase().includes(q) ||
          String(r.upcomingReservation?.guestPhone || r.upcomingReservation?.guest_phone || '').toLowerCase().includes(q);
        const matchesId =
          String(r.activeReservation?.id || '').toLowerCase().includes(q) ||
          String(r.upcomingReservation?.id || '').toLowerCase().includes(q);
        const matchesDriver =
          String(r.activeReservation?.driverName || r.activeReservation?.driver_name || '').toLowerCase().includes(q) ||
          String(r.activeReservation?.driverPhone || r.activeReservation?.driver_phone || '').toLowerCase().includes(q);
        const matchesCat = r.category.toLowerCase().includes(q);
        if (!matchesNum && !matchesGuest && !matchesUpcomingGuest && !matchesPhone && !matchesId && !matchesDriver && !matchesCat) return false;
      }

      return true;
    });
  }, [enrichedRooms, selectedFloor, selectedCategory, statusFilter, searchQuery]);

  // Global Guest & Booking Search across ALL reservations in Overview (0 API calls)
  const matchingReservations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const statusWeight = (st) => {
      const u = String(st || '').toUpperCase();
      if (u === 'CHECKED_IN' || u === 'CHECKEDIN') return 1;
      if (u === 'CONFIRMED' || u === 'RESERVED' || u === 'PENDING') return 2;
      if (u === 'CHECKED_OUT' || u === 'CHECKEDOUT') return 3;
      return 4;
    };
    return (reservations || [])
      .filter(res => {
        const fields = [
          res.guest,
          res.guestPhone,
          res.guest_phone,
          res.guestEmail,
          res.guest_email,
          res.id,
          res.room_number,
          res.room,
          res.room_type,
          res.source,
          res.organisation,
          res.driverName,
          res.driver_name,
          res.driverPhone,
          res.driver_phone
        ];
        return fields.some(val => String(val || '').toLowerCase().includes(q));
      })
      .sort((a, b) => statusWeight(a.status) - statusWeight(b.status));
  }, [reservations, searchQuery]);

  // Group rooms by category (Standard -> Deluxe -> Executive -> others, natural room number order)
  const groupedRooms = useMemo(() => {
    const groups = {};
    filteredRooms.forEach(room => {
      const cat = room.category || 'Standard Room';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(room);
    });
    const sortedGroups = {};
    Object.keys(groups)
      .sort(compareCategoryNames)
      .forEach(cat => {
        sortedGroups[cat] = groups[cat].slice().sort(compareRoomNumbers);
      });
    return sortedGroups;
  }, [filteredRooms]);

  // Top KPI calculations
  const totalCount = enrichedRooms.length;
  const reservedCount = enrichedRooms.filter(r => r.effectiveStatus === 'RESERVED').length;
  const occupiedCount = enrichedRooms.filter(r => r.effectiveStatus === 'OCCUPIED').length;
  const vacantCount = enrichedRooms.filter(r => r.effectiveStatus === 'VACANT').length;
  const blockedCount = enrichedRooms.filter(r => r.effectiveStatus === 'BLOCKED').length;
  const dirtyCount = enrichedRooms.filter(r => r.effectiveStatus === 'DIRTY').length;

  const occupancyRate = totalCount > 0 ? Math.round(((occupiedCount + reservedCount) / totalCount) * 100) : 0;
  const totalRevenue = enrichedRooms
    .filter(r => r.effectiveStatus === 'OCCUPIED' || r.effectiveStatus === 'RESERVED')
    .reduce((sum, r) => {
      const activeAmt = r.activeReservation && !isCancelledReservation(r.activeReservation)
        ? Number(r.activeReservation.amount || r.activeReservation.total || 0)
        : 0;
      return sum + (activeAmt > 0 ? activeAmt : (Number(r.tariff) || 0));
    }, 0);

  // Toggle category accordion
  const toggleCategory = (cat) => {
    setCollapsedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));
  };

  // Quick Action Handler for Room
  const handleRoomAction = (room, action) => {
    setActionModalRoom(null);
    setModalRoom(room);
    setModalRes(room.activeReservation || room.upcomingReservation || null);

    switch (action) {
      case 'checkin':
        setModalRes(room.activeReservation || room.upcomingReservation || {
          id: room.booking_id || room.bookingId || `RES-${room.roomNumber}`,
          guest: room.guestName || 'Arriving Guest',
          room: `Room ${room.roomNumber}`,
          room_number: room.roomNumber,
          room_type: room.category,
          amount: room.tariff,
          paid: 0
        });
        setIsCheckInModalOpen(true);
        break;
      case 'shift':
        setIsShiftModalOpen(true);
        break;
      case 'extend':
        setIsExtendModalOpen(true);
        break;
      case 'balance':
        setIsQuickBalanceOpen(true);
        break;
      case 'guest360':
        setIsGuest360Open(true);
        break;
      case 'invoice':
        setFolioInitialTab('invoice');
        setIsFolioModalOpen(true);
        break;
      case 'folio':
        setFolioInitialTab('charges');
        setIsFolioModalOpen(true);
        break;
      case 'block':
        setIsBlockModalOpen(true);
        break;
      case 'clean':
        updateHousekeepingCleanliness(room.roomNumber, 'VACANT_READY');
        break;
      case 'dirty':
        updateHousekeepingCleanliness(room.roomNumber, 'DIRTY');
        break;
      case 'checkout':
        if (requestCheckout) {
          requestCheckout({
            room,
            reservation: room.activeReservation || reservations.find(r => r.id === (room.activeReservation?.id || room.booking_id)),
            balanceDue: room.balanceDue
          });
        } else {
          checkoutRoom(room.roomNumber, room.activeReservation?.id || room.booking_id);
        }
        break;
      case 'book':
        setIsCreateReservationModalOpen(true);
        break;
      case 'delete':
        requestDeleteRoom(room.id || room.roomNumber);
        break;
      case 'fnb':
        showNotification(`Digital Room Service Menu link copied for Room #${room.roomNumber}. Sent to guest via SMS/WhatsApp.`);
        break;
      case 'edit':
        openEditRoomModal(room);
        break;
      default:
        break;
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">

      {/* 1. Header Toolbar */}
      <div className="bg-white rounded-3xl p-5 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.05)] border border-slate-200/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center space-x-3">
            <h1 className="text-xl font-black text-slate-900 tracking-tight">Live Room Overview & Front Desk Matrix</h1>
            <span className="text-[11px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 rounded-full flex items-center space-x-1.5 shadow-xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>LIVE SYSTEM</span>
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {currentHotel?.name || 'Hotel'} Operational PMS • Real-time room status, reservation synchronization, and guest billing ledger
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Stay Overview Quick Jump */}
          <button
            onClick={() => navigateTo && navigateTo('stay-view-calendar')}
            className="px-4 py-2.5 rounded-2xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-xs font-bold shadow-xs flex items-center space-x-2 transition-all hover:scale-[1.02] cursor-pointer"
          >
            <Calendar className="w-4 h-4 text-sky-600" />
            <span>Stay Overview</span>
          </button>

          {/* New Reservation */}
          <button
            onClick={() => setIsCreateReservationModalOpen(true)}
            className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white text-xs font-bold shadow-md shadow-amber-600/20 flex items-center space-x-1.5 transition-all hover:scale-[1.02] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Reservation</span>
          </button>
        </div>
      </div>

      {/* 2. Top KPI Stat Counters (Modern Light 3D Theme Cards) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">

        {/* Total Rooms */}
        <div
          onClick={() => setStatusFilter('ALL')}
          className={`cursor-pointer bg-white rounded-3xl p-4 border transition-all duration-300 shadow-[0_10px_25px_-5px_rgba(0,0,0,0.04)] hover:-translate-y-1 hover:shadow-[0_15px_30px_-8px_rgba(0,0,0,0.08)] ${statusFilter === 'ALL' ? 'ring-2 ring-indigo-900 border-indigo-900' : 'border-slate-200/80 hover:border-slate-300'
            }`}
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[10px] font-black uppercase tracking-wider">Total Rooms</span>
            <BedDouble className="w-4 h-4 text-slate-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-slate-900 font-mono">{totalCount}</span>
            <span className="text-[11px] font-bold text-slate-500">{occupancyRate}% Booked</span>
          </div>
          <div className="mt-2 w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
            <div className="bg-indigo-600 h-full rounded-full" style={{ width: `${occupancyRate}%` }}></div>
          </div>
        </div>

        {/* Reserved Rooms (Awaiting Check-In) */}
        <div
          onClick={() => setStatusFilter('RESERVED')}
          className={`cursor-pointer bg-white rounded-3xl p-4 border transition-all duration-300 shadow-[0_10px_25px_-5px_rgba(139,92,246,0.08)] hover:-translate-y-1 hover:shadow-[0_15px_30px_-8px_rgba(139,92,246,0.15)] ${statusFilter === 'RESERVED' ? 'ring-2 ring-violet-600 border-violet-600' : 'border-violet-100 hover:border-violet-300'
            }`}
        >
          <div className="flex items-center justify-between text-violet-600">
            <span className="text-[10px] font-black uppercase tracking-wider">Reserved</span>
            <span className="w-2.5 h-2.5 rounded-full bg-violet-500 shadow-sm shadow-violet-500/50"></span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-violet-950 font-mono">{reservedCount}</span>
            <span className="text-[11px] font-bold text-violet-700">Arrival Due</span>
          </div>
          <p className="text-[10px] font-semibold text-slate-400 mt-2">Booked • Pending Check-In</p>
        </div>

        {/* Occupied Rooms (Checked-In / In-House) */}
        <div
          onClick={() => setStatusFilter('OCCUPIED')}
          className={`cursor-pointer bg-white rounded-3xl p-4 border transition-all duration-300 shadow-[0_10px_25px_-5px_rgba(99,102,241,0.08)] hover:-translate-y-1 hover:shadow-[0_15px_30px_-8px_rgba(99,102,241,0.15)] ${statusFilter === 'OCCUPIED' ? 'ring-2 ring-indigo-600 border-indigo-600' : 'border-indigo-100 hover:border-indigo-300'
            }`}
        >
          <div className="flex items-center justify-between text-indigo-500">
            <span className="text-[10px] font-black uppercase tracking-wider">Occupied</span>
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 shadow-sm shadow-indigo-500/50"></span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-indigo-900 font-mono">{occupiedCount}</span>
            <span className="text-[11px] font-bold text-indigo-600">In-House</span>
          </div>
          <p className="text-[10px] font-semibold text-slate-400 mt-2">₹{totalRevenue.toLocaleString('en-IN')} Day Revenue</p>
        </div>

        {/* Vacant Rooms (Soft Emerald Mint Glow) */}
        <div
          onClick={() => setStatusFilter('VACANT')}
          className={`cursor-pointer bg-white rounded-3xl p-4 border transition-all duration-300 shadow-[0_10px_25px_-5px_rgba(16,185,129,0.08)] hover:-translate-y-1 hover:shadow-[0_15px_30px_-8px_rgba(16,185,129,0.15)] ${statusFilter === 'VACANT' ? 'ring-2 ring-emerald-600 border-emerald-600' : 'border-emerald-100 hover:border-emerald-300'
            }`}
        >
          <div className="flex items-center justify-between text-emerald-600">
            <span className="text-[10px] font-black uppercase tracking-wider">Vacant Clean</span>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-sm shadow-emerald-500/50"></span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-emerald-900 font-mono">{vacantCount}</span>
            <span className="text-[11px] font-bold text-emerald-700">Ready</span>
          </div>
          <p className="text-[10px] font-semibold text-slate-400 mt-2">Available for Walk-ins</p>
        </div>

        {/* Dirty / Turnover (Soft Amber Honey Glow) */}
        <div
          onClick={() => setStatusFilter('DIRTY')}
          className={`cursor-pointer bg-white rounded-3xl p-4 border transition-all duration-300 shadow-[0_10px_25px_-5px_rgba(245,158,11,0.08)] hover:-translate-y-1 hover:shadow-[0_15px_30px_-8px_rgba(245,158,11,0.15)] ${statusFilter === 'DIRTY' ? 'ring-2 ring-amber-600 border-amber-600' : 'border-amber-100 hover:border-amber-300'
            }`}
        >
          <div className="flex items-center justify-between text-amber-600">
            <span className="text-[10px] font-black uppercase tracking-wider">Dirty Turnover</span>
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-sm shadow-amber-500/50"></span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-amber-900 font-mono">{dirtyCount}</span>
            <span className="text-[11px] font-bold text-amber-700">Needs Cleaning</span>
          </div>
          <p className="text-[10px] font-semibold text-slate-400 mt-2">Housekeeping Queue</p>
        </div>

        {/* Blocked / Maintenance (Soft Rose Crimson Glow) */}
        <div
          onClick={() => setStatusFilter('BLOCKED')}
          className={`cursor-pointer bg-white rounded-3xl p-4 border transition-all duration-300 shadow-[0_10px_25px_-5px_rgba(244,63,94,0.08)] hover:-translate-y-1 hover:shadow-[0_15px_30px_-8px_rgba(244,63,94,0.15)] ${statusFilter === 'BLOCKED' ? 'ring-2 ring-rose-600 border-rose-600' : 'border-rose-100 hover:border-rose-300'
            }`}
        >
          <div className="flex items-center justify-between text-rose-600">
            <span className="text-[10px] font-black uppercase tracking-wider">Out of Order</span>
            <Wrench className="w-3.5 h-3.5 text-rose-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-rose-900 font-mono">{blockedCount}</span>
            <span className="text-[11px] font-bold text-rose-700">Blocked</span>
          </div>
          <p className="text-[10px] font-semibold text-slate-400 mt-2">Under Maintenance</p>
        </div>

        {/* Expected Departures / Checkouts */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-[0_10px_25px_-5px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[10px] font-black uppercase tracking-wider">Due Checkouts</span>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-slate-900 font-mono">
              {enrichedRooms.filter(r => r.effectiveStatus === 'OCCUPIED').slice(0, 3).length}
            </span>
            <span className="text-[11px] font-bold text-slate-500">Departing</span>
          </div>
          <p className="text-[10px] font-semibold text-slate-400 mt-2">Pending Bill Settlement</p>
        </div>

      </div>

      {/* 3. Filter & Control Bar */}
      <div className="bg-white rounded-3xl p-4 shadow-[0_10px_25px_-5px_rgba(0,0,0,0.04)] border border-slate-200/80 flex flex-col md:flex-row md:items-center md:justify-between gap-3">

        {/* Left: Search input */}
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search guest name, phone, booking ID, room #, driver..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-8 py-2.5 rounded-2xl border border-slate-200 bg-slate-50/60 focus:bg-white text-xs font-medium text-slate-800 placeholder-slate-400 focus:ring-2 focus:ring-indigo-900/10 focus:border-indigo-900 outline-none transition-all"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
            >
              ✕
            </button>
          )}
        </div>

        {/* Right: Floor Selector, Category Selector, Density Toggle */}
        <div className="flex flex-wrap items-center gap-2">

          {/* Floor selector */}
          <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-200 rounded-2xl px-3 py-1.5 text-xs">
            <span className="text-slate-400 font-bold text-[10px] uppercase">Floor:</span>
            <select
              value={selectedFloor}
              onChange={(e) => setSelectedFloor(e.target.value)}
              className="bg-transparent font-bold text-slate-800 outline-none cursor-pointer text-xs"
            >
              {uniqueFloors.map(fl => (
                <option key={fl} value={fl}>{fl === 'ALL' ? 'All Floors' : fl}</option>
              ))}
            </select>
          </div>

          {/* Category selector */}
          <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-200 rounded-2xl px-3 py-1.5 text-xs">
            <span className="text-slate-400 font-bold text-[10px] uppercase">Category:</span>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="bg-transparent font-bold text-slate-800 outline-none cursor-pointer text-xs max-w-[150px] truncate"
            >
              {uniqueCategories.map(cat => (
                <option key={cat} value={cat}>{cat === 'ALL' ? 'All Categories' : cat}</option>
              ))}
            </select>
          </div>

          {/* Density Switcher */}
          <div className="flex items-center bg-slate-100 p-1 rounded-2xl border border-slate-200">
            <button
              onClick={() => setViewDensity('3D')}
              title="3D Card View"
              className={`p-1.5 rounded-xl transition-all ${viewDensity === '3D' ? 'bg-white text-indigo-900 shadow-xs' : 'text-slate-400 hover:text-slate-700'
                }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewDensity('COMPACT')}
              title="Compact Matrix View"
              className={`p-1.5 rounded-xl transition-all ${viewDensity === 'COMPACT' ? 'bg-white text-indigo-900 shadow-xs' : 'text-slate-400 hover:text-slate-700'
                }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>

          {/* Reset Filters button if active */}
          {(statusFilter !== 'ALL' || selectedFloor !== 'ALL' || selectedCategory !== 'ALL' || searchQuery) && (
            <button
              onClick={() => {
                setStatusFilter('ALL');
                setSelectedFloor('ALL');
                setSelectedCategory('ALL');
                setSearchQuery('');
              }}
              className="px-3 py-1.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold transition-all"
            >
              Reset Filters
            </button>
          )}

        </div>
      </div>

      {/* 3b. Live Guest Search Results across All Reservations (0 API calls) */}
      {searchQuery.trim() && (
        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-indigo-200/80 shadow-[0_10px_25px_-5px_rgba(79,70,229,0.08)] space-y-3 animate-in fade-in duration-150">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                <User className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">
                  Matching Guests &amp; Bookings ({matchingReservations.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Instant search across in-house, upcoming, and checked-out guests for &ldquo;{searchQuery.trim()}&rdquo;
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
            >
              Clear Search
            </button>
          </div>

          {matchingReservations.length === 0 ? (
            <div className="text-xs text-slate-500 bg-slate-50 rounded-2xl p-4 border border-slate-100">
              No guest bookings matched &ldquo;{searchQuery.trim()}&rdquo;. Check room cards below or try a phone number or booking ID.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
              {matchingReservations.slice(0, 12).map(res => {
                const stUpper = String(res.status || 'CONFIRMED').toUpperCase();
                const isCheckedOut = isCheckedOutStatus(stUpper);
                const isCancelled = isCancelledReservation(res);
                const isCheckedIn = stUpper === 'CHECKED_IN' || stUpper === 'CHECKEDIN';
                const isBookingCom = isBookingComSource(res);
                const roomNum = String(res.room_number || String(res.room || '').replace(/Room\s*/i, '') || 'Unassigned');
                const matchedRoom = enrichedRooms.find(rm => String(rm.roomNumber) === roomNum);
                const driverPhone = res.driverPhone || res.driver_phone || '';
                const driverName = res.driverName || res.driver_name || '';
                const gSum = summarizeBookingGroup(res, reservations);
                const driverWaUrl = driverPhone
                  ? buildDriverWhatsAppUrl({
                      driverName,
                      driverPhone,
                      guestName: res.guest,
                      guestPhone: res.guestPhone || res.guest_phone,
                      roomNumber: roomNum,
                      hotelName: currentHotel?.name || 'Hotel',
                      hotelAddress: currentHotel?.address || '',
                      hotelPhone: currentHotel?.mobile || '',
                      checkIn: res.checkIn || res.check_in,
                      checkOut: res.checkOut || res.check_out
                    })
                  : '';

                return (
                  <div
                    key={res.id}
                    className="rounded-2xl border border-slate-200 hover:border-indigo-300 bg-slate-50/60 hover:bg-white p-3 transition flex flex-col justify-between gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center flex-wrap gap-1.5">
                          <span className="font-black text-sm text-slate-900 truncate">{res.guest || 'Guest'}</span>
                          <span className={`text-[9.5px] font-black uppercase px-2 py-0.5 rounded-full border ${
                            isCheckedIn
                              ? 'bg-indigo-100 text-indigo-800 border-indigo-200'
                              : isCheckedOut
                                ? 'bg-slate-200 text-slate-700 border-slate-300'
                                : isCancelled
                                  ? 'bg-rose-100 text-rose-700 border-rose-200'
                                  : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                          }`}>
                            {stUpper.replace('_', ' ')}
                          </span>
                          {isBookingCom && (
                            <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                              Booking.com
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <span className="font-mono font-bold text-slate-800">Room #{roomNum}</span>
                          {gSum.isMultiRoom && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9.5px] font-black">
                              {gSum.totalRooms} Rooms ({gSum.roomNumbersLabel})
                            </span>
                          )}
                          <span>•</span>
                          <span>{String(res.checkIn || res.check_in || '').slice(0, 10)} → {String(res.checkOut || res.check_out || '').slice(0, 10)}</span>
                          <span>•</span>
                          <span className="font-mono text-slate-500">#{res.id}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          {(res.guestPhone || res.guest_phone) && (
                            <span className="flex items-center gap-1 font-mono">
                              <Phone className="w-3 h-3 text-slate-400" />
                              {res.guestPhone || res.guest_phone}
                            </span>
                          )}
                          <span className="font-bold text-slate-700">
                            ₹{Number(res.amount || 0).toLocaleString('en-IN')}
                            {gSum.isMultiRoom ? ` (Full Booking: ₹${gSum.totalAmount.toLocaleString('en-IN')})` : ''}
                          </span>
                          {driverName && (
                            <span className="text-emerald-700 font-semibold">Driver: {driverName}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/70">
                      <button
                        type="button"
                        onClick={() => openReservationDetails && openReservationDetails(res)}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition cursor-pointer"
                      >
                        Full Profile
                      </button>

                      {!isCheckedIn && !isCheckedOut && !isCancelled && (
                        <button
                          type="button"
                          onClick={() => {
                            setModalRoom(matchedRoom || { roomNumber: roomNum, category: res.room_type, tariff: res.amount });
                            setModalRes(res);
                            setIsCheckInModalOpen(true);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition cursor-pointer"
                        >
                          Check In
                        </button>
                      )}

                      {isCheckedOut && revertCheckoutReservation && (
                        <button
                          type="button"
                          onClick={() => revertCheckoutReservation(res.id)}
                          className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Revert Checkout</span>
                        </button>
                      )}

                      {!isBookingCom && !isCancelled && settleReservation && (
                        <button
                          type="button"
                          onClick={() => settleReservation(res.id, { settle: res.payment !== 'PAID', paymentMode: res.paymentMode || 'UPI' })}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                            res.payment === 'PAID'
                              ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
                              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                          }`}
                        >
                          {res.payment === 'PAID' ? 'Revert Settle' : 'Settle'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setModalRoom(matchedRoom || { roomNumber: roomNum, category: res.room_type, tariff: res.amount, guestName: res.guest });
                          setModalRes(res);
                          setFolioInitialTab('charges');
                          setIsFolioModalOpen(true);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-bold transition cursor-pointer"
                      >
                        Folio
                      </button>

                      {driverWaUrl && (
                        <a
                          href={driverWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 transition"
                          title={`WhatsApp Driver ${driverName || driverPhone}`}
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>WA Driver</span>
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4. Room Categories & 3D Cards */}
      <div className="space-y-6">
        {Object.keys(groupedRooms).length === 0 ? (
          <div className="bg-white rounded-3xl p-12 text-center border border-slate-200 shadow-xs space-y-3">
            <BedDouble className="w-12 h-12 text-slate-300 mx-auto" />
            <h3 className="text-base font-bold text-slate-800">No rooms match your filter criteria</h3>
            <p className="text-xs text-slate-500">Try adjusting your search terms or filter selection.</p>
            <button
              onClick={() => {
                setStatusFilter('ALL');
                setSelectedFloor('ALL');
                setSelectedCategory('ALL');
                setSearchQuery('');
              }}
              className="px-4 py-2 rounded-xl bg-indigo-900 text-white font-bold text-xs"
            >
              Show All Rooms
            </button>
          </div>
        ) : (
          Object.entries(groupedRooms).map(([category, roomsList]) => {
            const isCollapsed = collapsedCategories[category];
            const catOccupied = roomsList.filter(r => r.effectiveStatus === 'OCCUPIED').length;
            const catReserved = roomsList.filter(r => r.effectiveStatus === 'RESERVED').length;
            const catTotal = roomsList.length;

            return (
              <div key={category} className="space-y-3">
                {/* Category Accordion Header */}
                <div
                  onClick={() => toggleCategory(category)}
                  className="cursor-pointer bg-white/80 hover:bg-white rounded-2xl px-5 py-3 border border-slate-200/80 shadow-[0_4px_12px_rgba(0,0,0,0.02)] flex items-center justify-between transition-all"
                >
                  <div className="flex items-center space-x-3">
                    <div className="w-2.5 h-2.5 rounded-full bg-[#b4832c]"></div>
                    <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">{category}</h3>
                    <span className="text-xs font-bold text-slate-400">
                      ({catTotal} Room{catTotal > 1 ? 's' : ''})
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
                      {catReserved > 0 ? `${catReserved} Reserved • ` : ''}{catOccupied} Occupied • {Math.max(0, catTotal - catOccupied - catReserved)} Available
                    </span>
                  </div>

                  <div className="flex items-center space-x-2 text-slate-400">
                    <span className="text-xs font-bold">{isCollapsed ? 'Expand' : 'Collapse'}</span>
                    {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                  </div>
                </div>

                {/* Rooms Grid */}
                {!isCollapsed && (
                  <div className={
                    viewDensity === '3D'
                      ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4'
                      : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-2.5'
                  }>
                    {roomsList.map(room => {
                      const isOccupied = room.effectiveStatus === 'OCCUPIED';
                      const isReserved = room.effectiveStatus === 'RESERVED';
                      const isVacant = room.effectiveStatus === 'VACANT';
                      const isDirty = room.effectiveStatus === 'DIRTY';
                      const isBlocked = room.effectiveStatus === 'BLOCKED';

                      if (viewDensity === 'COMPACT') {
                        // Compact matrix box
                        return (
                          <div
                            key={room.roomNumber}
                            onClick={() => setActionModalRoom(room)}
                            className={`cursor-pointer rounded-2xl p-3 border transition-all text-center relative overflow-hidden group shadow-xs hover:shadow-md hover:-translate-y-0.5 ${isReserved
                              ? 'bg-violet-50/70 border-violet-200 text-violet-950'
                              : isOccupied
                                ? 'bg-indigo-50/60 border-indigo-200 text-indigo-950'
                                : isVacant
                                  ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                                  : isDirty
                                    ? 'bg-amber-50/60 border-amber-200 text-amber-950'
                                    : 'bg-rose-50/60 border-rose-200 text-rose-950'
                              }`}
                          >
                            <p className="font-black text-lg font-mono">#{room.roomNumber}</p>
                            <p className="text-[10px] font-bold uppercase truncate mt-0.5">
                              {isReserved ? `Res: ${room.guestName || 'Guest'}` : isOccupied ? room.guestName || 'Occupied' : isVacant ? 'Available' : isDirty ? 'Dirty' : 'Blocked'}
                            </p>
                          </div>
                        );
                      }

                      // Modern 3D Room Card View
                      return (
                        <div
                          key={room.roomNumber}
                          className={`group relative bg-white rounded-3xl border transition-all duration-300 flex flex-col justify-between overflow-hidden shadow-[0_10px_25px_-5px_rgba(0,0,0,0.06),0_8px_10px_-6px_rgba(0,0,0,0.04)] hover:-translate-y-1.5 hover:shadow-[0_20px_35px_-8px_rgba(0,0,0,0.12),0_10px_10px_-5px_rgba(0,0,0,0.04)] ${isReserved
                            ? 'border-violet-200 hover:border-violet-400'
                            : isOccupied
                              ? 'border-indigo-100 hover:border-indigo-300'
                              : isVacant
                                ? 'border-emerald-100 hover:border-emerald-300'
                                : isDirty
                                  ? 'border-amber-100 hover:border-amber-300'
                                  : 'border-rose-100 hover:border-rose-300'
                            }`}
                        >
                          {/* Top 3D Embossed Bar */}
                          <div className={`p-4 border-b flex items-center justify-between ${isReserved
                            ? 'bg-gradient-to-r from-violet-50/95 to-purple-50/70 border-violet-200/70'
                            : isOccupied
                              ? 'bg-gradient-to-r from-indigo-50/90 to-purple-50/50 border-indigo-100/70'
                              : isVacant
                                ? 'bg-gradient-to-r from-emerald-50/90 to-teal-50/50 border-emerald-100/70'
                                : isDirty
                                  ? 'bg-gradient-to-r from-amber-50/90 to-orange-50/50 border-amber-100/70'
                                  : 'bg-gradient-to-r from-rose-50/90 to-red-50/50 border-rose-100/70'
                            }`}>
                            <div className="flex items-center space-x-2">
                              {/* 3D Room Number Badge */}
                              <div className="w-10 h-10 rounded-2xl bg-white shadow-[0_4px_10px_rgba(0,0,0,0.06)] border border-slate-200/90 flex items-center justify-center font-black text-slate-900 font-mono text-base">
                                {room.roomNumber}
                              </div>
                              <div>
                                <span className="text-[10px] font-bold text-slate-400 block uppercase leading-none">
                                  {room.floor}
                                </span>
                                <span className={`text-[10px] font-black uppercase tracking-wider mt-0.5 inline-block px-1.5 py-0.2 rounded-md ${isReserved
                                  ? 'text-violet-800 bg-violet-100/90'
                                  : isOccupied
                                    ? 'text-indigo-800 bg-indigo-100/70'
                                    : isVacant
                                      ? 'text-emerald-800 bg-emerald-100/70'
                                      : isDirty
                                        ? 'text-amber-800 bg-amber-100/70'
                                        : 'text-rose-800 bg-rose-100/70'
                                  }`}>
                                  {isReserved ? 'Reserved' : isOccupied ? 'Occupied' : isVacant ? 'Ready' : isDirty ? 'Dirty' : 'Blocked'}
                                </span>
                              </div>
                            </div>

                            {/* 3-Dot Quick Action Modal Button */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setActionModalRoom(room);
                              }}
                              className="w-8 h-8 rounded-full bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 border border-slate-200/80 flex items-center justify-center shadow-xs transition-colors"
                              title="Room Operations & Actions"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                          </div>

                          {/* Middle Card Details */}
                          <div className="p-4 space-y-3 flex-1">
                            {isReserved ? (
                              <div className="space-y-2">
                                <div>
                                  <p className="text-xs font-black text-violet-950 leading-snug truncate max-w-[175px]">
                                    {room.guestName}
                                  </p>
                                  <p className="text-[11px] text-slate-500 flex items-center space-x-1 mt-0.5">
                                    <Calendar className="w-3 h-3 text-violet-500 shrink-0" />
                                    <span>{room.stayDates || 'Booked Stay'}</span>
                                  </p>
                                  <p className="text-[10px] font-bold text-violet-700 mt-1 truncate">
                                    Awaiting Check-In • {room.bookingSource}
                                  </p>
                                  {room.groupSummary?.isMultiRoom && (
                                    <span className="mt-1 inline-block text-[9.5px] font-black px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                      {room.groupSummary.totalRooms} Rooms ({room.groupSummary.roomNumbersLabel}) • ₹{room.groupSummary.totalAmount.toLocaleString('en-IN')}
                                    </span>
                                  )}
                                </div>

                                <div className="pt-1 flex items-center justify-between text-xs">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase">Tariff:</span>
                                  <span className="font-mono font-bold text-slate-800">₹{room.tariff.toLocaleString('en-IN')}/n</span>
                                </div>

                                <div className="flex items-center justify-between text-xs bg-violet-50/80 p-2 rounded-xl border border-violet-100">
                                  <span className="text-[10px] font-bold text-violet-700 uppercase">Status:</span>
                                  <span className="font-bold text-[11px] text-violet-900">
                                    Awaiting Arrival
                                  </span>
                                </div>
                              </div>
                            ) : isOccupied ? (
                              <div className="space-y-2">
                                <div className="flex items-start justify-between">
                                  <div>
                                    <p className="text-xs font-black text-slate-900 leading-snug truncate max-w-[170px]">
                                      {room.guestName}
                                    </p>
                                    <p className="text-[11px] text-slate-500 flex items-center space-x-1 mt-0.5">
                                      <Calendar className="w-3 h-3 text-slate-400" />
                                      <span>{room.stayDates || 'In-House'}</span>
                                    </p>
                                    {room.actualCheckInTime && (
                                      <p className="text-[10px] font-semibold text-emerald-700 flex items-center space-x-1 mt-1">
                                        <Clock className="w-3 h-3 text-emerald-600 shrink-0" />
                                        <span>In: {formatRoomTimestamp(room.actualCheckInTime)}</span>
                                      </p>
                                    )}
                                    {room.groupSummary?.isMultiRoom && (
                                      <span className="mt-1 inline-block text-[9.5px] font-black px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                        {room.groupSummary.totalRooms} Rooms ({room.groupSummary.roomNumbersLabel}) • ₹{room.groupSummary.totalAmount.toLocaleString('en-IN')}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="pt-1 flex items-center justify-between text-xs">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase">Tariff:</span>
                                  <span className="font-mono font-bold text-slate-800">₹{room.tariff.toLocaleString('en-IN')}/n</span>
                                </div>
                              </div>
                            ) : isVacant ? (
                              <div className="space-y-2 py-1">
                                <div>
                                  <p className="text-xs font-bold text-emerald-800">Vacant & Inspected</p>
                                  <p className="text-[11px] text-slate-500">
                                    {room.upcomingReservation
                                      ? `Upcoming: ${room.upcomingReservation.guest} (${room.upcomingReservation.check_in || room.upcomingReservation.checkIn})`
                                      : 'Ready for check-in'}
                                  </p>
                                </div>
                                <div className="bg-emerald-50/70 border border-emerald-100 p-2.5 rounded-xl">
                                  <span className="text-[10px] font-bold text-emerald-800 uppercase block">Daily Tariff</span>
                                  <span className="text-sm font-black text-emerald-950 font-mono mt-0.5 block">
                                    ₹{room.tariff.toLocaleString('en-IN')} <span className="text-[10px] font-normal text-slate-500">/ night</span>
                                  </span>
                                </div>
                              </div>
                            ) : isDirty ? (
                              <div className="space-y-2 py-1">
                                <div>
                                  <p className="text-xs font-bold text-amber-800">Turnover Required</p>
                                  <p className="text-[11px] text-slate-500">Guest checked out</p>
                                </div>
                                <div className="bg-amber-50/70 border border-amber-100 p-2.5 rounded-xl">
                                  <span className="text-[10px] font-bold text-amber-800 uppercase block">Housekeeping</span>
                                  <span className="text-xs font-bold text-amber-950 mt-0.5 block">
                                    Linen replacement & sanitize
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-2 py-1">
                                <div>
                                  <p className="text-xs font-bold text-rose-800">Under Maintenance</p>
                                  <p className="text-[11px] text-slate-500">Room blocked</p>
                                </div>
                                <div className="bg-rose-50/70 border border-rose-100 p-2.5 rounded-xl">
                                  <span className="text-[10px] font-bold text-rose-800 uppercase block">Reason</span>
                                  <span className="text-xs font-bold text-rose-950 mt-0.5 block truncate">
                                    {room.housekeeping || 'HVAC / Maintenance'}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Bottom Action Footer Button */}
                          <div className="p-3 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between">
                            {isReserved ? (
                              <div className="w-full flex space-x-1.5">
                                <button
                                  onClick={() => handleRoomAction(room, 'checkin')}
                                  className="flex-1 py-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-700 hover:from-violet-700 hover:to-indigo-800 text-white text-[11px] font-bold transition-all shadow-xs flex items-center justify-center space-x-1"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Check In</span>
                                </button>
                                <button
                                  onClick={() => handleRoomAction(room, 'invoice')}
                                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold transition-all flex items-center space-x-1"
                                  title="Open Booking Invoice"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>Invoice</span>
                                </button>
                              </div>
                            ) : isOccupied ? (
                              <div className="w-full flex space-x-1.5">
                                <button
                                  onClick={() => handleRoomAction(room, 'invoice')}
                                  className="flex-1 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-indigo-50 hover:text-indigo-900 text-slate-700 text-[11px] font-bold transition-all shadow-xs flex items-center justify-center space-x-1"
                                >
                                  <Receipt className="w-3 h-3 text-indigo-600" />
                                  <span>Folio / Invoice</span>
                                </button>
                                <button
                                  onClick={() => handleRoomAction(room, 'checkout')}
                                  className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold transition-all"
                                >
                                  Checkout
                                </button>
                              </div>
                            ) : isVacant ? (
                              <button
                                onClick={() => handleRoomAction(room, 'book')}
                                className="w-full py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white text-[11px] font-bold transition-all shadow-xs flex items-center justify-center space-x-1"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Book Room</span>
                              </button>
                            ) : isDirty ? (
                              <button
                                onClick={() => handleRoomAction(room, 'clean')}
                                className="w-full py-1.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white text-[11px] font-bold transition-all shadow-xs flex items-center justify-center space-x-1"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Mark Clean</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => handleRoomAction(room, 'block')}
                                className="w-full py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-bold transition-all shadow-xs flex items-center justify-center space-x-1"
                              >
                                <Wrench className="w-3.5 h-3.5 text-rose-300" />
                                <span>Unblock Room</span>
                              </button>
                            )}
                          </div>

                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Today At A Glance Revenue & Yield Overview Card */}
      <TodayGlanceRevenueCard enrichedRooms={enrichedRooms} />

      {/* Month-Wise & Date-Wise Revenue Breakdown (Excl. Cancelled + Separate Cancelled Log) */}
      <MonthlyRevenueBreakdownCard
        reservations={reservations}
        title="Dashboard Month-Wise Revenue & Cancelled Bookings"
        subtitle="Filter income by Month or Custom Dates • Revenue strictly reflects active/successful bookings with Cancelled tracked separately"
      />

      {/* 5. Modals Mounted Dynamically */}
      <RoomActionsModal
        isOpen={!!actionModalRoom}
        onClose={() => setActionModalRoom(null)}
        room={actionModalRoom}
        onAction={handleRoomAction}
      />

      <ShiftRoomModal
        isOpen={isShiftModalOpen}
        onClose={() => setIsShiftModalOpen(false)}
        sourceRoom={modalRoom}
      />

      <ExtendStayModal
        isOpen={isExtendModalOpen}
        onClose={() => setIsExtendModalOpen(false)}
        room={modalRoom}
        reservation={modalRes}
      />

      <QuickBalanceModal
        isOpen={isQuickBalanceOpen}
        onClose={() => setIsQuickBalanceOpen(false)}
        room={modalRoom}
        reservation={modalRes}
        onOpenFullFolio={(rm, res) => {
          setModalRoom(rm);
          setModalRes(res);
          setIsFolioModalOpen(true);
        }}
      />

      <Guest360Modal
        isOpen={isGuest360Open}
        onClose={() => setIsGuest360Open(false)}
        room={modalRoom}
        reservation={modalRes}
      />

      <FolioBillingModal
        isOpen={isFolioModalOpen}
        onClose={() => setIsFolioModalOpen(false)}
        room={modalRoom}
        reservation={modalRes}
        initialTab={folioInitialTab}
      />

      <CheckInModal
        isOpen={isCheckInModalOpen}
        onClose={() => setIsCheckInModalOpen(false)}
        reservation={modalRes}
      />

      <BlockRoomModal
        isOpen={isBlockModalOpen}
        onClose={() => setIsBlockModalOpen(false)}
        room={modalRoom}
      />

    </div>
  );
}
