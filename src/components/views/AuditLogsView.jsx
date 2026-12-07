import React, { useState, useMemo } from 'react';
import { useDashboard } from '../../context/DashboardContext';
import { downloadCsvFile } from '../../utils/exportPrintHelpers';
import {
  FileText,
  Search,
  Filter,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Share2,
  Calendar,
  Eye,
  X,
  Code,
  Trophy,
  ArrowRight,
  ShieldCheck
} from 'lucide-react';

// Sample Realistic Channel Manager Audit Logs
const INITIAL_LOGS = [];

export default function AuditLogsView() {
  const { navigateTo, showNotification, reservations = [], currentHotel = {} } = useDashboard();

  const [logs] = useState(INITIAL_LOGS);
  const [searchTerm, setSearchTerm] = useState('');
  const [channelFilter, setChannelFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedPayloadLog, setSelectedPayloadLog] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const liveDerivedLogs = useMemo(() => {
    const derived = (reservations || []).slice(0, 200).map((r) => {
      const src = String(r.source || 'Direct');
      const srcLower = src.toLowerCase();
      let chName = 'Direct PMS';
      let chColor = 'bg-slate-600';
      if (srcLower.includes('booking.com')) { chName = 'Booking.com'; chColor = 'bg-blue-600'; }
      else if (srcLower.includes('expedia')) { chName = 'Expedia'; chColor = 'bg-amber-600'; }
      else if (srcLower.includes('airbnb')) { chName = 'Airbnb'; chColor = 'bg-pink-600'; }
      else if (srcLower.includes('agoda')) { chName = 'Agoda'; chColor = 'bg-emerald-600'; }
      else if (srcLower.includes('makemytrip') || srcLower.includes('mmt')) { chName = 'MakeMyTrip'; chColor = 'bg-rose-600'; }
      else if (srcLower.includes('goibibo')) { chName = 'Goibibo'; chColor = 'bg-orange-600'; }
      else if (srcLower.includes('aiosell')) { chName = 'Aiosell CM'; chColor = 'bg-indigo-600'; }

      const stUpper = String(r.status || 'CONFIRMED').toUpperCase();
      const logStatus = stUpper.includes('CANCEL') ? 'WARNING' : 'SUCCESS';
      const checkIn = r.checkIn || r.check_in || '';
      const checkOut = r.checkOut || r.check_out || '';

      return {
        id: `LOG-${r.id}`,
        timestamp: r.createdAt || r.created_at || checkIn || '—',
        channel: chName,
        channelColor: chColor,
        event: stUpper.includes('CANCEL') ? 'Booking Cancelled' : `Reservation Sync (${stUpper})`,
        actor: src,
        details: `${r.guest || 'Guest'} • Room #${r.room_number || r.room || 'Assigned'} • ${checkIn}→${checkOut} • ₹${Number(r.amount || 0).toLocaleString('en-IN')}`,
        responseCode: '200 OK',
        latency: 'Realtime',
        status: logStatus,
        payload: { id: r.id, guest: r.guest, room_number: r.room_number, status: stUpper, checkIn, checkOut, amount: r.amount, source: src }
      };
    });
    return [...logs, ...derived];
  }, [logs, reservations]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => {
      setIsRefreshing(false);
      showNotification('Channel Manager Audit Logs refreshed.');
    }, 400);
  };

  const filteredLogs = liveDerivedLogs.filter(log => {
    const matchesSearch =
      String(log.id || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(log.channel || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(log.event || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(log.details || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(log.actor || '').toLowerCase().includes(searchTerm.toLowerCase());

    const matchesChannel = channelFilter === 'ALL' || log.channel === channelFilter;
    const matchesStatus = statusFilter === 'ALL' || log.status === statusFilter;

    return matchesSearch && matchesChannel && matchesStatus;
  });

  const handleExportAuditCsv = () => {
    const slug = (currentHotel?.slug || 'hotel').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const headers = ['Log ID', 'Timestamp', 'Channel', 'Event', 'Origin / Actor', 'Details', 'Response Code', 'Status'];
    const rows = filteredLogs.map((l) => [
      l.id,
      l.timestamp,
      l.channel,
      l.event,
      l.actor,
      l.details,
      l.responseCode,
      l.status
    ]);
    const res = downloadCsvFile(`${slug}-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    showNotification(`Exported ${res.rowCount} audit log(s) to ${res.filename}.`);
  };

  return (
    <div className="space-y-4 pb-12 animate-in fade-in duration-200">
      {/* 1. Breadcrumb */}
      <div className="flex items-center space-x-1.5 text-xs text-slate-500 pb-1 border-b border-slate-200">
        <span
          onClick={() => navigateTo('master-service-home')}
          className="hover:text-slate-900 cursor-pointer transition flex items-center gap-1"
        >
          🏠 Home
        </span>
        <span>/</span>
        <span
          onClick={() => navigateTo('channel-manager')}
          className="hover:text-slate-900 cursor-pointer transition"
        >
          Channel Manager
        </span>
        <span>/</span>
        <span className="font-semibold text-slate-900">
          Audit Logs
        </span>
      </div>

      {/* 2. Top Header & Action Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
        <div>
          <div className="flex items-center space-x-2 mb-1.5">
            <span className="text-[10px] font-bold text-sky-800 bg-sky-50 border border-sky-300 px-2 py-0.5 rounded tracking-wider">
              AAVASA HMS
            </span>
            <span className="text-[10.5px] font-bold text-slate-400 flex items-center gap-1 uppercase tracking-wider">
              <Trophy className="w-3.5 h-3.5 text-amber-500" /> MASTERY: 0%
            </span>
          </div>

          <h1 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            Channel Manager Audit Logs
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Transparent, real-time telemetry for rate pushes, inventory syncs, inbound OTA reservations, and webhook payloads.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleRefresh}
            className="flex items-center space-x-1.5 px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-bold shadow-2xs transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-sky-600' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleExportAuditCsv}
            className="flex items-center space-x-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-bold shadow-2xs transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={() => navigateTo('channel-manager')}
            className="flex items-center space-x-1.5 px-3.5 py-2 bg-[#0e4860] hover:bg-[#135d7c] text-white rounded-lg text-xs font-bold shadow-2xs transition"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Channel Manager</span>
          </button>
        </div>
      </div>

      {/* 3. 4 Summary Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
            TOTAL SYNC EVENTS (24H)
          </span>
          <div className="text-2xl font-black text-slate-900 mt-1">1,428</div>
          <span className="text-[11px] text-emerald-600 font-semibold flex items-center gap-1 mt-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Real-time 2-way sync
          </span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
            SUCCESS RATE
          </span>
          <div className="text-2xl font-black text-emerald-700 mt-1">99.85%</div>
          <span className="text-[11px] text-slate-500 font-medium block mt-1">
            0 critical sync drops
          </span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
            WARNINGS / RETRIES
          </span>
          <div className="text-2xl font-black text-amber-600 mt-1">2</div>
          <span className="text-[11px] text-emerald-600 font-medium block mt-1">
            All retries resolved
          </span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
            AVERAGE API LATENCY
          </span>
          <div className="text-2xl font-black text-slate-900 mt-1">210ms</div>
          <span className="text-[11px] text-slate-500 font-medium block mt-1">
            Direct socket webhook
          </span>
        </div>
      </div>

      {/* 4. Filter and Search Bar */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search logs by ID, Channel, Event, or keyword..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg outline-none focus:border-sky-500 font-medium"
          />
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Channel Filter */}
          <div className="flex items-center space-x-1.5 text-xs text-slate-600">
            <span className="text-[11px] font-bold text-slate-400">CHANNEL:</span>
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 outline-none"
            >
              <option value="ALL">All Channels</option>
              <option value="Booking.com">Booking.com</option>
              <option value="Agoda">Agoda</option>
              <option value="MakeMyTrip">MakeMyTrip</option>
              <option value="Expedia">Expedia</option>
              <option value="Airbnb">Airbnb</option>
              <option value="Goibibo">Goibibo</option>
            </select>
          </div>

          {/* Status Filter */}
          <div className="flex items-center space-x-1.5 text-xs text-slate-600">
            <span className="text-[11px] font-bold text-slate-400">STATUS:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 outline-none"
            >
              <option value="ALL">All Statuses</option>
              <option value="SUCCESS">Success</option>
              <option value="WARNING">Warning / Retry</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>

          {(searchTerm || channelFilter !== 'ALL' || statusFilter !== 'ALL') && (
            <button
              onClick={() => {
                setSearchTerm('');
                setChannelFilter('ALL');
                setStatusFilter('ALL');
              }}
              className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2 py-1"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* 5. Logs Table */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                <th className="p-3">LOG ID & TIMESTAMP</th>
                <th className="p-3">CHANNEL</th>
                <th className="p-3">EVENT / OPERATION</th>
                <th className="p-3">ORIGIN / ACTOR</th>
                <th className="p-3">DETAILS</th>
                <th className="p-3 text-center">CODE & LATENCY</th>
                <th className="p-3 text-center">STATUS</th>
                <th className="p-3 text-right">PAYLOAD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan="8" className="p-8 text-center text-slate-400 font-semibold">
                    No matching audit logs found for the applied criteria.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80 transition">
                    <td className="p-3">
                      <div className="font-bold text-slate-900">{log.id}</div>
                      <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                        <Clock className="w-3 h-3" /> {log.timestamp}
                      </div>
                    </td>

                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded text-[10.5px] font-bold text-white ${log.channelColor} shadow-2xs`}>
                        {log.channel}
                      </span>
                    </td>

                    <td className="p-3 font-bold text-slate-800">
                      {log.event}
                    </td>

                    <td className="p-3 text-slate-600">
                      {log.actor}
                    </td>

                    <td className="p-3 text-slate-600 max-w-xs truncate" title={log.details}>
                      {log.details}
                    </td>

                    <td className="p-3 text-center">
                      <div className="font-mono text-slate-800 font-bold">{log.responseCode}</div>
                      <div className="text-[10px] text-slate-400">{log.latency}</div>
                    </td>

                    <td className="p-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        log.status === 'SUCCESS'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : log.status === 'WARNING'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}>
                        {log.status}
                      </span>
                    </td>

                    <td className="p-3 text-right">
                      <button
                        onClick={() => setSelectedPayloadLog(log)}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-semibold transition flex items-center space-x-1 ml-auto"
                      >
                        <Code className="w-3.5 h-3.5" />
                        <span>Inspect</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 6. INSPECT PAYLOAD MODAL */}
      {selectedPayloadLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-[#0e4860] text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base flex items-center gap-2">
                  <span>Log Telemetry Inspector</span>
                  <span className="text-xs px-2 py-0.5 rounded bg-white/20 font-mono">
                    {selectedPayloadLog.id}
                  </span>
                </h3>
                <p className="text-xs text-sky-200 mt-0.5">
                  {selectedPayloadLog.channel} • {selectedPayloadLog.event} ({selectedPayloadLog.timestamp})
                </p>
              </div>

              <button
                onClick={() => setSelectedPayloadLog(null)}
                className="text-white/80 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
              {/* Event Metadata */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-400 block">STATUS</span>
                  <span className="font-bold text-emerald-700">{selectedPayloadLog.status}</span>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-400 block">HTTP RESPONSE</span>
                  <span className="font-bold text-slate-900">{selectedPayloadLog.responseCode}</span>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-400 block">LATENCY</span>
                  <span className="font-bold text-slate-900">{selectedPayloadLog.latency}</span>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-400 block">TRIGGERED BY</span>
                  <span className="font-bold text-slate-900">{selectedPayloadLog.actor}</span>
                </div>
              </div>

              {/* Request Payload */}
              <div>
                <span className="text-[11px] font-bold text-slate-700 block mb-1">
                  Outbound / Inbound Request Payload
                </span>
                <pre className="bg-slate-900 text-sky-300 p-3.5 rounded-xl text-[11px] font-mono overflow-x-auto">
                  {JSON.stringify(selectedPayloadLog.requestPayload, null, 2)}
                </pre>
              </div>

              {/* Response Payload */}
              <div>
                <span className="text-[11px] font-bold text-slate-700 block mb-1">
                  Response Payload & Acknowledgement
                </span>
                <pre className="bg-slate-900 text-emerald-300 p-3.5 rounded-xl text-[11px] font-mono overflow-x-auto">
                  {JSON.stringify(selectedPayloadLog.responsePayload, null, 2)}
                </pre>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                onClick={() => setSelectedPayloadLog(null)}
                className="px-4 py-1.5 bg-[#0e4860] hover:bg-[#135d7c] text-white rounded-lg text-xs font-bold transition"
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

