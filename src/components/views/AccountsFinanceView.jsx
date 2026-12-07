import React, { useState, useMemo, useEffect } from 'react';
import { useDashboard } from '../../context/DashboardContext';
import {
  Wallet,
  Receipt,
  FileText,
  DollarSign,
  TrendingUp,
  TrendingDown,
  ArrowDownRight,
  ArrowUpRight,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  Printer,
  X,
  CreditCard,
  Building,
  Calendar,
  AlertCircle,
  HelpCircle,
  ShieldCheck,
  Check,
  Percent,
  Download
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { cachedQuery, invalidateCache } from '../../lib/queryCache';
import {
  isActiveRevenueReservation,
  isBookingComSource,
  calculateGst5Breakdown,
  normalizeIsoDateOnly,
  getReservationAccountingDate,
  summarizeRevenueByMonth,
  formatMonthLabel,
  normalizeBookingSite
} from '../../utils/bookingHelpers';
import { downloadCsvFile, openPrintableDocument } from '../../utils/exportPrintHelpers';
import MonthlyRevenueBreakdownCard from '../common/MonthlyRevenueBreakdownCard';

const INVOICE_PAGE_SIZE = 25;

export default function AccountsFinanceView() {
  const {
    data,
    showNotification,
    reservations = [],
    updateReservationPayment,
    currentHotel = {},
    activeTab: contextActiveTab,
    setActiveTab: setContextActiveTab
  } = useDashboard();

  // Resolve active tab from context
  const resolveTab = (tab) => {
    if (tab === 'ledger' || tab === 'expenses') return 'expenses';
    if (tab === 'tax-reports') return 'tax-reports';
    return 'invoices';
  };

  const [activeTab, setActiveTab] = useState(() => resolveTab(contextActiveTab));
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [selectedMonth, setSelectedMonth] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [dateBasis, setDateBasis] = useState('CHECK_IN');
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, sourceFilter, currentHotel?.id]);

  useEffect(() => {
    if (contextActiveTab) {
      setActiveTab(resolveTab(contextActiveTab));
    }
  }, [contextActiveTab]);

  const handleTabChange = (t) => {
    setActiveTab(t);
    if (setContextActiveTab) {
      if (t === 'invoices') setContextActiveTab('cash-book');
      else if (t === 'expenses') setContextActiveTab('ledger');
      else if (t === 'tax-reports') setContextActiveTab('tax-reports');
    }
  };

  // Modals state
  const [isGenerateInvoiceModalOpen, setIsGenerateInvoiceModalOpen] = useState(false);
  const [isAddExpenseModalOpen, setIsAddExpenseModalOpen] = useState(false);
  const [selectedInvoiceForPrint, setSelectedInvoiceForPrint] = useState(null);

  // Custom Invoices & Vouchers State - driven by Supabase financial_invoices
  const [customInvoices, setCustomInvoices] = useState([]);

  // Hotel Expenses State - driven by Supabase hotel_expenses
  const [expenses, setExpenses] = useState([]);

  // New Invoice Form State
  const [invClientName, setInvClientName] = useState('');
  const [invPhone, setInvPhone] = useState('');
  const [invCategory, setInvCategory] = useState('Room Stay Accommodation');
  const [invSubtotal, setInvSubtotal] = useState('5000');
  const [invPaymentMode, setInvPaymentMode] = useState('UPI');
  const [invStatus, setInvStatus] = useState('PAID');
  const [invNotes, setInvNotes] = useState('');

  // New Expense Form State
  const [expPayee, setExpPayee] = useState('');
  const [expCategory, setExpCategory] = useState('Utility Bills');
  const [expAmount, setExpAmount] = useState('2500');
  const [expMode, setExpMode] = useState('UPI');
  const [expNotes, setExpNotes] = useState('');

  // Merge Live Reservations into Invoices (strictly excluding cancelled/no-show bookings from billing & revenue)
  const allInvoices = useMemo(() => {
    const reservationInvoices = reservations.filter(isActiveRevenueReservation).map(r => {
      const total = Number(r.amount || r.price || r.totalPrice || r.totalAmount || 0);
      const paid = Number(r.paid !== undefined ? r.paid : (r.payment === 'PAID' ? total : 0));
      const isSettled = r.payment === 'PAID' || (total > 0 && paid >= total);
      const guestName = typeof r.guest === 'string' && r.guest ? r.guest : (r.guestName || r.guest?.name || 'Valued Guest');
      const guestPhone = r.phone || r.guestPhone || r.guest?.phone || '—';
      const guestRoom = String(r.room_number || r.room || '101').replace(/Room\s*/i, '');
      const paymentMode = r.payment_mode || r.paymentMode || r.paymentMethod || 'UPI';
      const cIn = normalizeIsoDateOnly(r.check_in || r.checkIn || r.checkInDate);
      const cOut = normalizeIsoDateOnly(r.check_out || r.checkOut || r.checkOutDate);
      const bookedIso = normalizeIsoDateOnly(r.createdAt || r.created_at || r.bookedOn || r.booked_on);
      const accountingIso = getReservationAccountingDate(r, dateBasis) || cIn || bookedIso;
      const gst5 = calculateGst5Breakdown(total, { taxInclusive: true });

      return {
        id: `INV-${String(r.id).replace(/\D/g, '').slice(-4) || String(r.id).slice(-4)}`,
        refId: r.id,
        clientName: guestName,
        clientPhone: guestPhone,
        room: guestRoom,
        category: 'Room Stay Accommodation',
        sacCode: '9963',
        subtotal: gst5.taxable,
        cgst: gst5.cgst,
        sgst: gst5.sgst,
        total,
        paid,
        due: Math.max(0, total - paid),
        paymentMode: paymentMode,
        source: r.source || 'Direct',
        bookingSite: normalizeBookingSite(r.source),
        status: isSettled ? 'PAID' : (paid > 0 ? 'PARTIAL' : 'PENDING'),
        date: accountingIso || cIn || new Date().toLocaleDateString('en-GB'),
        isoDate: accountingIso,
        bookedDate: bookedIso,
        stayRange: cIn && cOut ? `${cIn} → ${cOut}` : (cIn || '')
      };
    });

    const normalizedCustom = customInvoices.map(c => ({
      ...c,
      bookingSite: normalizeBookingSite(c.source || 'Direct Invoice'),
      isoDate: normalizeIsoDateOnly(c.date)
    }));

    return [...normalizedCustom, ...reservationInvoices].sort((a, b) =>
      String(b.isoDate || '').localeCompare(String(a.isoDate || ''))
    );
  }, [reservations, customInvoices, dateBasis]);

  const availableBookingSites = useMemo(() => {
    const set = new Set();
    allInvoices.forEach(inv => {
      if (inv.bookingSite) set.add(inv.bookingSite);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allInvoices]);

  // Apply Month, Date Range & Booking Site Filters across Invoices & Expenses (0 extra API calls)
  const matchesDateAndMonthFilter = (isoDateStr) => {
    const clean = normalizeIsoDateOnly(isoDateStr);
    if (selectedMonth && selectedMonth !== 'ALL') {
      if (!clean || !clean.startsWith(selectedMonth)) return false;
    }
    if (fromDate && (!clean || clean < fromDate)) return false;
    if (toDate && (!clean || clean > toDate)) return false;
    return true;
  };

  const dateFilteredInvoices = useMemo(
    () =>
      allInvoices.filter(
        inv =>
          matchesDateAndMonthFilter(inv.isoDate || inv.date) &&
          (sourceFilter === 'ALL' || inv.bookingSite === sourceFilter)
      ),
    [allInvoices, selectedMonth, fromDate, toDate, sourceFilter]
  );

  const dateFilteredExpenses = useMemo(
    () =>
      expenses.filter(exp => matchesDateAndMonthFilter(exp.isoDate || exp.date)),
    [expenses, selectedMonth, fromDate, toDate]
  );

  // Compute Financial Totals (strictly scoped to active Month / Date filters, excluding cancelled)
  const totalBilled = dateFilteredInvoices.reduce((sum, i) => sum + (i.total || 0), 0);
  const totalCollected = dateFilteredInvoices.reduce((sum, i) => sum + (i.paid || 0), 0);
  const totalReceivables = dateFilteredInvoices.reduce((sum, i) => sum + (i.due || 0), 0);
  const totalExpenses = dateFilteredExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
  const netDailyProfit = totalCollected - totalExpenses;

  // Unified 5% GST Calculation Breakdown (2.5% CGST + 2.5% SGST across all categories)
  const gstBreakdown = useMemo(() => {
    let roomTaxable = 0;
    let roomCGST = 0;
    let roomSGST = 0;

    let fnbTaxable = 0;
    let fnbCGST = 0;
    let fnbSGST = 0;

    let banquetTaxable = 0;
    let banquetCGST = 0;
    let banquetSGST = 0;

    dateFilteredInvoices.forEach(inv => {
      const gst5 = calculateGst5Breakdown(inv.total, { taxInclusive: true });
      const subVal = inv.subtotal || gst5.taxable;
      const cVal = inv.cgst !== undefined ? inv.cgst : gst5.cgst;
      const sVal = inv.sgst !== undefined ? inv.sgst : gst5.sgst;

      if (inv.category === 'Room Stay Accommodation') {
        roomTaxable += subVal;
        roomCGST += cVal;
        roomSGST += sVal;
      } else if (inv.category === 'Restaurant & F&B Dining') {
        fnbTaxable += subVal;
        fnbCGST += cVal;
        fnbSGST += sVal;
      } else {
        banquetTaxable += subVal;
        banquetCGST += cVal;
        banquetSGST += sVal;
      }
    });

    const totalOutputGst = roomCGST + roomSGST + fnbCGST + fnbSGST + banquetCGST + banquetSGST;
    const inputTaxCredit = Math.round(totalExpenses * 0.05);
    const netGstPayable = Math.max(0, totalOutputGst - inputTaxCredit);

    return {
      roomTaxable,
      roomCGST,
      roomSGST,
      fnbTaxable,
      fnbCGST,
      fnbSGST,
      banquetTaxable,
      banquetCGST,
      banquetSGST,
      totalOutputGst,
      inputTaxCredit,
      netGstPayable
    };
  }, [dateFilteredInvoices, totalExpenses]);

  // Load from Supabase on mount / hotel change (strictly tenant-isolated)
  useEffect(() => {
    if (!isSupabaseConfigured || !currentHotel?.id) return;

    let isMounted = true;
    const fetchFinanceData = async () => {
      try {
        const hotelId = currentHotel.id;
        const [invRes, expRes] = await cachedQuery(
          `pms:finance:${hotelId}`,
          () => Promise.all([
            supabase
              .from('financial_invoices')
              .select('id, reservation_id, client_name, client_phone, category, subtotal, cgst, sgst, total_amount, paid_amount, payment_mode, status, created_at')
              .eq('hotel_id', hotelId)
              .order('created_at', { ascending: false })
              .range(0, 199),
            supabase
              .from('hotel_expenses')
              .select('id, payee, category, amount, payment_mode, status, expense_date, created_at')
              .eq('hotel_id', hotelId)
              .order('created_at', { ascending: false })
              .range(0, 199)
          ]),
          { ttlMs: 15000 }
        );

        if (!isMounted) return;

        if (invRes.data && invRes.data.length > 0) {
          // Exclude reservation folio rows (FOL-* / reservation_id set) so they are never double-counted with reservationInvoices
          const standaloneOnly = invRes.data.filter(
            inv => !inv.reservation_id && !String(inv.id || '').toUpperCase().startsWith('FOL-')
          );
          const mappedInvs = standaloneOnly.map(inv => {
            const sub = Number(inv.subtotal) || 0;
            const cgst = Number(inv.cgst) || 0;
            const sgst = Number(inv.sgst) || 0;
            const total = Number(inv.total_amount) || 0;
            const paid = Number(inv.paid_amount) || 0;
            const due = Math.max(0, total - paid);
            return {
              id: inv.id,
              clientName: inv.client_name,
              clientPhone: inv.client_phone || '—',
              category: inv.category || 'Room Stay Accommodation',
              sacCode: inv.category === 'Restaurant & F&B Dining' ? '996331' : inv.category === 'Banquet & Events' ? '9985' : '9963',
              subtotal: sub,
              cgst: cgst,
              sgst: sgst,
              total: total,
              paid: paid,
              due: due,
              paymentMode: inv.payment_mode || 'UPI',
              status: inv.status || 'PAID',
              date: inv.created_at ? new Date(inv.created_at).toLocaleDateString('en-GB') : new Date().toLocaleDateString('en-GB')
            };
          });

          setCustomInvoices(prev => {
            const existingIds = new Set(prev.map(p => p.id));
            const newOnes = mappedInvs.filter(m => !existingIds.has(m.id));
            return [...prev, ...newOnes];
          });
        }

        if (expRes.data && expRes.data.length > 0) {
          const mappedExps = expRes.data.map(exp => ({
            id: exp.id,
            payee: exp.payee,
            category: exp.category,
            amount: Number(exp.amount) || 0,
            mode: exp.payment_mode || 'UPI',
            status: exp.status || 'PAID',
            date: exp.expense_date || (exp.created_at ? new Date(exp.created_at).toLocaleDateString('en-GB') : new Date().toLocaleDateString('en-GB'))
          }));
          setExpenses(prev => {
            const existingIds = new Set(prev.map(p => p.id));
            const newOnes = mappedExps.filter(m => !existingIds.has(m.id));
            return [...prev, ...newOnes];
          });
        }
      } catch (err) {
        console.warn('Failed to load finance data from Supabase:', err);
      }
    };

    fetchFinanceData();
    return () => { isMounted = false; };
  }, [currentHotel]);

  // Create Custom Invoice
  const handleCreateInvoice = async (e) => {
    e.preventDefault();
    if (!invClientName) return;

    const sub = Number(invSubtotal) || 0;
    const cgst = Math.round(sub * 0.025);
    const sgst = Math.round(sub * 0.025);
    const total = sub + cgst + sgst;
    const paid = invStatus === 'PAID' ? total : 0;

    const newInv = {
      id: `INV-${Date.now().toString().slice(-4)}`,
      clientName: invClientName,
      clientPhone: invPhone,
      category: invCategory,
      sacCode: invCategory === 'Restaurant & F&B Dining' ? '996331' : invCategory === 'Banquet & Events' ? '9985' : '9963',
      subtotal: sub,
      cgst,
      sgst,
      total,
      paid,
      due: Math.max(0, total - paid),
      paymentMode: invPaymentMode,
      status: invStatus,
      date: new Date().toLocaleDateString('en-GB')
    };

    setCustomInvoices(prev => [newInv, ...prev]);
    setIsGenerateInvoiceModalOpen(false);
    showNotification(`Generated GST Tax Invoice #${newInv.id} for ${newInv.clientName}`);
    setInvClientName('');
    setInvPhone('');

    if (isSupabaseConfigured && currentHotel?.id) {
      try {
        await supabase.from('financial_invoices').upsert([{
          id: newInv.id,
          hotel_id: currentHotel.id,
          client_name: newInv.clientName,
          client_phone: newInv.clientPhone,
          category: newInv.category,
          subtotal: newInv.subtotal,
          cgst: newInv.cgst,
          sgst: newInv.sgst,
          total_amount: newInv.total,
          paid_amount: newInv.paid,
          payment_mode: newInv.paymentMode,
          status: newInv.status,
          notes: invNotes
        }]);
        invalidateCache(`pms:finance:${currentHotel.id}`);
      } catch (err) {
        console.warn('Failed to insert invoice into Supabase:', err);
      }
    }
  };

  // Record Hotel Expense
  const handleAddExpense = async (e) => {
    e.preventDefault();
    if (!expPayee) return;

    const newExp = {
      id: `EXP-${Date.now().toString().slice(-4)}`,
      payee: expPayee,
      category: expCategory,
      amount: Number(expAmount) || 0,
      mode: expMode,
      status: 'PAID',
      date: new Date().toLocaleDateString('en-GB')
    };

    setExpenses(prev => [newExp, ...prev]);
    setIsAddExpenseModalOpen(false);
    showNotification(`Expense voucher #${newExp.id} of ₹${newExp.amount} recorded.`);
    setExpPayee('');

    if (isSupabaseConfigured && currentHotel?.id) {
      try {
        await supabase.from('hotel_expenses').insert([{
          id: newExp.id,
          hotel_id: currentHotel.id,
          payee: newExp.payee,
          category: newExp.category,
          amount: newExp.amount,
          payment_mode: newExp.mode,
          status: newExp.status,
          expense_date: newExp.date,
          notes: expNotes
        }]);
        invalidateCache(`pms:finance:${currentHotel.id}`);
      } catch (err) {
        console.warn('Failed to insert expense into Supabase:', err);
      }
    }
  };

  // Settle Invoice Balance
  const handleSettleInvoice = async (inv) => {
    if (isBookingComSource(inv)) {
      showNotification('Manual payment settlement is disabled for Booking.com reservations.', 'warning');
      return;
    }
    setCustomInvoices(prev => prev.map(item => {
      if (item.id === inv.id) {
        return {
          ...item,
          paid: item.total,
          due: 0,
          status: 'PAID'
        };
      }
      return item;
    }));
    if (inv.refId && updateReservationPayment) {
      updateReservationPayment(inv.refId, { paid: inv.total, due: 0, paymentStatus: 'PAID' });
    }
    if (isSupabaseConfigured) {
      try {
        await supabase.from('financial_invoices').update({
          paid_amount: inv.total,
          status: 'PAID'
        }).eq('id', inv.id);
        if (currentHotel?.id) invalidateCache(`pms:finance:${currentHotel.id}`);
      } catch (err) {
        console.warn('Failed to update invoice in Supabase:', err);
      }
    }
    showNotification(`Invoice #${inv.id} settled in full.`);
  };

  // Filter & Paginate Invoices (scoped to selected Month / Date filters + Search + Payment Status)
  const filteredInvoices = useMemo(() => {
    return dateFilteredInvoices.filter(inv => {
      const matchSearch = String(inv.clientName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(inv.id || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(inv.clientPhone || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(inv.refId || '').toLowerCase().includes(searchQuery.toLowerCase());
      const matchStatus = statusFilter === 'ALL' || inv.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [dateFilteredInvoices, searchQuery, statusFilter]);

  const totalInvoicePages = Math.max(1, Math.ceil(filteredInvoices.length / INVOICE_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalInvoicePages);
  const paginatedInvoices = useMemo(() => {
    const start = (safePage - 1) * INVOICE_PAGE_SIZE;
    return filteredInvoices.slice(start, start + INVOICE_PAGE_SIZE);
  }, [filteredInvoices, safePage]);

  const gstMonthlyReport = useMemo(
    () =>
      summarizeRevenueByMonth(reservations, {
        dateBasis,
        selectedMonth,
        fromDate,
        toDate,
        bookingSite: sourceFilter
      }),
    [reservations, dateBasis, selectedMonth, fromDate, toDate, sourceFilter]
  );

  const periodFilterLabel = useMemo(() => {
    const parts = [];
    if (selectedMonth && selectedMonth !== 'ALL') {
      parts.push(formatMonthLabel(selectedMonth));
    } else {
      parts.push('All Months');
    }
    if (fromDate || toDate) {
      parts.push(`Dates: ${fromDate || 'Start'} → ${toDate || 'Present'}`);
    }
    return parts.join(' • ');
  }, [selectedMonth, fromDate, toDate]);

  const handleExportCsv = (mode = activeTab) => {
    const slug = (currentHotel?.slug || currentHotel?.name || 'hotel')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const dateStamp = new Date().toISOString().slice(0, 10);

    if (mode === 'expenses') {
      const headers = ['Voucher ID', 'Disbursement Date', 'Payee / Vendor', 'Expense Head', 'Payment Mode', 'Status', 'Amount Paid (INR)'];
      const rows = dateFilteredExpenses.map((e) => [
        e.id,
        normalizeIsoDateOnly(e.isoDate || e.date) || e.date,
        e.payee,
        e.category,
        e.mode,
        e.status || 'PAID',
        Number(e.amount || 0).toFixed(2)
      ]);
      const res = downloadCsvFile(`${slug}-expenses-${dateStamp}.csv`, headers, rows);
      showNotification(`Exported ${res.rowCount} expense record(s) to ${res.filename}.`);
      return;
    }

    if (mode === 'tax-reports') {
      const headers = [
        'Month Name',
        'Active Bookings',
        'Room Nights',
        'Successful Income Excl. Cancelled (INR)',
        'Collected (INR)',
        'Pending Due (INR)',
        'Taxable Turnover (INR)',
        'CGST 2.5% (INR)',
        'SGST 2.5% (INR)',
        'Total GST 5% (INR)',
        'Cancelled Bookings',
        'Cancelled Amount Excluded (INR)'
      ];
      const rows = gstMonthlyReport.monthlyBreakdown.map((m) => [
        m.monthName,
        m.activeCount,
        m.activeNights,
        m.grossRevenue.toFixed(2),
        m.collectedAmount.toFixed(2),
        m.pendingAmount.toFixed(2),
        m.taxableTurnover.toFixed(2),
        m.cgst25.toFixed(2),
        m.sgst25.toFixed(2),
        m.gst5Amount.toFixed(2),
        m.cancelledCount,
        m.cancelledAmount.toFixed(2)
      ]);
      rows.push([
        'TOTAL (FILTERED PERIOD)',
        gstMonthlyReport.totals.activeCount,
        gstMonthlyReport.totals.activeNights,
        gstMonthlyReport.totals.grossRevenue.toFixed(2),
        gstMonthlyReport.totals.collectedAmount.toFixed(2),
        gstMonthlyReport.totals.pendingAmount.toFixed(2),
        gstMonthlyReport.totals.taxableTurnover.toFixed(2),
        gstMonthlyReport.totals.cgst25.toFixed(2),
        gstMonthlyReport.totals.sgst25.toFixed(2),
        gstMonthlyReport.totals.gst5Amount.toFixed(2),
        gstMonthlyReport.totals.cancelledCount,
        gstMonthlyReport.totals.cancelledAmount.toFixed(2)
      ]);
      const res = downloadCsvFile(`${slug}-gst-monthly-statement-${dateStamp}.csv`, headers, rows);
      showNotification(`Exported GST Tax Statement CSV (${res.filename}).`);
      return;
    }

    // Default: Export filtered Cash Book & Tax Invoices (strictly active/non-cancelled)
    const headers = [
      'Invoice ID',
      'Date',
      'Booked Date',
      'Stay Dates',
      'Guest / Client',
      'Phone',
      'Room',
      'Category',
      'SAC Code',
      'Taxable Subtotal (INR)',
      'CGST 2.5% (INR)',
      'SGST 2.5% (INR)',
      'Total Amount (INR)',
      'Paid (INR)',
      'Balance Due (INR)',
      'Payment Mode',
      'Status',
      'Booking Site',
      'Raw Source'
    ];
    const rows = filteredInvoices.map((inv) => [
      inv.id,
      inv.isoDate || inv.date || '',
      inv.bookedDate || '',
      inv.stayRange || '',
      inv.clientName || '',
      inv.clientPhone || '',
      inv.room || '',
      inv.category || '',
      inv.sacCode || '9963',
      Number(inv.subtotal || 0).toFixed(2),
      Number(inv.cgst || 0).toFixed(2),
      Number(inv.sgst || 0).toFixed(2),
      Number(inv.total || 0).toFixed(2),
      Number(inv.paid || 0).toFixed(2),
      Number(inv.due || 0).toFixed(2),
      inv.paymentMode || '',
      inv.status || '',
      inv.bookingSite || 'Direct Booking',
      inv.source || ''
    ]);
    const res = downloadCsvFile(`${slug}-invoices-${dateStamp}.csv`, headers, rows);
    showNotification(`Exported ${res.rowCount} invoice(s) to ${res.filename}.`);
  };

  const handlePrintOfficialTaxStatement = () => {
    const hotelDisplay = currentHotel?.name || 'Hotel Property';
    const gstinDisplay = currentHotel?.gstin || '29AAACH7409R1ZZ';

    openPrintableDocument({
      title: 'Official GST Tax Statement',
      subtitle: 'GSTR-1 & GSTR-3B Compliance Report (5% Unified GST)',
      hotelName: hotelDisplay,
      hotelSubtext: `GSTIN: ${gstinDisplay}${currentHotel?.address ? ` • ${currentHotel.address}` : ''}`,
      metaPairs: [
        { label: 'Statement Period', value: periodFilterLabel },
        { label: 'Booking Site', value: sourceFilter === 'ALL' ? 'All Booking Sites' : sourceFilter },
        { label: 'Active Invoices', value: `${dateFilteredInvoices.length} Bills (Cancelled Excluded)` },
        { label: 'Cancelled Excluded', value: `${gstMonthlyReport.totals.cancelledCount} (₹${gstMonthlyReport.totals.cancelledAmount.toLocaleString('en-IN')})` }
      ],
      kpis: [
        { label: 'Total Revenue Billed', value: `₹${totalBilled.toLocaleString('en-IN')}`, sub: 'Successful bookings + custom bills' },
        { label: 'Collections Received', value: `₹${totalCollected.toLocaleString('en-IN')}`, sub: `Due: ₹${totalReceivables.toLocaleString('en-IN')}` },
        { label: 'Total Output GST (5%)', value: `₹${gstBreakdown.totalOutputGst.toLocaleString('en-IN')}`, sub: `ITC Offset: ₹${gstBreakdown.inputTaxCredit.toLocaleString('en-IN')}` },
        { label: 'Net GST Payable', value: `₹${gstBreakdown.netGstPayable.toLocaleString('en-IN')}`, sub: 'CGST 2.5% + SGST 2.5%' }
      ],
      sections: [
        {
          title: '1. SAC Master Tax Summary (5% GST = 2.5% CGST + 2.5% SGST)',
          note: 'Standardized SAC rate schedule',
          headers: ['SAC Code & Head', 'GST Rate', 'Taxable Turnover', 'CGST (2.5%)', 'SGST (2.5%)', 'Total Output Tax'],
          align: ['left', 'center', 'right', 'right', 'right', 'right'],
          rows: [
            [
              'SAC 9963: Hotel Room Stays',
              '5%',
              `₹${gstBreakdown.roomTaxable.toLocaleString('en-IN')}`,
              `₹${gstBreakdown.roomCGST.toLocaleString('en-IN')}`,
              `₹${gstBreakdown.roomSGST.toLocaleString('en-IN')}`,
              `₹${(gstBreakdown.roomCGST + gstBreakdown.roomSGST).toLocaleString('en-IN')}`
            ],
            [
              'SAC 996331: Restaurant & F&B',
              '5%',
              `₹${gstBreakdown.fnbTaxable.toLocaleString('en-IN')}`,
              `₹${gstBreakdown.fnbCGST.toLocaleString('en-IN')}`,
              `₹${gstBreakdown.fnbSGST.toLocaleString('en-IN')}`,
              `₹${(gstBreakdown.fnbCGST + gstBreakdown.fnbSGST).toLocaleString('en-IN')}`
            ],
            [
              'SAC 9985: Banquets & Events',
              '5%',
              `₹${gstBreakdown.banquetTaxable.toLocaleString('en-IN')}`,
              `₹${gstBreakdown.banquetCGST.toLocaleString('en-IN')}`,
              `₹${gstBreakdown.banquetSGST.toLocaleString('en-IN')}`,
              `₹${(gstBreakdown.banquetCGST + gstBreakdown.banquetSGST).toLocaleString('en-IN')}`
            ]
          ]
        },
        {
          title: '2. Month-Wise Income (Excl. Cancelled) & Cancelled Summary',
          note: 'Accrued income strictly excludes cancelled & no-show bookings',
          headers: ['Month Name', 'Bookings', 'Nights', 'Income (Excl. Canc.)', 'Collected', '5% GST', 'Cancelled (Excluded)'],
          align: ['left', 'center', 'center', 'right', 'right', 'right', 'right'],
          rows: gstMonthlyReport.monthlyBreakdown.map((m) => [
            m.monthName,
            m.activeCount,
            m.activeNights,
            `₹${m.grossRevenue.toLocaleString('en-IN')}`,
            `₹${m.collectedAmount.toLocaleString('en-IN')}`,
            `₹${m.gst5Amount.toLocaleString('en-IN')}`,
            `${m.cancelledCount} (₹${m.cancelledAmount.toLocaleString('en-IN')})`
          ])
        },
        {
          title: '3. Itemized Active Tax Invoices',
          note: `${dateFilteredInvoices.length} active record(s)`,
          headers: ['Invoice #', 'Date / Stay', 'Guest / Client', 'Particulars (SAC)', 'Taxable', 'CGST 2.5%', 'SGST 2.5%', 'Total', 'Status'],
          align: ['left', 'left', 'left', 'left', 'right', 'right', 'right', 'right', 'center'],
          rows: dateFilteredInvoices.map((inv) => [
            inv.id,
            inv.stayRange ? `${inv.isoDate || inv.date} (${inv.stayRange})` : inv.isoDate || inv.date,
            `${inv.clientName}${inv.room ? ` (R${inv.room})` : ''}`,
            `${inv.category} (${inv.sacCode || '9963'})`,
            `₹${Number(inv.subtotal || 0).toLocaleString('en-IN')}`,
            `₹${Number(inv.cgst || 0).toLocaleString('en-IN')}`,
            `₹${Number(inv.sgst || 0).toLocaleString('en-IN')}`,
            `₹${Number(inv.total || 0).toLocaleString('en-IN')}`,
            inv.status
          ])
        },
        ...(dateFilteredExpenses.length > 0
          ? [
              {
                title: '4. Recorded Expense Vouchers (ITC Basis)',
                note: `${dateFilteredExpenses.length} voucher(s)`,
                headers: ['Voucher #', 'Date', 'Payee', 'Head', 'Mode', 'Amount Paid'],
                align: ['left', 'left', 'left', 'left', 'center', 'right'],
                rows: dateFilteredExpenses.map((e) => [
                  e.id,
                  e.date,
                  e.payee,
                  e.category,
                  e.mode,
                  `₹${Number(e.amount || 0).toLocaleString('en-IN')}`
                ])
              }
            ]
          : [])
      ]
    });
  };

  const handlePrintSingleTaxInvoice = (inv) => {
    if (!inv) return;
    openPrintableDocument({
      title: `Tax Invoice #${inv.id}`,
      subtitle: 'Official GST Invoice / Guest Folio Copy (5% GST)',
      hotelName: currentHotel?.name || 'Hotel Property',
      hotelSubtext: `GSTIN: ${currentHotel?.gstin || '29AAACH7409R1ZZ'}`,
      metaPairs: [
        { label: 'Billed To', value: inv.clientName || 'Valued Guest' },
        { label: 'Contact', value: inv.clientPhone || '—' },
        { label: 'Invoice Date', value: inv.isoDate || inv.date || '—' },
        { label: 'Stay / Room', value: inv.stayRange ? `${inv.stayRange}${inv.room ? ` • R${inv.room}` : ''}` : inv.room ? `Room ${inv.room}` : 'Direct Bill' }
      ],
      kpis: [
        { label: 'Taxable Value', value: `₹${Number(inv.subtotal || 0).toLocaleString('en-IN')}` },
        { label: 'CGST @ 2.5%', value: `₹${Number(inv.cgst || 0).toLocaleString('en-IN')}` },
        { label: 'SGST @ 2.5%', value: `₹${Number(inv.sgst || 0).toLocaleString('en-IN')}` },
        { label: 'Total Payable', value: `₹${Number(inv.total || 0).toLocaleString('en-IN')}`, sub: `Paid (${inv.paymentMode || 'UPI'}): ₹${Number(inv.paid || 0).toLocaleString('en-IN')}` }
      ],
      sections: [
        {
          title: 'Invoice Particulars Breakdown',
          headers: ['SAC Code', 'Particulars / Description', 'Taxable Subtotal', 'CGST (2.5%)', 'SGST (2.5%)', 'Invoice Total', 'Status'],
          align: ['center', 'left', 'right', 'right', 'right', 'right', 'center'],
          rows: [
            [
              inv.sacCode || '9963',
              inv.category || 'Room Stay Accommodation',
              `₹${Number(inv.subtotal || 0).toLocaleString('en-IN')}`,
              `₹${Number(inv.cgst || 0).toLocaleString('en-IN')}`,
              `₹${Number(inv.sgst || 0).toLocaleString('en-IN')}`,
              `₹${Number(inv.total || 0).toLocaleString('en-IN')}`,
              inv.status || 'PAID'
            ]
          ]
        }
      ]
    });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">

      {/* 1. Header Banner */}
        <div className="bg-gradient-to-r from-[#173024] via-[#204231] to-[#2b5943] rounded-2xl p-6 text-white shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                ACCOUNTS & FINANCIAL CONTROLS
              </span>
              <span className="text-xs text-emerald-200/80 font-mono">• AuraStay Module</span>
            </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mt-1">
                Accounts, Billing & GST Compliance
              </h1>
                <p className="text-xs text-emerald-200 mt-1 max-w-xl leading-relaxed">
                  Live folio ledgers, cash drawer settlement, automated CGST/SGST tax calculations, and official GST filing statements.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeTab === 'invoices' && (
                  <button
                    onClick={() => setIsGenerateInvoiceModalOpen(true)}
                    className="h-10 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center space-x-2 transition shadow-sm cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Generate Tax Invoice</span>
                  </button>
                )}

                {activeTab === 'expenses' && (
                  <button
                    onClick={() => setIsAddExpenseModalOpen(true)}
                    className="h-10 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center space-x-2 transition shadow-sm cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Record Expense Voucher</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleExportCsv(activeTab)}
                  className="h-10 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 font-bold text-xs flex items-center space-x-2 transition shadow-sm cursor-pointer"
                  title="Download CSV for current tab / filtered period"
                >
                  <Download className="w-4 h-4 text-emerald-300" />
                  <span>Export CSV</span>
                </button>

                {activeTab === 'tax-reports' && (
                  <button
                    onClick={handlePrintOfficialTaxStatement}
                    className="h-10 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center space-x-2 transition shadow-sm cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print Official Tax Statement</span>
                  </button>
                )}
              </div>
          </div>

          {/* 2. Top Financial KPI Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {/* Card 1: Total Revenue Billed */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm hover:shadow transition flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Revenue Billed</span>
                  <div className="w-8 h-8 rounded-xl bg-slate-100/80 border border-slate-200/60 flex items-center justify-center">
                    <Receipt className="w-4 h-4 text-slate-700" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-black text-slate-900 tracking-tight font-mono">₹{totalBilled.toLocaleString('en-IN')}</div>
                  <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-medium text-slate-500">
                    <span>Rooms, F&B & Banquets</span>
                  </div>
                </div>
              </div>

                {/* Card 2: Collections Received */}
                <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm hover:shadow transition flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Collections Received</span>
                    <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center">
                      <Wallet className="w-4 h-4 text-emerald-600" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="text-2xl font-black text-slate-900 tracking-tight font-mono">₹{totalCollected.toLocaleString('en-IN')}</div>
                    <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-semibold text-emerald-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                      <span>Cleared in Bank / Drawer</span>
                    </div>
                  </div>
                </div>

                  {/* Card 3: Accounts Receivable (Due) */}
                  <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm hover:shadow transition flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Accounts Receivable (Due)</span>
                      <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center">
                        <Clock className="w-4 h-4 text-amber-600" />
                      </div>
                    </div>
                    <div className="mt-3">
                      <div className="text-2xl font-black text-slate-900 tracking-tight font-mono">₹{totalReceivables.toLocaleString('en-IN')}</div>
                      <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-semibold text-amber-700">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                        <span>Pending settlement</span>
                      </div>
                    </div>
                  </div>

                    {/* Card 4: Hotel Expenses */}
                    <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm hover:shadow transition flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Hotel Expenses</span>
                        <div className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center">
                          <ArrowDownRight className="w-4 h-4 text-rose-600" />
                        </div>
                      </div>
                      <div className="mt-3">
                        <div className="text-2xl font-black text-slate-900 tracking-tight font-mono">₹{totalExpenses.toLocaleString('en-IN')}</div>
                        <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-medium text-slate-500">
                          <span>Utilities & maintenance</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Month-Wise Income Breakdown, Cancelled Bookings Register & Shared Date Filters */}
                  <MonthlyRevenueBreakdownCard
                    reservations={reservations}
                    title="Month-Wise Income & Cancelled Register"
                    subtitle="Select any Month Name, Booking Site, or From/To Dates below to filter Cash Book Invoices, Expenses, and 5% GST Reports"
                    selectedMonth={selectedMonth}
                    onSelectMonth={(m) => { setSelectedMonth(m); setCurrentPage(1); }}
                    fromDate={fromDate}
                    onFromDateChange={(d) => { setFromDate(d); setCurrentPage(1); }}
                    toDate={toDate}
                    onToDateChange={(d) => { setToDate(d); setCurrentPage(1); }}
                    dateBasis={dateBasis}
                    onDateBasisChange={(b) => { setDateBasis(b); setCurrentPage(1); }}
                    bookingSite={sourceFilter}
                    onBookingSiteChange={(s) => { setSourceFilter(s); setCurrentPage(1); }}
                  />

                  {/* 3. Navigation Sub-Tabs */}
                    <div className="bg-white rounded-2xl p-1.5 border border-slate-200/90 shadow-sm flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          onClick={() => handleTabChange('invoices')}
                          className={`px-4 py-2.5 rounded-xl font-bold text-xs transition flex items-center justify-center gap-2 shrink-0 cursor-pointer ${activeTab === 'invoices'
                              ? 'bg-[#204231] text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                            }`}
                        >
                          <Receipt className="w-4 h-4" />
                          <span>Cash Book & Invoices ({dateFilteredInvoices.length})</span>
                        </button>

                        <button
                          onClick={() => handleTabChange('expenses')}
                          className={`px-4 py-2.5 rounded-xl font-bold text-xs transition flex items-center justify-center gap-2 shrink-0 cursor-pointer ${activeTab === 'expenses'
                              ? 'bg-[#204231] text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                            }`}
                        >
                          <Wallet className="w-4 h-4" />
                          <span>General Ledger & Expenses ({dateFilteredExpenses.length})</span>
                        </button>

                        <button
                          onClick={() => handleTabChange('tax-reports')}
                          className={`px-4 py-2.5 rounded-xl font-bold text-xs transition flex items-center justify-center gap-2 shrink-0 cursor-pointer ${activeTab === 'tax-reports'
                              ? 'bg-[#204231] text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                            }`}
                        >
                          <Percent className="w-4 h-4" />
                          <span>GST Tax Reports & Balance Sheet</span>
                        </button>
                      </div>

                      {/* Right status indicator */}
                      <div className="hidden sm:flex items-center gap-2 pr-3 text-[11px] font-semibold text-slate-500">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        <span>Financial Ledger In Sync</span>
                      </div>
                    </div>

                    {/* ========================================================================= */}
                    {/* TAB 1: CASH BOOK & INVOICES */}
                    {/* ========================================================================= */}
                    {activeTab === 'invoices' && (
                      <div className="space-y-4">
                        <div className="bg-white rounded-2xl p-4 border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-2xs">
                          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                            <div className="relative flex-1 min-w-[200px] sm:w-60">
                              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                              <input
                                type="text"
                                placeholder="Search invoice #, client, or phone..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                              />
                            </div>

                            <select
                              value={statusFilter}
                              onChange={(e) => setStatusFilter(e.target.value)}
                              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 outline-none cursor-pointer"
                              title="Filter by Payment Status"
                            >
                              <option value="ALL">All Payments</option>
                              <option value="PAID">Settled (Paid)</option>
                              <option value="PENDING">Pending (Due)</option>
                              <option value="PARTIAL">Partial</option>
                            </select>

                            <select
                              value={sourceFilter}
                              onChange={(e) => setSourceFilter(e.target.value)}
                              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 outline-none cursor-pointer"
                              title="Filter by Booking Site / Channel"
                            >
                              <option value="ALL">All Booking Sites ({availableBookingSites.length})</option>
                              {availableBookingSites.map((site) => (
                                <option key={site} value={site}>
                                  {site}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
                            <span>
                              Showing {filteredInvoices.length} of {dateFilteredInvoices.length} active invoices
                              {sourceFilter !== 'ALL' ? ` • Site: ${sourceFilter}` : ''}
                            </span>
                            {filteredInvoices.length > 0 && (
                              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono font-bold text-[11px]">
                                ₹{filteredInvoices.reduce((s, i) => s + (i.total || 0), 0).toLocaleString('en-IN')}
                              </span>
                            )}
                          </div>
                        </div>

                        {filteredInvoices.length === 0 ? (
                          <div className="bg-white rounded-3xl p-12 text-center border border-slate-200/80 shadow-xs">
                            <div className="w-16 h-16 rounded-3xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto mb-3">
                              <Receipt className="w-8 h-8" />
                            </div>
                            <h3 className="text-lg font-bold text-slate-800">No Invoices or Folios Found</h3>
                            <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                              No billing transactions recorded yet. Invoices populate automatically when guests book rooms, or you can generate manual tax bills.
                            </p>
                            <button
                              onClick={() => setIsGenerateInvoiceModalOpen(true)}
                              className="mt-4 px-4 py-2 bg-[#204231] text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
                            >
                              + Generate Tax Invoice
                            </button>
                          </div>
                        ) : (
                          <div className="bg-white rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                                  <tr>
                                    <th className="py-3.5 px-4">Invoice #</th>
                                    <th className="py-3.5 px-4">Date / Stay</th>
                                    <th className="py-3.5 px-4">Client / Guest</th>
                                    <th className="py-3.5 px-4">Particulars</th>
                                    <th className="py-3.5 px-4">SAC Code</th>
                                    <th className="py-3.5 px-4">Subtotal</th>
                                    <th className="py-3.5 px-4">CGST (2.5%)</th>
                                    <th className="py-3.5 px-4">SGST (2.5%)</th>
                                    <th className="py-3.5 px-4">Total Amount</th>
                                    <th className="py-3.5 px-4">Paid Mode</th>
                                    <th className="py-3.5 px-4">Status</th>
                                    <th className="py-3.5 px-4 text-right">Actions</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {paginatedInvoices.map(inv => (
                                    <tr key={inv.id} className="hover:bg-slate-50/60 transition">
                                      <td className="py-3.5 px-4 font-mono font-bold text-emerald-950">{inv.id}</td>
                                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                                        <span className="font-bold text-slate-900">{inv.isoDate || inv.date}</span>
                                        {inv.stayRange && (
                                          <span className="block text-[10px] text-slate-400">{inv.stayRange}</span>
                                        )}
                                      </td>
                                      <td className="py-3.5 px-4 font-bold text-slate-900">
                                        {inv.clientName}
                                        {inv.room && <span className="block text-[10px] text-sky-700 font-normal">Room {inv.room}</span>}
                                      </td>
                                      <td className="py-3.5 px-4 text-slate-600">
                                        <span>{inv.category}</span>
                                        {inv.bookingSite && (
                                          <span className="mt-0.5 block">
                                            <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9.5px] font-bold">
                                              {inv.bookingSite}
                                            </span>
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-3.5 px-4 font-mono text-slate-500">{inv.sacCode || '9963'}</td>
                                      <td className="py-3.5 px-4 font-mono text-slate-800">₹{inv.subtotal.toLocaleString()}</td>
                                      <td className="py-3.5 px-4 font-mono text-slate-500">₹{inv.cgst.toLocaleString()}</td>
                                      <td className="py-3.5 px-4 font-mono text-slate-500">₹{inv.sgst.toLocaleString()}</td>
                                      <td className="py-3.5 px-4 font-mono font-black text-slate-900 text-sm">₹{inv.total.toLocaleString()}</td>
                                      <td className="py-3.5 px-4">
                                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold font-mono">
                                          {inv.paymentMode}
                                        </span>
                                      </td>
                                      <td className="py-3.5 px-4">
                                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${inv.status === 'PAID' ? 'bg-emerald-100 text-emerald-800' :
                                            inv.status === 'PARTIAL' ? 'bg-amber-100 text-amber-800' :
                                              'bg-rose-100 text-rose-800'
                                          }`}>
                                          {inv.status}
                                        </span>
                                      </td>
                                      <td className="py-3.5 px-4 text-right space-x-1">
                                        <button
                                          onClick={() => setSelectedInvoiceForPrint(inv)}
                                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg text-xs transition cursor-pointer"
                                        >
                                          Print Tax Bill
                                        </button>
                                        {inv.status !== 'PAID' && !isBookingComSource(inv) && (
                                          <button
                                            onClick={() => handleSettleInvoice(inv)}
                                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs transition cursor-pointer"
                                          >
                                            Settle ✓
                                          </button>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            {filteredInvoices.length > INVOICE_PAGE_SIZE && (
                              <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600">
                                <span>
                                  Showing {(safePage - 1) * INVOICE_PAGE_SIZE + 1} to {Math.min(safePage * INVOICE_PAGE_SIZE, filteredInvoices.length)} of {filteredInvoices.length} invoices
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40 cursor-pointer"
                                  >
                                    Previous
                                  </button>
                                  <span className="font-mono font-bold">Page {safePage} / {totalInvoicePages}</span>
                                  <button
                                    type="button"
                                    disabled={safePage >= totalInvoicePages}
                                    onClick={() => setCurrentPage(p => Math.min(totalInvoicePages, p + 1))}
                                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40 cursor-pointer"
                                  >
                                    Next
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ========================================================================= */}
                    {/* TAB 2: GENERAL LEDGER & EXPENSES */}
                    {/* ========================================================================= */}
                    {activeTab === 'expenses' && (
                      <div className="space-y-4">
                        <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-200">
                          <div>
                            <h3 className="font-bold text-slate-900 text-sm">Hotel Operational Expense Vouchers</h3>
                            <p className="text-xs text-slate-500">Log utility bills, linen laundry, vendor procurement, and property maintenance payouts.</p>
                          </div>
                          <button
                            onClick={() => setIsAddExpenseModalOpen(true)}
                            className="px-3.5 py-2 bg-[#204231] hover:bg-[#173024] text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition shadow-sm cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Record Expense Voucher</span>
                          </button>
                        </div>

                        {expenses.length === 0 ? (
                          <div className="bg-white rounded-3xl p-12 text-center border border-slate-200/80 shadow-xs">
                            <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-700 flex items-center justify-center mx-auto mb-3">
                              <ArrowDownRight className="w-8 h-8" />
                            </div>
                            <h3 className="text-lg font-bold text-slate-800">No Expense Vouchers Recorded</h3>
                            <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                              You haven't logged any property expenses yet. Click below to record utility bills, laundry, or vendor disbursements.
                            </p>
                            <button
                              onClick={() => setIsAddExpenseModalOpen(true)}
                              className="mt-4 px-4 py-2 bg-[#204231] text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
                            >
                              + Record Expense Voucher
                            </button>
                          </div>
                        ) : (
                          <div className="bg-white rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                                  <tr>
                                    <th className="py-3.5 px-4">Voucher ID</th>
                                    <th className="py-3.5 px-4">Payee / Vendor</th>
                                    <th className="py-3.5 px-4">Expense Head</th>
                                    <th className="py-3.5 px-4">Payment Mode</th>
                                    <th className="py-3.5 px-4">Disbursement Date</th>
                                    <th className="py-3.5 px-4">Status</th>
                                    <th className="py-3.5 px-4 text-right">Amount Paid</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {dateFilteredExpenses.map(e => (
                                    <tr key={e.id} className="hover:bg-slate-50/60 transition">
                                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900">{e.id}</td>
                                      <td className="py-3.5 px-4 font-bold text-slate-900">{e.payee}</td>
                                      <td className="py-3.5 px-4 text-slate-600">{e.category}</td>
                                      <td className="py-3.5 px-4 font-mono text-slate-700">{e.mode}</td>
                                      <td className="py-3.5 px-4 font-mono text-slate-500">{e.date}</td>
                                      <td className="py-3.5 px-4">
                                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                          CLEARED ✓
                                        </span>
                                      </td>
                                      <td className="py-3.5 px-4 text-right font-mono font-black text-rose-700 text-sm">
                                        -₹{e.amount.toLocaleString()}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            {filteredInvoices.length > INVOICE_PAGE_SIZE && (
                              <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600">
                                <span>
                                  Showing {(safePage - 1) * INVOICE_PAGE_SIZE + 1} to {Math.min(safePage * INVOICE_PAGE_SIZE, filteredInvoices.length)} of {filteredInvoices.length} invoices
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40 cursor-pointer"
                                  >
                                    Previous
                                  </button>
                                  <span className="font-mono font-bold">Page {safePage} / {totalInvoicePages}</span>
                                  <button
                                    type="button"
                                    disabled={safePage >= totalInvoicePages}
                                    onClick={() => setCurrentPage(p => Math.min(totalInvoicePages, p + 1))}
                                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40 cursor-pointer"
                                  >
                                    Next
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ========================================================================= */}
                    {/* TAB 3: GST TAX REPORTS & BALANCE SHEET */}
                    {/* ========================================================================= */}
                    {activeTab === 'tax-reports' && (
                      <div className="space-y-6">
                        <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
                          <div className="flex justify-between items-start">
                            <div>
                              <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider block">GST COMPLIANCE SUMMARY (SAC MASTER)</span>
                              <h3 className="font-bold text-xl text-slate-900 mt-0.5">Goods & Services Tax (GST) Liability</h3>
                              <span className="text-xs text-slate-500">Official SAC Code breakdown for GSTR-1 and GSTR-3B filings.</span>
                            </div>
                            <div className="text-right">
                              <span className="text-[10px] text-slate-400 block font-bold uppercase">Net GST Payable to Govt</span>
                              <span className="font-mono font-black text-2xl text-emerald-800">₹{gstBreakdown.netGstPayable.toLocaleString()}</span>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-100">
                            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-2">
                              <div className="flex justify-between items-center">
                                <span className="font-bold text-slate-900 text-sm">SAC 9963: Hotel Rooms</span>
                                <span className="text-[10px] font-bold px-2 py-0.5 bg-sky-100 text-sky-800 rounded">5% GST</span>
                              </div>
                              <div className="text-xs text-slate-600 space-y-1 pt-1">
                                <div className="flex justify-between">
                                  <span>Taxable Turnover:</span>
                                  <span className="font-mono font-semibold">₹{gstBreakdown.roomTaxable.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>CGST (2.5%):</span>
                                  <span className="font-mono font-semibold">₹{gstBreakdown.roomCGST.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>SGST (2.5%):</span>
                                  <span className="font-mono font-semibold">₹{gstBreakdown.roomSGST.toLocaleString()}</span>
                                </div>
                              </div>
                            </div>

                            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-2">
                              <div className="flex justify-between items-center">
                                <span className="font-bold text-slate-900 text-sm">SAC 996331: Restaurant & F&B</span>
                                <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-100 text-amber-800 rounded">5% GST</span>
                              </div>
                              <div className="text-xs text-slate-600 space-y-1 pt-1">
                                <div className="flex justify-between">
                                  <span>Taxable Turnover:</span>
                                  <span className="font-mono font-semibold">₹{gstBreakdown.fnbTaxable.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>CGST (2.5%):</span>
                                  <span className="font-mono font-semibold">₹{gstBreakdown.fnbCGST.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>SGST (2.5%):</span>
                                  <span className="font-mono font-semibold">₹{gstBreakdown.fnbSGST.toLocaleString()}</span>
                                </div>
                              </div>
                            </div>

                            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-2">
                              <div className="flex justify-between items-center">
                                <span className="font-bold text-slate-900 text-sm">SAC 9985: Banquets & Events</span>
                                <span className="text-[10px] font-bold px-2 py-0.5 bg-purple-100 text-purple-800 rounded">5% GST</span>
                              </div>
                              <div className="text-xs text-slate-600 space-y-1 pt-1">
                                <div className="flex justify-between">
                                  <span>Taxable Turnover:</span>
                                  <span className="font-mono font-semibold">₹{gstBreakdown.banquetTaxable.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>CGST (2.5%):</span>
                                  <span className="font-mono font-semibold">₹{gstBreakdown.banquetCGST.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>SGST (2.5%):</span>
                                  <span className="font-mono font-semibold">₹{gstBreakdown.banquetSGST.toLocaleString()}</span>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="p-4 bg-emerald-50/60 rounded-2xl border border-emerald-100 text-xs flex flex-col sm:flex-row justify-between items-center gap-3">
                            <div>
                              <span className="font-bold text-emerald-950 block">Input Tax Credit (ITC) Offset</span>
                              <span className="text-emerald-800">5% GST credit claimed from vendor expenses and laundry invoices: ₹{gstBreakdown.inputTaxCredit.toLocaleString()}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleExportCsv('tax-reports')}
                                className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl font-bold flex items-center space-x-1.5 transition cursor-pointer"
                              >
                                <Download className="w-4 h-4 text-emerald-700" />
                                <span>Export GST CSV</span>
                              </button>
                              <button
                                type="button"
                                onClick={handlePrintOfficialTaxStatement}
                                className="px-4 py-2 bg-[#204231] hover:bg-[#173024] text-white rounded-xl font-bold flex items-center space-x-1.5 transition cursor-pointer"
                              >
                                <Printer className="w-4 h-4" />
                                <span>Print Official Tax Statement</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* ========================================================================= */}
                    {/* MODAL: GENERATE TAX INVOICE */}
                    {/* ========================================================================= */}
                    {isGenerateInvoiceModalOpen && (
                      <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
                        <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
                          <div className="flex justify-between items-center mb-4">
                            <h3 className="font-bold text-lg text-slate-900">Generate GST Tax Invoice</h3>
                            <button onClick={() => setIsGenerateInvoiceModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          <form onSubmit={handleCreateInvoice} className="space-y-3 text-xs">
                            <div>
                              <label className="block font-bold text-slate-700 mb-1 uppercase text-[10px]">Client / Guest Full Name</label>
                              <input
                                type="text"
                                placeholder="e.g. Anand Murthy"
                                value={invClientName}
                                onChange={(e) => setInvClientName(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                                required
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block font-bold text-slate-700 mb-1 uppercase text-[10px]">Phone Number</label>
                                <input
                                  type="tel"
                                  placeholder="e.g. +91 98765 43210"
                                  value={invPhone}
                                  onChange={(e) => setInvPhone(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                                  required
                                />
                              </div>
                              <div>
                                <label className="block font-bold text-slate-700 mb-1 uppercase text-[10px]">Particulars Category</label>
                                <select
                                  value={invCategory}
                                  onChange={(e) => setInvCategory(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                >
                                  <option value="Room Stay Accommodation">Room Stay Accommodation</option>
                                  <option value="Restaurant & F&B Dining">Restaurant & F&B Dining</option>
                                  <option value="Banquet & Events">Banquet & Events</option>
                                  <option value="Laundry & Spa Services">Laundry & Spa Services</option>
                                </select>
                              </div>
                            </div>

                            <div>
                              <label className="block font-bold text-slate-700 mb-1 uppercase text-[10px]">Taxable Amount (₹)</label>
                              <input
                                type="number"
                                value={invSubtotal}
                                onChange={(e) => setInvSubtotal(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-base"
                                required
                              />
                            </div>

                            <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100 text-xs space-y-1">
                              <div className="flex justify-between">
                                <span>CGST (2.5%):</span>
                                <span className="font-mono">₹{Math.round(Number(invSubtotal) * 0.025)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>SGST (2.5%):</span>
                                <span className="font-mono">₹{Math.round(Number(invSubtotal) * 0.025)}</span>
                              </div>
                              <div className="flex justify-between font-bold text-slate-900 border-t border-slate-200 pt-1 mt-1">
                                <span>Total Payable:</span>
                                <span className="font-mono">₹{Math.round(Number(invSubtotal) * 1.05)}</span>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block font-bold text-slate-700 mb-1 uppercase text-[10px]">Payment Mode</label>
                                <select
                                  value={invPaymentMode}
                                  onChange={(e) => setInvPaymentMode(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                >
                                  <option value="UPI">UPI / QR Code</option>
                                  <option value="Card">Credit / Debit Card</option>
                                  <option value="Cash">Cash in Drawer</option>
                                  <option value="Bank NEFT">Bank NEFT / RTGS</option>
                                </select>
                              </div>

                              <div>
                                <label className="block font-bold text-slate-700 mb-1 uppercase text-[10px]">Payment Status</label>
                                <select
                                  value={invStatus}
                                  onChange={(e) => setInvStatus(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                >
                                  <option value="PAID">Paid in Full</option>
                                  <option value="PENDING">Pending (Credit)</option>
                                </select>
                              </div>
                            </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => setIsGenerateInvoiceModalOpen(false)}
                                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="px-4 py-2 rounded-xl bg-[#204231] hover:bg-[#173024] text-white font-bold shadow-md cursor-pointer"
                              >
                                Generate Invoice
                              </button>
                            </div>
                          </form>
                        </div>
                      </div>
                    )}

                    {/* ========================================================================= */}
                    {/* MODAL: ADD EXPENSE VOUCHER */}
                    {/* ========================================================================= */}
                    {isAddExpenseModalOpen && (
                      <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
                        <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
                          <div className="flex justify-between items-center mb-4">
                            <h3 className="font-bold text-lg text-slate-900">Record Hotel Expense</h3>
                            <button onClick={() => setIsAddExpenseModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          <form onSubmit={handleAddExpense} className="space-y-3 text-xs">
                            <div>
                              <label className="block font-bold text-slate-700 mb-1 uppercase text-[10px]">Payee / Vendor Name</label>
                              <input
                                type="text"
                                placeholder="e.g. BESCOM Electricity, CleanWash Laundry"
                                value={expPayee}
                                onChange={(e) => setExpPayee(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                                required
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block font-bold text-slate-700 mb-1 uppercase text-[10px]">Expense Head</label>
                                <select
                                  value={expCategory}
                                  onChange={(e) => setExpCategory(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                >
                                  <option value="Utility Bills">Utility Bills</option>
                                  <option value="Linen Laundry">Linen Laundry</option>
                                  <option value="F&B Provisions">F&B Provisions</option>
                                  <option value="Property Maintenance">Property Maintenance</option>
                                  <option value="Staff Welfare">Staff Welfare</option>
                                </select>
                              </div>

                              <div>
                                <label className="block font-bold text-slate-700 mb-1 uppercase text-[10px]">Disbursement Mode</label>
                                <select
                                  value={expMode}
                                  onChange={(e) => setExpMode(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                >
                                  <option value="UPI">UPI</option>
                                  <option value="Bank NEFT">Bank NEFT</option>
                                  <option value="Company Card">Company Card</option>
                                  <option value="Petty Cash">Petty Cash</option>
                                </select>
                              </div>
                            </div>

                            <div>
                              <label className="block font-bold text-slate-700 mb-1 uppercase text-[10px]">Amount Paid (₹)</label>
                              <input
                                type="number"
                                value={expAmount}
                                onChange={(e) => setExpAmount(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-base text-rose-700"
                                required
                              />
                            </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => setIsAddExpenseModalOpen(false)}
                                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="px-4 py-2 rounded-xl bg-[#204231] hover:bg-[#173024] text-white font-bold shadow-md cursor-pointer"
                              >
                                Save Voucher
                              </button>
                            </div>
                          </form>
                        </div>
                      </div>
                    )}

                    {/* ========================================================================= */}
                    {/* MODAL: PRINTABLE GST TAX INVOICE */}
                    {/* ========================================================================= */}
                    {selectedInvoiceForPrint && (
                      <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
                        <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
                          <div className="flex justify-between items-start pb-4 border-b border-slate-100">
                            <div>
                              <span className="text-[10px] font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded">
                                TAX INVOICE / GUEST FOLIO
                              </span>
                                <h3 className="font-bold text-xl text-slate-900 mt-1">
                                  Invoice #{selectedInvoiceForPrint.id}
                                </h3>
                                <span className="text-xs text-slate-500 font-semibold">{currentHotel.name} • GSTIN: 29AAACH7409R1ZZ</span>
                            </div>
                            <button onClick={() => setSelectedInvoiceForPrint(null)} className="text-slate-400 hover:text-slate-600">
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          <div className="py-4 space-y-3 text-xs">
                            <div className="flex justify-between py-1 border-b border-slate-100">
                              <span className="text-slate-500 font-medium">Billed To (Guest):</span>
                              <span className="font-bold text-slate-900">{selectedInvoiceForPrint.clientName}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-slate-100">
                              <span className="text-slate-500 font-medium">Contact:</span>
                              <span className="font-mono text-slate-900">{selectedInvoiceForPrint.clientPhone}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-slate-100">
                              <span className="text-slate-500 font-medium">Service Particulars:</span>
                              <span className="font-bold text-slate-800">{selectedInvoiceForPrint.category} (SAC {selectedInvoiceForPrint.sacCode || '9963'})</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-slate-100">
                              <span className="text-slate-500 font-medium">Invoice Date:</span>
                              <span className="font-mono text-slate-900">{selectedInvoiceForPrint.date}</span>
                            </div>

                            <div className="pt-2 space-y-1">
                              <div className="flex justify-between py-1">
                                <span className="text-slate-600">Taxable Subtotal:</span>
                                <span className="font-mono font-bold">₹{selectedInvoiceForPrint.subtotal.toLocaleString()}</span>
                              </div>
                              <div className="flex justify-between py-1 text-slate-500">
                                <span>Central GST (CGST @ 2.5%):</span>
                                <span className="font-mono">₹{selectedInvoiceForPrint.cgst.toLocaleString()}</span>
                              </div>
                              <div className="flex justify-between py-1 text-slate-500">
                                <span>State GST (SGST @ 2.5%):</span>
                                <span className="font-mono">₹{selectedInvoiceForPrint.sgst.toLocaleString()}</span>
                              </div>
                              <div className="flex justify-between py-2 border-t border-slate-200 font-black text-sm text-slate-900">
                                <span>Total Invoice Value:</span>
                                <span className="font-mono">₹{selectedInvoiceForPrint.total.toLocaleString()}</span>
                              </div>
                              <div className="flex justify-between py-1 text-emerald-800 font-bold">
                                <span>Amount Paid ({selectedInvoiceForPrint.paymentMode}):</span>
                                <span className="font-mono">₹{selectedInvoiceForPrint.paid.toLocaleString()}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => handlePrintSingleTaxInvoice(selectedInvoiceForPrint)}
                              className="px-4 py-2 bg-[#204231] hover:bg-[#173024] text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition shadow-sm cursor-pointer"
                            >
                              <Printer className="w-4 h-4" />
                              <span>Print Official GST Bill</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                  </div>
                  );
}
