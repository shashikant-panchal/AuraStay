import React, { useMemo, useState } from 'react';
import {
  Calendar,
  TrendingUp,
  XCircle,
  Filter,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Percent,
  CheckCircle2,
  Download,
  Printer
} from 'lucide-react';
import { summarizeRevenueByMonth } from '../../utils/bookingHelpers';
import { downloadCsvFile, openPrintableDocument } from '../../utils/exportPrintHelpers';

export default function MonthlyRevenueBreakdownCard({
  reservations = [],
  title = 'Month-Wise Income & Cancelled Report',
  subtitle = 'Accurate monthly income on successful bookings (excluding cancelled & no-show), 5% GST split, and separate cancelled log',
  selectedMonth: controlledMonth,
  onSelectMonth,
  fromDate: controlledFromDate,
  onFromDateChange,
  toDate: controlledToDate,
  onToDateChange,
  dateBasis: controlledDateBasis,
  onDateBasisChange,
  bookingSite: controlledBookingSite,
  onBookingSiteChange
}) {
  const [internalMonth, setInternalMonth] = useState('ALL');
  const [internalFromDate, setInternalFromDate] = useState('');
  const [internalToDate, setInternalToDate] = useState('');
  const [internalDateBasis, setInternalDateBasis] = useState('CHECK_IN');
  const [internalBookingSite, setInternalBookingSite] = useState('ALL');
  const [showCancelledTable, setShowCancelledTable] = useState(false);

  const selectedMonth = controlledMonth !== undefined ? controlledMonth : internalMonth;
  const setSelectedMonth = onSelectMonth || setInternalMonth;

  const fromDate = controlledFromDate !== undefined ? controlledFromDate : internalFromDate;
  const setFromDate = onFromDateChange || setInternalFromDate;

  const toDate = controlledToDate !== undefined ? controlledToDate : internalToDate;
  const setToDate = onToDateChange || setInternalToDate;

  const dateBasis = controlledDateBasis !== undefined ? controlledDateBasis : internalDateBasis;
  const setDateBasis = onDateBasisChange || setInternalDateBasis;

  const bookingSite = controlledBookingSite !== undefined ? controlledBookingSite : internalBookingSite;
  const setBookingSite = onBookingSiteChange || setInternalBookingSite;

  const report = useMemo(
    () =>
      summarizeRevenueByMonth(reservations, {
        dateBasis,
        selectedMonth,
        fromDate,
        toDate,
        bookingSite
      }),
    [reservations, dateBasis, selectedMonth, fromDate, toDate, bookingSite]
  );

  const hasActiveFilter =
    selectedMonth !== 'ALL' || Boolean(fromDate) || Boolean(toDate) || bookingSite !== 'ALL';

  const resetFilters = () => {
    setSelectedMonth('ALL');
    setFromDate('');
    setToDate('');
    setBookingSite('ALL');
  };

  const handleExportMonthlyCsv = () => {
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
      'Cancelled Value Excluded (INR)'
    ];
    const rows = report.monthlyBreakdown.map((m) => [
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
      'TOTAL (FILTERED)',
      report.totals.activeCount,
      report.totals.activeNights,
      report.totals.grossRevenue.toFixed(2),
      report.totals.collectedAmount.toFixed(2),
      report.totals.pendingAmount.toFixed(2),
      report.totals.taxableTurnover.toFixed(2),
      report.totals.cgst25.toFixed(2),
      report.totals.sgst25.toFixed(2),
      report.totals.gst5Amount.toFixed(2),
      report.totals.cancelledCount,
      report.totals.cancelledAmount.toFixed(2)
    ]);
    downloadCsvFile(`monthly-income-report-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  const handlePrintMonthlySummary = () => {
    openPrintableDocument({
      title,
      subtitle,
      metaPairs: [
        { label: 'Month Filter', value: selectedMonth === 'ALL' ? 'All Months' : selectedMonth },
        { label: 'Date Range', value: fromDate || toDate ? `${fromDate || 'Start'} → ${toDate || 'Present'}` : 'All Dates' },
        { label: 'Date Basis', value: dateBasis === 'BOOKED_ON' ? 'Booked Date' : 'Stay Month (Check-In)' },
        { label: 'Cancelled Excluded', value: `${report.totals.cancelledCount} (₹${report.totals.cancelledAmount.toLocaleString('en-IN')})` }
      ],
      kpis: [
        { label: 'Successful Income', value: `₹${report.totals.grossRevenue.toLocaleString('en-IN')}`, sub: `${report.totals.activeCount} active stays • ${report.totals.activeNights} nights` },
        { label: 'Collected', value: `₹${report.totals.collectedAmount.toLocaleString('en-IN')}`, sub: `Due: ₹${report.totals.pendingAmount.toLocaleString('en-IN')}` },
        { label: '5% GST Liability', value: `₹${report.totals.gst5Amount.toLocaleString('en-IN')}`, sub: `CGST ₹${report.totals.cgst25.toLocaleString('en-IN')} + SGST ₹${report.totals.sgst25.toLocaleString('en-IN')}` },
        { label: 'Cancelled (Excluded)', value: `${report.totals.cancelledCount}`, sub: `₹${report.totals.cancelledAmount.toLocaleString('en-IN')}` }
      ],
      sections: [
        {
          title: 'Month-Wise Income Breakdown',
          headers: ['Month Name', 'Bookings', 'Nights', 'Income (Excl. Canc.)', 'Collected', 'Pending', '5% GST', 'Cancelled (Excluded)'],
          align: ['left', 'center', 'center', 'right', 'right', 'right', 'right', 'right'],
          rows: report.monthlyBreakdown.map((m) => [
            m.monthName,
            m.activeCount,
            m.activeNights,
            `₹${m.grossRevenue.toLocaleString('en-IN')}`,
            `₹${m.collectedAmount.toLocaleString('en-IN')}`,
            `₹${m.pendingAmount.toLocaleString('en-IN')}`,
            `₹${m.gst5Amount.toLocaleString('en-IN')}`,
            `${m.cancelledCount} (₹${m.cancelledAmount.toLocaleString('en-IN')})`
          ])
        },
        ...(report.cancelledBookings.length > 0
          ? [
              {
                title: 'Cancelled Bookings Register (Excluded from Income)',
                headers: ['Booking ID', 'Guest', 'Stay Dates', 'Month', 'Source', 'Cancelled Amount'],
                align: ['left', 'left', 'left', 'left', 'left', 'right'],
                rows: report.cancelledBookings.map((c) => [
                  c.id,
                  c.guest || 'Guest',
                  `${c.checkIn || c.check_in} → ${c.checkOut || c.check_out}`,
                  c.monthName,
                  c.source || 'Direct',
                  `₹${c.cancelledAmount.toLocaleString('en-IN')}`
                ])
              }
            ]
          : [])
      ]
    });
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-200/80 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.05)] p-5 md:p-6 space-y-5">
      {/* Header & Date / Month Filters */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 tracking-tight">{title}</h3>
              <p className="text-[11px] text-slate-500">{subtitle}</p>
            </div>
          </div>
        </div>

        {/* Client-side Filter Controls (0 extra API calls) */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Date Basis Switcher */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setDateBasis('CHECK_IN')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                dateBasis === 'CHECK_IN' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Group monthly income by Stay Check-In Date"
            >
              Stay Month (Check-In)
            </button>
            <button
              type="button"
              onClick={() => setDateBasis('BOOKED_ON')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                dateBasis === 'BOOKED_ON' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Group monthly income by Booking Created Date"
            >
              Booked Date
            </button>
          </div>

          {/* Booking Site Filter Dropdown */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
            <select
              value={bookingSite}
              onChange={(e) => setBookingSite(e.target.value)}
              className="bg-transparent font-bold text-slate-800 text-xs outline-none cursor-pointer"
              title="Filter by Booking Site / Channel"
            >
              <option value="ALL">All Booking Sites ({report.availableSites.length})</option>
              {report.availableSites.map((site) => (
                <option key={site} value={site}>
                  {site}
                </option>
              ))}
            </select>
          </div>

          {/* Month Filter Dropdown */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-500" />
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bg-transparent font-bold text-slate-800 text-xs outline-none cursor-pointer"
            >
              <option value="ALL">All Months ({report.availableMonths.length})</option>
              {report.availableMonths.map((m) => (
                <option key={m.monthKey} value={m.monthKey}>
                  {m.monthName}
                </option>
              ))}
            </select>
          </div>

          {/* Custom Date Range Filters */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1">
            <Filter className="w-3 h-3 text-slate-400" />
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="bg-transparent text-[11px] font-mono font-semibold text-slate-700 outline-none"
              title="Filter From Date"
            />
            <span className="text-slate-400">→</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="bg-transparent text-[11px] font-mono font-semibold text-slate-700 outline-none"
              title="Filter To Date"
            />
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer transition"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportMonthlyCsv}
            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer transition shadow-2xs"
            title="Export Monthly Income & Cancelled Report to CSV"
          >
            <Download className="w-3 h-3 text-emerald-600" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={handlePrintMonthlySummary}
            className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer transition shadow-2xs"
            title="Print Official Monthly Income & Tax Statement"
          >
            <Printer className="w-3 h-3" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl p-4 bg-emerald-50/60 border border-emerald-200/80">
          <div className="flex items-center justify-between text-emerald-800">
            <span className="text-[10px] font-black uppercase tracking-wider">Successful Booking Income</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-black font-mono text-emerald-950 mt-1.5">
            ₹{report.totals.grossRevenue.toLocaleString('en-IN')}
          </div>
          <p className="text-[11px] text-emerald-800 font-semibold mt-1">
            {report.totals.activeCount} active room stays • {report.totals.activeNights} nights (Cancelled Excluded)
          </p>
        </div>

        <div className="rounded-2xl p-4 bg-sky-50/60 border border-sky-200/80">
          <span className="text-[10px] font-black uppercase tracking-wider text-sky-800 block">
            Collected vs Balance Pending
          </span>
          <div className="text-xl font-black font-mono text-sky-950 mt-1.5">
            ₹{report.totals.collectedAmount.toLocaleString('en-IN')}
          </div>
          <p className="text-[11px] text-amber-800 font-semibold mt-1">
            Pending Due: ₹{report.totals.pendingAmount.toLocaleString('en-IN')}
          </p>
        </div>

        <div className="rounded-2xl p-4 bg-slate-50 border border-slate-200">
          <div className="flex items-center justify-between text-slate-700">
            <span className="text-[10px] font-black uppercase tracking-wider">5% GST Split (2.5% + 2.5%)</span>
            <Percent className="w-4 h-4 text-slate-500" />
          </div>
          <div className="text-xl font-black font-mono text-slate-900 mt-1.5">
            ₹{report.totals.gst5Amount.toLocaleString('en-IN')}
          </div>
          <p className="text-[11px] text-slate-600 font-medium mt-1">
            Taxable: ₹{report.totals.taxableTurnover.toLocaleString('en-IN')} • CGST ₹{report.totals.cgst25.toLocaleString('en-IN')} + SGST ₹{report.totals.sgst25.toLocaleString('en-IN')}
          </p>
        </div>

        <div
          onClick={() => report.totals.cancelledCount > 0 && setShowCancelledTable(v => !v)}
          className={`rounded-2xl p-4 bg-rose-50/70 border border-rose-200 ${report.totals.cancelledCount > 0 ? 'cursor-pointer hover:bg-rose-100/70 transition' : ''}`}
        >
          <div className="flex items-center justify-between text-rose-800">
            <span className="text-[10px] font-black uppercase tracking-wider">Cancelled (Excluded)</span>
            <XCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-xl font-black font-mono text-rose-900 mt-1.5">
            {report.totals.cancelledCount} Booking{report.totals.cancelledCount === 1 ? '' : 's'}
          </div>
          <p className="text-[11px] text-rose-700 font-semibold mt-1 flex items-center justify-between">
            <span>Lost Value: ₹{report.totals.cancelledAmount.toLocaleString('en-IN')}</span>
            {report.totals.cancelledCount > 0 && (
              <span className="underline text-[10px]">{showCancelledTable ? 'Hide List' : 'View List'}</span>
            )}
          </p>
        </div>
      </div>

      {/* Month-Wise Breakdown Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
            <tr>
              <th className="py-3 px-4">Month Name</th>
              <th className="py-3 px-4 text-center">Active Bookings</th>
              <th className="py-3 px-4 text-right">Successful Income</th>
              <th className="py-3 px-4 text-right">Collected</th>
              <th className="py-3 px-4 text-right">Pending Due</th>
              <th className="py-3 px-4 text-right">GST @ 5%</th>
              <th className="py-3 px-4 text-right">Cancelled (Excluded)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.monthlyBreakdown.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500 font-medium">
                  No bookings match the selected month / date filters.
                </td>
              </tr>
            ) : (
              report.monthlyBreakdown.map((m) => (
                <tr
                  key={m.monthKey}
                  onClick={() => setSelectedMonth(selectedMonth === m.monthKey ? 'ALL' : m.monthKey)}
                  className={`transition cursor-pointer ${
                    selectedMonth === m.monthKey ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'
                  }`}
                  title="Click to filter by this month"
                >
                  <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                    <span>{m.monthName}</span>
                    {selectedMonth === m.monthKey && (
                      <span className="ml-2 text-[9px] uppercase font-black px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                        Selected
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-center font-mono font-bold text-slate-800">
                    {m.activeCount} <span className="text-[10px] text-slate-400 font-sans">({m.activeNights}n)</span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-black text-emerald-800">
                    ₹{m.grossRevenue.toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-slate-700">
                    ₹{m.collectedAmount.toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-amber-700">
                    ₹{m.pendingAmount.toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-slate-600">
                    ₹{m.gst5Amount.toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-right font-mono">
                    {m.cancelledCount > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-[10.5px]">
                        {m.cancelledCount} • ₹{m.cancelledAmount.toLocaleString('en-IN')}
                      </span>
                    ) : (
                      <span className="text-slate-400 text-[11px]">0 • ₹0</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Expandable Separate Cancelled Bookings List */}
      {report.cancelledBookings.length > 0 && (
        <div className="border border-rose-200/80 rounded-2xl overflow-hidden bg-rose-50/30">
          <button
            type="button"
            onClick={() => setShowCancelledTable(prev => !prev)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-rose-900 bg-rose-50 hover:bg-rose-100/70 transition cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <XCircle className="w-4 h-4 text-rose-600" />
              <span>
                Cancelled &amp; No-Show Bookings Register — {report.cancelledBookings.length} booking(s) totalling ₹{report.totals.cancelledAmount.toLocaleString('en-IN')} (Strictly Excluded from Income)
              </span>
            </div>
            {showCancelledTable ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showCancelledTable && (
            <div className="overflow-x-auto bg-white border-t border-rose-200/70">
              <table className="w-full text-left text-xs">
                <thead className="bg-rose-50/60 border-b border-rose-100 text-rose-800 font-bold uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-4">Booking ID</th>
                    <th className="py-2.5 px-4">Guest Name</th>
                    <th className="py-2.5 px-4">Date (Stay / Booked)</th>
                    <th className="py-2.5 px-4">Month</th>
                    <th className="py-2.5 px-4">Room / Source</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Cancelled Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rose-100/60">
                  {report.cancelledBookings.map((c) => (
                    <tr key={c.id} className="hover:bg-rose-50/40">
                      <td className="py-2.5 px-4 font-mono font-bold text-slate-800">{c.id}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{c.guest || 'Guest'}</td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                        <div>{c.checkIn || c.check_in} → {c.checkOut || c.check_out}</div>
                        <div className="text-[10px] text-slate-400">Date: {c.accountingDate}</div>
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-slate-700">{c.monthName}</td>
                      <td className="py-2.5 px-4 text-slate-600">
                        Room #{c.room_number || c.room || 'N/A'}
                        <span className="block text-[10px] text-slate-400">{c.source || 'Direct'}</span>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                          {String(c.status || 'CANCELLED').toUpperCase()}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-rose-700 line-through">
                        ₹{c.cancelledAmount.toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
