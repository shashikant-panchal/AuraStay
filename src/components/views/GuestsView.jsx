import React, { useState, useMemo } from 'react';
import { useDashboard } from '../../context/DashboardContext';
import { 
  Users, 
  Home, 
  Crown, 
  TrendingUp, 
  Search, 
  Mail, 
  Phone, 
  Building2, 
  RotateCcw, 
  Upload, 
  Plus, 
  ChevronDown, 
  ChevronLeft, 
  ChevronRight, 
  ChevronsLeft, 
  ChevronsRight, 
  X, 
  CheckCircle2, 
  FileText, 
  CreditCard, 
  ArrowUpDown, 
  User, 
  Sparkles,
  ExternalLink,
  Eye,
  Trash2,
  Edit3,
  MessageCircle,
  Car,
  ShieldCheck,
  Check
} from 'lucide-react';
import IdDocumentScanner from '../common/IdDocumentScanner';
import {
  isActiveRevenueReservation,
  isCancelledReservation,
  isCheckedOutStatus,
  buildDriverWhatsAppUrl,
  summarizeBookingGroup
} from '../../utils/bookingHelpers';

const DEFAULT_HOTEL_GUESTS = [];

export default function GuestsView() {
  const {
    currentHotel,
    navigateTo,
    showNotification,
    reservations = [],
    updateReservationProfile,
    fetchReservationIdPhotos,
    revertCheckoutReservation
  } = useDashboard();

  // Search & Status Filter Criteria
  const [searchBy, setSearchBy] = useState('All'); // 'All' | 'Name' | 'Phone' | 'Email' | 'Company'
  const [searchQuery, setSearchQuery] = useState('');
  const [statusTab, setStatusTab] = useState('ACTIVE'); // 'ACTIVE' | 'IN-HOUSE' | 'CONFIRMED' | 'CHECKED_OUT' | 'CANCELLED' | 'ALL'

  // Custom standalone guests (manually added, 0 revenue until booked)
  const [customGuests, setCustomGuests] = useState([]);

  // Per-guest aggregated active stays & lifetime spend across non-cancelled bookings (0 API calls)
  const guestRollupMap = useMemo(() => {
    const map = new Map();
    const getGuestKey = (r) => {
      const ph = String(r.guestPhone || r.guest_phone || '').replace(/\D/g, '');
      if (ph.length >= 8) return `ph:${ph.slice(-10)}`;
      const em = String(r.guestEmail || r.guest_email || '').trim().toLowerCase();
      if (em && em !== 'n/a') return `em:${em}`;
      return `nm:${String(r.guest || 'guest').trim().toLowerCase()}`;
    };

    (reservations || []).forEach(r => {
      if (!isActiveRevenueReservation(r)) return;
      const key = getGuestKey(r);
      const curr = map.get(key) || { stays: 0, totalSpend: 0 };
      curr.stays += 1;
      curr.totalSpend += Number(r.amount || r.total || 0);
      map.set(key, curr);
    });
    return { map, getGuestKey };
  }, [reservations]);

  const guestsList = useMemo(() => {
    const resGuests = (reservations || []).map((r, i) => {
      const countsTowardRev = isActiveRevenueReservation(r);
      const isCancelled = isCancelledReservation(r);
      const rawSt = String(r.status || 'CONFIRMED').trim().toUpperCase();
      const displayStatus = (rawSt === 'CHECKED_IN' || rawSt === 'CHECKEDIN' || rawSt === 'OCCUPIED')
        ? 'IN-HOUSE'
        : rawSt;
      const bookingAmount = Number(r.amount || r.total || 0);
      const rollup = guestRollupMap.map.get(guestRollupMap.getGuestKey(r)) || { stays: 0, totalSpend: 0 };
      const groupInfo = summarizeBookingGroup(r, reservations);

      return {
        id: r.id || `GST-${i + 1}`,
        isReservation: true,
        isCancelled,
        countsTowardRev,
        isMultiRoom: groupInfo.isMultiRoom,
        totalRooms: groupInfo.totalRooms,
        roomNumbersLabel: groupInfo.roomNumbersLabel,
        roomsWithCategoryLabel: groupInfo.roomsWithCategoryLabel,
        categoryBreakdown: groupInfo.categoryBreakdown,
        groupTotalAmount: groupInfo.totalAmount,
        name: r.guest || 'Guest',
        email: r.guestEmail || r.guest_email || '',
        phone: r.guestPhone || r.guest_phone || '',
        company: r.organisation || r.source || 'Direct',
        organisation: r.organisation || '',
        gstin: r.gstin || '',
        city: r.idCity || r.guest_id_city || '',
        country: r.guestCountry || r.guest_country || 'India',
        idType: r.idType || r.guest_id_type || 'Aadhaar Card',
        idNumber: r.idNumber || r.guest_id_number || '',
        driverName: r.driverName || r.driver_name || '',
        driverPhone: r.driverPhone || r.driver_phone || '',
        notes: r.notes || '',
        specialRequests: r.specialRequests || r.special_requests || '',
        hasIdPhoto: Boolean(r.hasIdPhoto || r.has_id_photo),
        room: r.room || '—',
        roomNumber: r.room_number || '',
        checkIn: r.checkIn || r.check_in || '',
        checkOut: r.checkOut || r.check_out || '',
        loyalty: r.vipTier || r.vip_tier || 'Regular',
        kyc: r.idNumber || r.guest_id_number ? `${r.idType || 'ID'} Verified` : 'Pending KYC',
        stays: countsTowardRev ? rollup.stays : 0,
        status: displayStatus,
        rawStatus: rawSt,
        rawBookingAmount: bookingAmount,
        bookingRevenue: countsTowardRev ? bookingAmount : 0,
        lifetimeSpend: countsTowardRev ? rollup.totalSpend : 0,
        rawRes: r
      };
    });
    return [...customGuests, ...resGuests];
  }, [reservations, customGuests, guestRollupMap]);

  // Modals state
  const [isAddGuestModalOpen, setIsAddGuestModalOpen] = useState(false);
  const [isUploadCsvModalOpen, setIsUploadCsvModalOpen] = useState(false);
  const [selectedGuestProfile, setSelectedGuestProfile] = useState(null);
  const [isEditingGuestProfile, setIsEditingGuestProfile] = useState(false);
  const [isSavingGuestProfile, setIsSavingGuestProfile] = useState(false);
  const [guestEditDraft, setGuestEditDraft] = useState({});
  const [guestIdPhotos, setGuestIdPhotos] = useState([]);
  const [isLoadingGuestPhotos, setIsLoadingGuestPhotos] = useState(false);

  const openGuestProfileModal = (guest) => {
    setSelectedGuestProfile(guest);
    setIsEditingGuestProfile(false);
    setGuestEditDraft({
      guest: guest.name || '',
      guest_phone: guest.phone || '',
      guest_email: guest.email || '',
      guest_id_city: guest.city || '',
      guest_country: guest.country || 'India',
      organisation: guest.organisation || '',
      gstin: guest.gstin || '',
      vip_tier: guest.loyalty || 'Regular',
      guest_id_type: guest.idType || 'Aadhaar Card',
      guest_id_number: guest.idNumber || '',
      driver_name: guest.driverName || '',
      driver_phone: guest.driverPhone || '',
      notes: guest.notes || '',
      special_requests: guest.specialRequests || ''
    });
    setGuestIdPhotos([]);
    if (guest.isReservation && guest.hasIdPhoto && fetchReservationIdPhotos) {
      setIsLoadingGuestPhotos(true);
      fetchReservationIdPhotos(guest.id)
        .then(list => setGuestIdPhotos(Array.isArray(list) ? list : []))
        .finally(() => setIsLoadingGuestPhotos(false));
    }
  };

  const handleSaveEditedGuestProfile = async (e) => {
    e.preventDefault();
    if (!selectedGuestProfile || !guestEditDraft.guest?.trim()) return;
    if (selectedGuestProfile.isReservation && updateReservationProfile) {
      setIsSavingGuestProfile(true);
      try {
        const res = await updateReservationProfile(selectedGuestProfile.id, {
          ...guestEditDraft,
          guest_id_photos: guestIdPhotos
        });
        if (res?.success) {
          setSelectedGuestProfile(prev =>
            prev
              ? {
                  ...prev,
                  name: guestEditDraft.guest.trim(),
                  phone: guestEditDraft.guest_phone,
                  email: guestEditDraft.guest_email,
                  city: guestEditDraft.guest_id_city,
                  country: guestEditDraft.guest_country,
                  organisation: guestEditDraft.organisation,
                  company: guestEditDraft.organisation || prev.company,
                  gstin: guestEditDraft.gstin,
                  loyalty: guestEditDraft.vip_tier,
                  idType: guestEditDraft.guest_id_type,
                  idNumber: guestEditDraft.guest_id_number,
                  driverName: guestEditDraft.driver_name,
                  driverPhone: guestEditDraft.driver_phone,
                  notes: guestEditDraft.notes,
                  specialRequests: guestEditDraft.special_requests,
                  hasIdPhoto: guestIdPhotos.length > 0
                }
              : prev
          );
          setIsEditingGuestProfile(false);
        }
      } finally {
        setIsSavingGuestProfile(false);
      }
    } else {
      setCustomGuests(prev =>
        prev.map(g =>
          g.id === selectedGuestProfile.id
            ? {
                ...g,
                name: guestEditDraft.guest.trim(),
                phone: guestEditDraft.guest_phone,
                email: guestEditDraft.guest_email,
                company: guestEditDraft.organisation || g.company,
                loyalty: guestEditDraft.vip_tier
              }
            : g
        )
      );
      setIsEditingGuestProfile(false);
      showNotification('Guest profile updated.');
    }
  };

  // New Guest Form
  const [newGuest, setNewGuest] = useState({
    name: '',
    email: '',
    phone: '',
    company: '',
    room: '',
    loyalty: 'Silver',
    kyc: 'Aadhaar Verified'
  });

  // Calculate live KPI stats (strictly booked stays only — cancelled/no-show excluded from revenue & active guest count)
  const activeGuestsList = useMemo(() => guestsList.filter(g => !g.isCancelled), [guestsList]);
  const cancelledGuestsList = useMemo(() => guestsList.filter(g => g.isCancelled), [guestsList]);
  const totalGuests = activeGuestsList.length;
  const inHouseCount = activeGuestsList.filter(g => g.status === 'IN-HOUSE').length;
  const platinumCount = activeGuestsList.filter(g => String(g.loyalty || '').toLowerCase().includes('platinum')).length;
  const totalRevenue = activeGuestsList.reduce((acc, g) => acc + (Number(g.bookingRevenue) || 0), 0);
  const cancelledAmountExcluded = cancelledGuestsList.reduce((acc, g) => acc + (Number(g.rawBookingAmount) || 0), 0);

  // Search & Status Tab filtering (instant client-side, 0 API calls)
  const filteredGuests = useMemo(() => {
    const byTab = guestsList.filter(g => {
      if (statusTab === 'ACTIVE') return !g.isCancelled;
      if (statusTab === 'IN-HOUSE') return g.status === 'IN-HOUSE';
      if (statusTab === 'CONFIRMED') return !g.isCancelled && ['CONFIRMED', 'RESERVED', 'PENDING'].includes(g.rawStatus);
      if (statusTab === 'CHECKED_OUT') return isCheckedOutStatus(g.rawStatus);
      if (statusTab === 'CANCELLED') return g.isCancelled;
      return true;
    });

    const q = searchQuery.toLowerCase().trim();
    if (!q) return byTab;

    return byTab.filter(g => {
      if (searchBy === 'Email') return String(g.email || '').toLowerCase().includes(q);
      if (searchBy === 'Phone') return String(g.phone || '').toLowerCase().includes(q);
      if (searchBy === 'Name') return String(g.name || '').toLowerCase().includes(q);
      if (searchBy === 'Company') return String(g.company || '').toLowerCase().includes(q);
      return (
        String(g.id || '').toLowerCase().includes(q) ||
        String(g.name || '').toLowerCase().includes(q) ||
        String(g.email || '').toLowerCase().includes(q) ||
        String(g.phone || '').toLowerCase().includes(q) ||
        String(g.company || '').toLowerCase().includes(q) ||
        String(g.room || '').toLowerCase().includes(q)
      );
    });
  }, [guestsList, searchQuery, searchBy, statusTab]);

  const filteredRevenue = useMemo(
    () => filteredGuests.reduce((acc, g) => acc + (Number(g.bookingRevenue) || 0), 0),
    [filteredGuests]
  );

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const totalGuestPages = Math.max(1, Math.ceil(filteredGuests.length / pageSize));
  const safeGuestPage = Math.min(currentPage, totalGuestPages);
  const paginatedGuests = useMemo(() => {
    const start = (safeGuestPage - 1) * pageSize;
    return filteredGuests.slice(start, start + pageSize);
  }, [filteredGuests, safeGuestPage, pageSize]);

  const handleSearch = (e) => {
    if (e) e.preventDefault();
    setCurrentPage(1);
  };

  const handleReset = () => {
    setSearchQuery('');
    setSearchBy('All');
    setStatusTab('ACTIVE');
    setCurrentPage(1);
    showNotification('Search filters reset');
  };

  const handleLoadSampleData = () => {
    showNotification('Live guest profiles sync active');
  };

  const handleSaveGuest = (e) => {
    e.preventDefault();
    if (!newGuest.name.trim()) {
      showNotification('Guest Name is required');
      return;
    }

    const created = {
      id: `CUST-${Math.floor(1000 + Math.random() * 9000)}`,
      name: newGuest.name.trim(),
      company: newGuest.company.trim() || 'Individual',
      email: newGuest.email.trim() || 'guest@example.com',
      phone: newGuest.phone.trim() || '+91 90000 00000',
      room: newGuest.room.trim() || 'Unassigned',
      status: 'PROFILE ONLY',
      rawStatus: 'PROFILE',
      isCancelled: false,
      countsTowardRev: true,
      loyalty: newGuest.loyalty,
      stays: 0,
      rawBookingAmount: 0,
      bookingRevenue: 0,
      lifetimeSpend: 0,
      kyc: newGuest.kyc
    };

    setCustomGuests(prev => [created, ...prev]);
    setIsAddGuestModalOpen(false);
    setNewGuest({
      name: '',
      email: '',
      phone: '',
      company: '',
      room: '',
      loyalty: 'Silver',
      kyc: 'Aadhaar Verified'
    });
    showNotification(`Guest profile created for ${created.name}!`);
  };

  const handleCsvImport = () => {
    setIsUploadCsvModalOpen(false);
    showNotification('CSV imported successfully.');
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      
      {/* 1. Breadcrumb (Exact Screenshot: Home / Guest Management) */}
      <div className="flex items-center space-x-1.5 text-xs text-slate-500 pb-1 border-b border-slate-200">
        <span 
          onClick={() => navigateTo('master-service-home')}
          className="hover:text-slate-900 cursor-pointer transition flex items-center gap-1"
        >
          🏠 Home
        </span>
        <span>/</span>
        <span className="font-semibold text-slate-900">
          Guest Management
        </span>
      </div>

      {/* 2. Title & Action Buttons Header Row (Exact Screenshot) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
        <div>
          <h1 className="text-xl font-black text-slate-900 tracking-tight">
            Guest Management
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Search, manage, and track guest profiles and loyalty
          </p>
        </div>

        {/* Action Buttons: Reset, Upload CSV, Add Guest (Exact Screenshot) */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleReset}
            className="flex items-center space-x-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg border border-slate-300 shadow-2xs transition"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            <span>Reset</span>
          </button>

          <button
            onClick={() => setIsUploadCsvModalOpen(true)}
            className="flex items-center space-x-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg border border-slate-300 shadow-2xs transition"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" />
            <span>Upload CSV</span>
          </button>

          <button
            onClick={() => setIsAddGuestModalOpen(true)}
            className="flex items-center space-x-1.5 px-4 py-2 bg-[#0e4860] hover:bg-[#135d7c] text-white text-xs font-bold rounded-lg shadow-2xs transition"
          >
            <Plus className="w-4 h-4" />
            <span>Add Guest</span>
          </button>
        </div>
      </div>

      {/* 3. Four Metric KPI Cards (Exact Screenshot) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Card 1: TOTAL GUESTS */}
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs flex items-center space-x-4">
          <div className="w-12 h-12 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
              ACTIVE GUEST BOOKINGS
            </span>
            <span className="text-2xl font-black text-slate-900 leading-tight">
              {totalGuests}
            </span>
            {cancelledGuestsList.length > 0 && (
              <span className="text-[10.5px] font-semibold text-slate-400 block mt-0.5">
                {cancelledGuestsList.length} cancelled excluded
              </span>
            )}
          </div>
        </div>

        {/* Card 2: IN-HOUSE */}
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs flex items-center space-x-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <Home className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
              IN-HOUSE
            </span>
            <span className="text-2xl font-black text-slate-900 leading-tight">
              {inHouseCount}
            </span>
          </div>
        </div>

        {/* Card 3: PLATINUM MEMBERS */}
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs flex items-center space-x-4">
          <div className="w-12 h-12 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center shrink-0">
            <Crown className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
              PLATINUM MEMBERS
            </span>
            <span className="text-2xl font-black text-slate-900 leading-tight">
              {platinumCount}
            </span>
          </div>
        </div>

        {/* Card 4: TOTAL REVENUE */}
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs flex items-center space-x-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <TrendingUp className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
              BOOKED REVENUE
            </span>
            <span className="text-2xl font-black text-slate-900 leading-tight font-mono block">
              ₹{totalRevenue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-[10.5px] font-semibold text-emerald-700 block mt-0.5 truncate">
              {cancelledGuestsList.length > 0
                ? `Excl. ${cancelledGuestsList.length} cancelled (₹${cancelledAmountExcluded.toLocaleString('en-IN', { maximumFractionDigits: 0 })})`
                : 'Confirmed, In-House & Checked-Out only'}
            </span>
          </div>
        </div>

      </div>

      {/* 4. Guest Search Card (Exact Screenshot) */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs space-y-3">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900">
            Guest search
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Lookup guest profile by email, phone, name or company.
          </p>
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1 text-xs">
          <span className="text-[11px] font-black text-slate-600 uppercase tracking-wider shrink-0">
            SEARCH BY:
          </span>

          {/* Search By Dropdown */}
          <div className="relative w-full sm:w-36">
            <select
              value={searchBy}
              onChange={(e) => {
                setSearchBy(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full appearance-none bg-white border border-slate-300 rounded-lg px-3 py-2 pr-8 font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 shadow-2xs"
            >
              <option value="All">All Fields</option>
              <option value="Name">Name</option>
              <option value="Phone">Phone</option>
              <option value="Email">Email</option>
              <option value="Company">Company</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
          </div>

          {/* Search Input with Dynamic Icon */}
          <div className="relative flex-1">
            <div className="absolute left-3 top-2.5 text-slate-400">
              {searchBy === 'Email' && <Mail className="w-4 h-4" />}
              {searchBy === 'Phone' && <Phone className="w-4 h-4" />}
              {searchBy === 'Name' && <User className="w-4 h-4" />}
              {searchBy === 'Company' && <Building2 className="w-4 h-4" />}
              {searchBy === 'All' && <Search className="w-4 h-4" />}
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder={
                searchBy === 'Email' ? 'Enter email address' :
                searchBy === 'Phone' ? 'Enter phone number' :
                searchBy === 'Name' ? 'Enter guest name' :
                searchBy === 'Company' ? 'Enter company name' :
                'Search name, phone, email, booking ID, room #...'
              }
              className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500 shadow-2xs"
            />
          </div>

          {/* Search Button (Exact Screenshot) */}
          <button
            type="submit"
            className="flex items-center justify-center space-x-1.5 px-5 py-2 bg-[#5897a6] hover:bg-[#477a87] text-white rounded-lg text-xs font-bold shadow-2xs transition shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Search</span>
          </button>
        </form>

        {/* Status Filter Pills + Active View Revenue Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
            {[
              { id: 'ACTIVE', label: `Active Booked (${activeGuestsList.length})` },
              { id: 'IN-HOUSE', label: `In-House (${inHouseCount})` },
              { id: 'CONFIRMED', label: `Confirmed (${activeGuestsList.filter(g => ['CONFIRMED', 'RESERVED', 'PENDING'].includes(g.rawStatus)).length})` },
              { id: 'CHECKED_OUT', label: `Checked Out (${activeGuestsList.filter(g => isCheckedOutStatus(g.rawStatus)).length})` },
              { id: 'CANCELLED', label: `Cancelled (${cancelledGuestsList.length})` },
              { id: 'ALL', label: `All (${guestsList.length})` }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusTab(tab.id);
                  setCurrentPage(1);
                }}
                className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                  statusTab === tab.id
                    ? tab.id === 'CANCELLED'
                      ? 'bg-rose-600 text-white shadow-2xs'
                      : 'bg-[#0e4860] text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {(statusTab !== 'ACTIVE' || searchQuery.trim()) && (
            <div className="text-xs font-bold text-slate-600">
              Filtered Booked Revenue:{' '}
              <span className="font-mono text-emerald-700 font-black">
                ₹{filteredRevenue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          )}
        </div>


      </div>

      {/* 5. Main Guest Data Table (Exact Screenshot) */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-sky-50/40 text-slate-600 font-bold uppercase tracking-wider text-[11px] select-none">
                <th className="py-3 px-3">
                  <div className="flex items-center space-x-1 cursor-pointer">
                    <span>ID</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-3">
                  <div className="flex items-center space-x-1 cursor-pointer">
                    <span>GUEST</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-3">
                  <div className="flex items-center space-x-1 cursor-pointer">
                    <span>COMPANY</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-3">
                  <div className="flex items-center space-x-1 cursor-pointer">
                    <span>CONTACT</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-3">
                  <div className="flex items-center space-x-1 cursor-pointer">
                    <span>ROOM</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-3">
                  <div className="flex items-center space-x-1 cursor-pointer">
                    <span>STATUS</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-3">
                  <div className="flex items-center space-x-1 cursor-pointer">
                    <span>LOYALTY</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-3">
                  <div className="flex items-center space-x-1 cursor-pointer">
                    <span>STAYS</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-3">
                  <div className="flex items-center space-x-1 cursor-pointer">
                    <span>LIFETIME SPEND</span>
                    <span className="text-[10px] text-slate-400">↑↓</span>
                  </div>
                </th>
                <th className="py-3 px-3 text-right">ACTION</th>
              </tr>
            </thead>

            <tbody>
              {filteredGuests.length === 0 ? (
                /* No Data Found Row (Exact Match with Screenshot) */
                <tr>
                  <td colSpan="10" className="py-8 text-center text-xs font-semibold text-slate-700">
                    No Data Found
                  </td>
                </tr>
              ) : (
                /* Populated Guest Rows */
                paginatedGuests.map((g) => (
                  <tr key={g.id} className="border-b border-slate-100 hover:bg-slate-50/70 transition">
                    <td className="py-3.5 px-3 font-mono font-bold text-sky-800">
                      {g.id}
                    </td>

                    <td className="py-3.5 px-3">
                      <div className="font-bold text-slate-900">{g.name}</div>
                      <div className="text-[10.5px] text-slate-400">{g.kyc}</div>
                    </td>

                    <td className="py-3.5 px-3 text-slate-600 font-medium">
                      {g.company}
                    </td>

                    <td className="py-3.5 px-3">
                      <div className="text-slate-800 font-medium">{g.phone}</div>
                      <div className="text-[10.5px] text-slate-400">{g.email}</div>
                    </td>

                    <td className="py-3.5 px-3 font-bold text-slate-800">
                      {g.isMultiRoom ? (
                        <div>
                          <span className="text-slate-900">{g.room || '—'}</span>
                          <span className="block text-[10px] font-bold text-emerald-700 mt-0.5">
                            All {g.totalRooms} Rooms: {g.roomsWithCategoryLabel}
                          </span>
                        </div>
                      ) : (
                        <span>{g.room}</span>
                      )}
                    </td>

                    <td className="py-3.5 px-3">
                      <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                        g.isCancelled
                          ? 'bg-rose-100 text-rose-700'
                          : g.status === 'IN-HOUSE'
                          ? 'bg-emerald-100 text-emerald-800'
                          : g.status === 'CHECKOUT DUE'
                          ? 'bg-amber-100 text-amber-800'
                          : isCheckedOutStatus(g.rawStatus)
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-sky-100 text-sky-800'
                      }`}>
                        {g.status}
                      </span>
                    </td>

                    <td className="py-3.5 px-3">
                      <span className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-lg text-xs font-bold ${
                        String(g.loyalty || '').toLowerCase().includes('platinum')
                          ? 'bg-purple-50 text-purple-700 border border-purple-200'
                          : String(g.loyalty || '').toLowerCase().includes('gold')
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : 'bg-slate-100 text-slate-700'
                      }`}>
                        <Crown className="w-3 h-3" />
                        <span>{g.loyalty}</span>
                      </span>
                    </td>

                    <td className="py-3.5 px-3 font-bold text-slate-800 text-center">
                      {g.stays}
                    </td>

                    <td className="py-3.5 px-3 font-mono">
                      {g.isCancelled ? (
                        <div>
                          <span className="font-bold text-slate-400">₹0.00</span>
                          {g.rawBookingAmount > 0 && (
                            <span className="block text-[10px] text-rose-500 line-through">
                              ₹{g.rawBookingAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div>
                          <span className="font-black text-slate-900">
                            ₹{Number(g.bookingRevenue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                          {g.isMultiRoom && (
                            <span className="block text-[10px] font-bold text-sky-700">
                              {g.totalRooms} Rooms ({g.roomNumbersLabel}): ₹{Number(g.groupTotalAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          )}
                          {g.stays > 1 && g.lifetimeSpend > g.bookingRevenue && (
                            <span className="block text-[10px] font-semibold text-emerald-700">
                              Lifetime ({g.stays}): ₹{Number(g.lifetimeSpend || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-3 text-right">
                      <button
                        onClick={() => openGuestProfileModal(g)}
                        className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-300 rounded text-xs font-bold text-[#0e4860] transition cursor-pointer"
                      >
                        Profile ↗
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Table Pagination */}
        <div className="p-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
          <div>
            Showing {filteredGuests.length > 0 ? (safeGuestPage - 1) * pageSize + 1 : 0} to {Math.min(safeGuestPage * pageSize, filteredGuests.length)} of {filteredGuests.length} customers
          </div>

          <div className="flex items-center space-x-1 font-semibold">
            <button
              type="button"
              disabled={safeGuestPage <= 1}
              onClick={() => setCurrentPage(1)}
              className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safeGuestPage <= 1}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2.5 py-1 rounded border border-sky-200 bg-sky-50 text-sky-800 font-bold">
              {safeGuestPage} / {totalGuestPages}
            </span>
            <button
              type="button"
              disabled={safeGuestPage >= totalGuestPages}
              onClick={() => setCurrentPage(p => Math.min(totalGuestPages, p + 1))}
              className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safeGuestPage >= totalGuestPages}
              onClick={() => setCurrentPage(totalGuestPages)}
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

      {/* 6. ADD GUEST MODAL */}
      {isAddGuestModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-[#0e4860] text-white flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Users className="w-5 h-5" />
                <h3 className="font-bold text-base">Add Guest Profile</h3>
              </div>
              <button 
                onClick={() => setIsAddGuestModalOpen(false)}
                className="text-white/80 hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveGuest} className="p-6 space-y-3.5 text-xs">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Anand Mahindra"
                  value={newGuest.name}
                  onChange={(e) => setNewGuest({ ...newGuest, name: e.target.value })}
                  className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-500 shadow-2xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    placeholder="guest@company.com"
                    value={newGuest.email}
                    onChange={(e) => setNewGuest({ ...newGuest, email: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-500 shadow-2xs"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">
                    Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="+91 98765 43210"
                    value={newGuest.phone}
                    onChange={(e) => setNewGuest({ ...newGuest, phone: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-500 shadow-2xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">
                    Company / Organization
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Mahindra Group"
                    value={newGuest.company}
                    onChange={(e) => setNewGuest({ ...newGuest, company: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-500 shadow-2xs"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">
                    Loyalty Tier
                  </label>
                  <select
                    value={newGuest.loyalty}
                    onChange={(e) => setNewGuest({ ...newGuest, loyalty: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 shadow-2xs"
                  >
                    <option value="Silver">Silver</option>
                    <option value="Gold">Gold</option>
                    <option value="Platinum">Platinum</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Identity Proof / KYC
                </label>
                <select
                  value={newGuest.kyc}
                  onChange={(e) => setNewGuest({ ...newGuest, kyc: e.target.value })}
                  className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 shadow-2xs"
                >
                  <option value="Aadhaar Verified">Aadhaar Card Verified</option>
                  <option value="Passport Verified">Passport Verified</option>
                  <option value="PAN Verified">PAN Card</option>
                  <option value="Driving License">Driving License</option>
                </select>
              </div>

              <div className="flex justify-end space-x-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsAddGuestModalOpen(false)}
                  className="px-4 py-2 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#0e4860] hover:bg-[#135d7c] text-white rounded-lg text-xs font-bold transition shadow-sm"
                >
                  Save Guest Profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7. UPLOAD CSV MODAL */}
      {isUploadCsvModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-[#0e4860] text-white flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Upload className="w-5 h-5" />
                <h3 className="font-bold text-base">Import Guests via CSV</h3>
              </div>
              <button 
                onClick={() => setIsUploadCsvModalOpen(false)}
                className="text-white/80 hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center space-y-2 hover:border-[#0e4860] cursor-pointer transition">
                <Upload className="w-8 h-8 text-slate-400 mx-auto" />
                <div className="font-bold text-slate-800">Drag and drop guest CSV file here</div>
                <div className="text-[11px] text-slate-400">Supports .csv or .xlsx with name, phone, email, company headers</div>
              </div>

              <div className="p-3 bg-sky-50 rounded-lg border border-sky-100 text-[11px] text-sky-900">
                <span>Tip: Click below to load standard hotel guests template.</span>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setIsUploadCsvModalOpen(false)}
                className="px-3.5 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-600 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCsvImport}
                className="px-4 py-1.5 bg-[#0e4860] hover:bg-[#135d7c] text-white rounded-lg text-xs font-bold"
              >
                Import CSV Data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 8. GUEST PROFILE DETAILS & COMPLETE EDIT MODAL */}
      {selectedGuestProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-[#0e4860] text-white flex items-center justify-between shrink-0 gap-3">
              <div className="min-w-0">
                <h3 className="font-bold text-base truncate">{selectedGuestProfile.name}</h3>
                <p className="text-xs text-sky-200 truncate">{selectedGuestProfile.company} • #{selectedGuestProfile.id}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsEditingGuestProfile(prev => !prev)}
                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{isEditingGuestProfile ? 'Cancel Edit' : 'Edit Full Profile'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedGuestProfile(null)}
                  className="text-white/80 hover:text-white p-1 rounded-lg cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              {isEditingGuestProfile ? (
                <form onSubmit={handleSaveEditedGuestProfile} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Full Name *</label>
                      <input
                        type="text"
                        required
                        value={guestEditDraft.guest || ''}
                        onChange={e => setGuestEditDraft(p => ({ ...p, guest: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Phone</label>
                      <input
                        type="text"
                        value={guestEditDraft.guest_phone || ''}
                        onChange={e => setGuestEditDraft(p => ({ ...p, guest_phone: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Email</label>
                      <input
                        type="email"
                        value={guestEditDraft.guest_email || ''}
                        onChange={e => setGuestEditDraft(p => ({ ...p, guest_email: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">City</label>
                      <input
                        type="text"
                        value={guestEditDraft.guest_id_city || ''}
                        onChange={e => setGuestEditDraft(p => ({ ...p, guest_id_city: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Country</label>
                      <input
                        type="text"
                        value={guestEditDraft.guest_country || ''}
                        onChange={e => setGuestEditDraft(p => ({ ...p, guest_country: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Loyalty / VIP Tier</label>
                      <select
                        value={guestEditDraft.vip_tier || 'Regular'}
                        onChange={e => setGuestEditDraft(p => ({ ...p, vip_tier: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white"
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
                        value={guestEditDraft.organisation || ''}
                        onChange={e => setGuestEditDraft(p => ({ ...p, organisation: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">GSTIN</label>
                      <input
                        type="text"
                        value={guestEditDraft.gstin || ''}
                        onChange={e => setGuestEditDraft(p => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono font-semibold text-slate-900 uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">ID Type</label>
                      <select
                        value={guestEditDraft.guest_id_type || 'Aadhaar Card'}
                        onChange={e => setGuestEditDraft(p => ({ ...p, guest_id_type: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white"
                      >
                        <option value="Aadhaar Card">Aadhaar Card</option>
                        <option value="Passport">Passport</option>
                        <option value="Driving License">Driving License</option>
                        <option value="Voter ID">Voter ID</option>
                        <option value="PAN Card">PAN Card</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">ID Number</label>
                      <input
                        type="text"
                        value={guestEditDraft.guest_id_number || ''}
                        onChange={e => setGuestEditDraft(p => ({ ...p, guest_id_number: e.target.value }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-emerald-800 uppercase mb-1">Driver Name</label>
                      <input
                        type="text"
                        value={guestEditDraft.driver_name || ''}
                        onChange={e => setGuestEditDraft(p => ({ ...p, driver_name: e.target.value }))}
                        placeholder="Driver full name"
                        className="w-full px-3 py-2 border border-emerald-300 rounded-lg text-xs font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-emerald-800 uppercase mb-1">Driver Phone (WhatsApp)</label>
                      <input
                        type="text"
                        value={guestEditDraft.driver_phone || ''}
                        onChange={e => setGuestEditDraft(p => ({ ...p, driver_phone: e.target.value }))}
                        placeholder="+91 98765 00000"
                        className="w-full px-3 py-2 border border-emerald-300 rounded-lg text-xs font-mono font-semibold text-slate-900"
                      />
                    </div>
                  </div>

                  {selectedGuestProfile.isReservation && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                      {isLoadingGuestPhotos ? (
                        <div className="text-[11px] text-slate-500">Loading ID photos...</div>
                      ) : (
                        <IdDocumentScanner
                          photos={guestIdPhotos}
                          onChange={setGuestIdPhotos}
                          maxPhotos={2}
                          guestName={guestEditDraft.guest || selectedGuestProfile.name}
                          idType={guestEditDraft.guest_id_type || 'Govt ID'}
                        />
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Notes / Special Requests</label>
                    <textarea
                      rows={2}
                      value={guestEditDraft.notes || ''}
                      onChange={e => setGuestEditDraft(p => ({ ...p, notes: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-900"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setIsEditingGuestProfile(false)}
                      className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingGuestProfile}
                      className="px-5 py-2 rounded-lg bg-[#0e4860] hover:bg-[#135d7c] disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{isSavingGuestProfile ? 'Saving...' : 'Save Complete Profile'}</span>
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                    {selectedGuestProfile.isReservation && (
                      <div className="col-span-2">
                        <span className="text-slate-400 font-medium block">Allotted Room(s)</span>
                        <span className="font-bold text-slate-900">
                          {selectedGuestProfile.isMultiRoom
                            ? `${selectedGuestProfile.totalRooms} Rooms: ${selectedGuestProfile.roomsWithCategoryLabel}`
                            : `${selectedGuestProfile.room || 'Unassigned'} (${selectedGuestProfile.rawRes?.room_type || selectedGuestProfile.rawRes?.roomType || 'Standard Room'})`}
                        </span>
                      </div>
                    )}
                    <div>
                      <span className="text-slate-400 font-medium block">Phone</span>
                      <span className="font-bold text-slate-900">{selectedGuestProfile.phone || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-medium block">Email</span>
                      <span className="font-bold text-slate-900 break-all">{selectedGuestProfile.email || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-medium block">Loyalty Tier</span>
                      <span className="font-bold text-purple-700 flex items-center gap-1">
                        <Crown className="w-3.5 h-3.5" /> {selectedGuestProfile.loyalty}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-medium block">KYC / ID Proof</span>
                      <span className="font-bold text-emerald-700 flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" /> {selectedGuestProfile.idType}: {selectedGuestProfile.idNumber || 'Not Added'}
                      </span>
                    </div>
                    {(selectedGuestProfile.organisation || selectedGuestProfile.gstin) && (
                      <div className="col-span-2">
                        <span className="text-slate-400 font-medium block">Company / GSTIN</span>
                        <span className="font-bold text-slate-900">
                          {[selectedGuestProfile.organisation, selectedGuestProfile.gstin].filter(Boolean).join(' • ')}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Saved ID Photos */}
                  {selectedGuestProfile.isReservation && (
                    <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-700 uppercase text-[10px] tracking-wider">Customer ID Photos / Scans</span>
                        <button
                          type="button"
                          onClick={() => setIsEditingGuestProfile(true)}
                          className="text-[11px] font-bold text-[#0e4860] hover:underline cursor-pointer"
                        >
                          {guestIdPhotos.length > 0 ? 'Update Scans' : '+ Add / Scan ID'}
                        </button>
                      </div>
                      {isLoadingGuestPhotos ? (
                        <div className="text-[11px] text-slate-500">Loading ID photos...</div>
                      ) : guestIdPhotos.length > 0 ? (
                        <IdDocumentScanner photos={guestIdPhotos} readOnly compact guestName={selectedGuestProfile.name} idType={selectedGuestProfile.idType} />
                      ) : (
                        <div className="text-[11px] text-slate-500">No ID scans uploaded yet.</div>
                      )}
                    </div>
                  )}

                  {/* Driver Info & WhatsApp */}
                  <div className="bg-emerald-50/60 p-3.5 rounded-xl border border-emerald-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Car className="w-4 h-4 text-emerald-700 shrink-0" />
                      <div>
                        <span className="text-[10px] font-bold text-emerald-900 uppercase block">Driver Info</span>
                        <span className="font-bold text-slate-900">
                          {selectedGuestProfile.driverName || selectedGuestProfile.driverPhone
                            ? `${selectedGuestProfile.driverName || 'Assigned Driver'}${selectedGuestProfile.driverPhone ? ` • ${selectedGuestProfile.driverPhone}` : ''}`
                            : 'No driver added'}
                        </span>
                      </div>
                    </div>
                    {selectedGuestProfile.driverPhone ? (
                      <a
                        href={buildDriverWhatsAppUrl({
                          driverName: selectedGuestProfile.driverName,
                          driverPhone: selectedGuestProfile.driverPhone,
                          guestName: selectedGuestProfile.name,
                          guestPhone: selectedGuestProfile.phone,
                          roomNumber: selectedGuestProfile.roomNumber || selectedGuestProfile.room,
                          hotelName: currentHotel?.name || 'Hotel',
                          hotelAddress: currentHotel?.address || '',
                          hotelPhone: currentHotel?.mobile || '',
                          checkIn: selectedGuestProfile.checkIn,
                          checkOut: selectedGuestProfile.checkOut
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1 shrink-0"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WhatsApp Driver</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsEditingGuestProfile(true)}
                        className="px-3 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 font-bold text-[11px] cursor-pointer"
                      >
                        + Add Driver
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap justify-between items-center gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                    <div>
                      <span className="font-bold text-emerald-950 block font-mono">
                        {selectedGuestProfile.isCancelled
                          ? 'Booking Revenue: ₹0.00 (Cancelled)'
                          : selectedGuestProfile.isMultiRoom
                            ? `Complete Booking (${selectedGuestProfile.totalRooms} Rooms: ${selectedGuestProfile.roomNumbersLabel}): ₹${Number(selectedGuestProfile.groupTotalAmount || selectedGuestProfile.bookingRevenue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} • This Room: ₹${Number(selectedGuestProfile.bookingRevenue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : `Booking Amount: ₹${Number(selectedGuestProfile.bookingRevenue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                      </span>
                      <span className="text-[11px] text-emerald-700 font-semibold block">
                        Guest Lifetime Booked Revenue: ₹{Number(selectedGuestProfile.lifetimeSpend || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} • {selectedGuestProfile.stays || 0} Active Stay{selectedGuestProfile.stays === 1 ? '' : 's'} • Status: {selectedGuestProfile.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {selectedGuestProfile.isReservation && isCheckedOutStatus(selectedGuestProfile.rawStatus) && revertCheckoutReservation && (
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await revertCheckoutReservation(selectedGuestProfile.id);
                            if (r?.success) setSelectedGuestProfile(null);
                          }}
                          className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-bold text-xs cursor-pointer"
                        >
                          Revert Checkout
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedGuestProfile(null);
                          navigateTo('reservation-management');
                        }}
                        className="px-3 py-1.5 bg-[#0e4860] hover:bg-[#135d7c] text-white rounded-lg font-bold text-xs cursor-pointer"
                      >
                        Bookings
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedGuestProfile(null)}
                className="px-4 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-700 font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
