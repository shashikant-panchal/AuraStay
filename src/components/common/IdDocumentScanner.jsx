import React, { useState, useRef, useEffect } from 'react';
import {
  Camera,
  Upload,
  X,
  Trash2,
  Eye,
  Printer,
  Check,
  ShieldCheck,
  RefreshCw
} from 'lucide-react';
import { compressCustomerIdPhoto } from '../../utils/bookingHelpers';

/**
 * Customer Government ID Photo Upload & Live Camera Scanner.
 * - Supports file upload (gallery/desktop) AND live camera capture (with mobile rear-camera fallback).
 * - Compresses every image client-side (<= 55 KB WebP/JPEG) to protect Supabase Free-Tier storage & egress.
 */
export default function IdDocumentScanner({
  photos = [],
  onChange,
  readOnly = false,
  maxPhotos = 2,
  compact = false,
  guestName = 'Guest',
  idType = 'Govt ID'
}) {
  const safePhotos = Array.isArray(photos) ? photos : [];
  const fileInputRef = useRef(null);
  const mobileCameraInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [previewPhoto, setPreviewPhoto] = useState(null);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        try { track.stop(); } catch { /* noop */ }
      });
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopCameraStream();
  }, []);

  const appendCompressedFile = async (file, sourceLabel = '') => {
    if (!file || readOnly || !onChange) return;
    if (safePhotos.length >= maxPhotos) return;

    setIsProcessing(true);
    try {
      const dataUrl = await compressCustomerIdPhoto(file);
      const nextIndex = safePhotos.length + 1;
      const defaultLabel = nextIndex === 1 ? `${idType} (Front)` : `${idType} (Back)`;
      const nextPhoto = {
        id: `id-${Date.now().toString(36)}-${nextIndex}`,
        label: sourceLabel || defaultLabel,
        dataUrl,
        capturedAt: new Date().toISOString()
      };
      onChange([...safePhotos, nextPhoto]);
    } catch (err) {
      console.warn('ID photo compression failed:', err);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await appendCompressedFile(file);
  };

  const handleOpenCamera = async () => {
    if (readOnly || safePhotos.length >= maxPhotos) return;
    setCameraError('');

    // If browser lacks getUserMedia (e.g. insecure HTTP context), use native camera file picker fallback
    if (!navigator?.mediaDevices?.getUserMedia) {
      mobileCameraInputRef.current?.click();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      setCameraError('Camera unavailable — opening device photo/camera picker instead.');
      mobileCameraInputRef.current?.click();
    }
  };

  const handleCloseCamera = () => {
    stopCameraStream();
    setCameraOpen(false);
    setCameraError('');
  };

  const handleCaptureFrame = async () => {
    if (!videoRef.current || !onChange) return;
    const video = videoRef.current;
    const w = video.videoWidth || 1024;
    const h = video.videoHeight || 640;

    const maxDim = 760;
    let outW = w;
    let outH = h;
    if (outW > maxDim || outH > maxDim) {
      const ratio = Math.min(maxDim / outW, maxDim / outH);
      outW = Math.max(1, Math.round(outW * ratio));
      outH = Math.max(1, Math.round(outH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, outW, outH);

    // Fit strictly under 28 KB budget for Free-Tier Supabase egress/storage
    const fitWithinBudget = (mimeType) => {
      for (let q = 0.72; q >= 0.25; q -= 0.08) {
        const encoded = canvas.toDataURL(mimeType, Number(q.toFixed(2)));
        if (encoded.length <= 28 * 1024 * 1.37) return encoded;
      }
      return canvas.toDataURL(mimeType, 0.22);
    };

    let dataUrl = fitWithinBudget('image/webp');
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = fitWithinBudget('image/jpeg');
    }

    const nextIndex = safePhotos.length + 1;
    const nextPhoto = {
      id: `scan-${Date.now().toString(36)}-${nextIndex}`,
      label: nextIndex === 1 ? `${idType} Scan (Front)` : `${idType} Scan (Back)`,
      dataUrl,
      capturedAt: new Date().toISOString()
    };
    onChange([...safePhotos, nextPhoto]);
    handleCloseCamera();
  };

  const handleRemovePhoto = (photoId) => {
    if (readOnly || !onChange) return;
    onChange(safePhotos.filter(p => p.id !== photoId));
  };

  const handlePrintPhoto = (photo) => {
    if (!photo?.dataUrl) return;
    const w = window.open('', '_blank', 'width=800,height=650');
    if (!w) return;
    w.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>KYC ID Scan - ${guestName}</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; padding: 24px; text-align: center; color: #0f172a; }
          img { max-width: 100%; max-height: 75vh; border: 1px solid #cbd5e1; border-radius: 10px; }
          h2 { margin: 0 0 6px; font-size: 16px; }
          p { margin: 0 0 16px; font-size: 12px; color: #64748b; }
        </style>
      </head>
      <body>
        <h2>${guestName} — ${photo.label || idType}</h2>
        <p>Captured: ${photo.capturedAt ? new Date(photo.capturedAt).toLocaleString('en-IN') : 'Verified KYC'}</p>
        <img src="${photo.dataUrl}" alt="Customer ID" />
        <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
      </body>
      </html>
    `);
    w.document.close();
  };

  return (
    <div className="space-y-2.5">
      {/* Hidden File & Mobile Camera Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={mobileCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Action Buttons Row */}
      {!readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-1.5 text-[11px] font-bold text-slate-700">
            <ShieldCheck className="w-3.5 h-3.5 text-sky-600" />
            <span>Aadhaar / ID Photo Scan ({safePhotos.length}/{maxPhotos})</span>
            <span className="text-[9.5px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
              ≤28KB Ultra-Compressed
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isProcessing || safePhotos.length >= maxPhotos}
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-45"
            >
              <Upload className="w-3.5 h-3.5 text-indigo-600" />
              <span>{isProcessing ? 'Compressing...' : 'Add Photo'}</span>
            </button>

            <button
              type="button"
              disabled={isProcessing || safePhotos.length >= maxPhotos}
              onClick={handleOpenCamera}
              className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold flex items-center gap-1.5 transition shadow-2xs cursor-pointer disabled:opacity-45"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Scan ID</span>
            </button>
          </div>
        </div>
      )}

      {cameraError && (
        <p className="text-[10.5px] text-amber-700 font-medium">{cameraError}</p>
      )}

      {/* Photo Thumbnails */}
      {safePhotos.length > 0 ? (
        <div className={`grid ${compact ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'} gap-2.5`}>
          {safePhotos.map((photo, idx) => (
            <div
              key={photo.id || idx}
              className="group relative bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs flex items-center gap-2.5 p-2"
            >
              <button
                type="button"
                onClick={() => setPreviewPhoto(photo)}
                className="w-16 h-12 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0 cursor-pointer relative"
                title="View full scan"
              >
                <img
                  src={photo.dataUrl}
                  alt={photo.label || 'Customer ID'}
                  className="w-full h-full object-cover"
                />
              </button>

              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold text-slate-800 truncate">
                  {photo.label || `ID Document #${idx + 1}`}
                </p>
                <p className="text-[10px] text-slate-400">
                  {photo.capturedAt
                    ? new Date(photo.capturedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                    : 'Verified KYC Copy'}
                  {photo.dataUrl ? ` • ~${Math.max(1, Math.round((photo.dataUrl.length * 0.75) / 1024))} KB` : ''}
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => setPreviewPhoto(photo)}
                    className="text-[10px] font-bold text-indigo-600 hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    <span>View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrintPhoto(photo)}
                    className="text-[10px] font-bold text-slate-600 hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Printer className="w-3 h-3" />
                    <span>Print</span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => handleRemovePhoto(photo.id)}
                      className="text-[10px] font-bold text-rose-600 hover:underline flex items-center gap-0.5 cursor-pointer ml-auto"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-3 py-2.5 text-center text-[11px] text-slate-500">
          {readOnly
            ? 'No ID photo/scan uploaded yet.'
            : 'Upload Aadhaar / Passport / DL photo or tap "Scan ID" to capture with camera.'}
        </div>
      )}

      {/* Live Camera Scanner Modal */}
      {cameraOpen && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={handleCloseCamera}
        >
          <div
            className="bg-slate-900 text-white rounded-3xl max-w-lg w-full overflow-hidden border border-slate-700 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-sky-400" />
                <span className="text-sm font-bold">Scan Customer ID Document</span>
              </div>
              <button
                type="button"
                onClick={handleCloseCamera}
                className="p-1.5 rounded-full hover:bg-white/10 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative bg-black aspect-[4/3] w-full flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {/* ID Alignment Frame Overlay */}
              <div className="pointer-events-none absolute inset-6 border-2 border-dashed border-sky-400/80 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] flex items-end justify-center pb-2">
                <span className="text-[11px] font-bold bg-black/60 text-sky-200 px-2.5 py-0.5 rounded-full">
                  Align ID card clearly inside frame
                </span>
              </div>
            </div>

            <div className="px-5 py-4 flex items-center justify-between bg-slate-900">
              <button
                type="button"
                onClick={() => {
                  handleCloseCamera();
                  fileInputRef.current?.click();
                }}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Choose File Instead
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCloseCamera}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCaptureFrame}
                  className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Capture Scan</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Size ID Preview Lightbox */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold">{previewPhoto.label || idType}</h4>
                <p className="text-[11px] text-slate-300">{guestName}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintPhoto(previewPhoto)}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewPhoto(null)}
                  className="p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-slate-100 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={previewPhoto.dataUrl}
                alt={previewPhoto.label || 'Customer ID'}
                className="max-w-full max-h-[68vh] rounded-xl shadow-md object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
