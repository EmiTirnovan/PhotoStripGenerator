import { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { EVENT_INFO, LOGO_URL } from '../constants/stripSpec';
import {
  checkBackendHealth,
  fetchDriveStripData,
  isDriveConfigured,
  listDriveStrips,
  uploadPrintPdf,
  verifyAdminPasscode,
} from '../services/driveApi';
import { base64ToBlob, downloadBlob, formatBytes, formatTimestamp } from '../utils/download';
import { listLocalStrips } from '../utils/localBackup';
import { generatePrintReadyPdf, PRINT_LAYOUT } from '../utils/printEngine';
import { navigateTo } from '../utils/router';

const SESSION_KEY = 'dancu_booth_admin_pass';

export default function AdminPanel() {
  const driveConfigured = isDriveConfigured();

  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcode, setPasscode] = useState(() => sessionStorage.getItem(SESSION_KEY) || '');
  const [authMode, setAuthMode] = useState(() => {
    if (sessionStorage.getItem(SESSION_KEY)) return 'drive';
    return 'locked'; // 'locked' | 'drive' | 'local-demo'
  });
  const [authError, setAuthError] = useState('');
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  const [strips, setStrips] = useState([]);
  // Map of fileId -> { status: 'loading' | 'ready' | 'error', dataUrl, base64Data }
  const [imageCache, setImageCache] = useState({});
  const imageCacheRef = useRef(imageCache);
  imageCacheRef.current = imageCache;

  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [statusBanner, setStatusBanner] = useState(null); // { type: 'info'|'success'|'error', text }
  const [lightboxStrip, setLightboxStrip] = useState(null);

  const fetchSingleStripImage = useCallback(
    async (strip, activePasscode) => {
      if (strip.dataUrl) {
        const base64 = strip.dataUrl.includes(',') ? strip.dataUrl.split(',')[1] : strip.dataUrl;
        return { dataUrl: strip.dataUrl, base64Data: base64 };
      }

      const cached = imageCacheRef.current[strip.fileId];
      if (cached?.status === 'ready' && cached.dataUrl) {
        return { dataUrl: cached.dataUrl, base64Data: cached.base64Data };
      }

      setImageCache((prev) => ({
        ...prev,
        [strip.fileId]: { status: 'loading' },
      }));

      try {
        const res = await fetchDriveStripData(activePasscode, strip.fileId);
        const dataUrl = `data:image/png;base64,${res.base64Data}`;
        setImageCache((prev) => ({
          ...prev,
          [strip.fileId]: { status: 'ready', dataUrl, base64Data: res.base64Data },
        }));
        return { dataUrl, base64Data: res.base64Data };
      } catch (err) {
        setImageCache((prev) => ({
          ...prev,
          [strip.fileId]: { status: 'error', error: err.message },
        }));
        throw err;
      }
    },
    []
  );

  // Load previews in small concurrent batches so Apps Script stays fast and responsive
  const hydratePreviews = useCallback(
    async (items, activePasscode) => {
      const queue = items.filter((item) => !item.dataUrl && !imageCacheRef.current[item.fileId]?.dataUrl);
      const concurrency = 4;
      let cursor = 0;

      const worker = async () => {
        while (cursor < queue.length) {
          const item = queue[cursor++];
          try {
            await fetchSingleStripImage(item, activePasscode);
          } catch {
            // Individual preview error is tracked per card
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
    },
    [fetchSingleStripImage]
  );

  const loadStrips = useCallback(
    async (mode, activePasscode) => {
      setIsLoadingList(true);
      setStatusBanner(null);

      try {
        if (mode === 'local-demo') {
          const localItems = await listLocalStrips();
          const normalized = localItems.map((item) => ({
            fileId: item.id,
            fileName: item.filename,
            sizeBytes: item.sizeBytes,
            createdAt: item.createdAt,
            dataUrl: item.dataUrl,
            source: 'local',
          }));
          setStrips(normalized);
          setSelectedIds(new Set(normalized.map((s) => s.fileId)));
          return;
        }

        const res = await listDriveStrips(activePasscode);
        const list = (res.strips || []).map((item) => ({
          ...item,
          source: 'drive',
        }));
        setStrips(list);
        setSelectedIds(new Set(list.map((s) => s.fileId)));
        hydratePreviews(list, activePasscode);
      } catch (err) {
        if (/invalid admin passcode/i.test(err.message || '')) {
          sessionStorage.removeItem(SESSION_KEY);
          setPasscode('');
          setAuthMode('locked');
          setAuthError('Session expired or passcode changed. Please sign in again.');
          return;
        }
        setStatusBanner({ type: 'error', text: err.message || 'Could not load photostrips.' });
      } finally {
        setIsLoadingList(false);
      }
    },
    [hydratePreviews]
  );

  useEffect(() => {
    if (authMode === 'drive' && passcode) {
      loadStrips('drive', passcode);
    } else if (authMode === 'local-demo') {
      loadStrips('local-demo', '');
    }
  }, [authMode, passcode, loadStrips]);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    const trimmed = passcodeInput.trim();
    if (!trimmed) {
      setAuthError('Enter the admin passcode.');
      return;
    }

    setIsAuthenticating(true);
    setAuthError('');
    try {
      await verifyAdminPasscode(trimmed);
      sessionStorage.setItem(SESSION_KEY, trimmed);
      setPasscode(trimmed);
      setPasscodeInput('');
      setAuthMode('drive');
    } catch (err) {
      setAuthError(err.message || 'Authentication failed.');
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleSignOut = () => {
    sessionStorage.removeItem(SESSION_KEY);
    setPasscode('');
    setStrips([]);
    setSelectedIds(new Set());
    setImageCache({});
    setAuthMode('locked');
    setStatusBanner(null);
  };

  const toggleSelect = (fileId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  };

  const selectedStrips = strips.filter((s) => selectedIds.has(s.fileId));
  const estimatedPages = Math.ceil(selectedStrips.length / PRINT_LAYOUT.stripsPerPage);

  // Ensure all selected strips have their full PNG data loaded
  const resolveStripsData = async (targetStrips) => {
    const resolved = [];
    for (let i = 0; i < targetStrips.length; i += 1) {
      const strip = targetStrips[i];
      setBusyAction(`Fetching strip ${i + 1} of ${targetStrips.length}...`);
      const img = await fetchSingleStripImage(strip, passcode);
      resolved.push({
        fileId: strip.fileId,
        filename: strip.fileName,
        dataUrl: img.dataUrl,
        base64Data: img.base64Data,
      });
    }
    return resolved;
  };

  const handleDownloadSingle = async (strip) => {
    setBusyAction(`Downloading ${strip.fileName}...`);
    setStatusBanner(null);
    try {
      const img = await fetchSingleStripImage(strip, passcode);
      const blob = base64ToBlob(img.base64Data, 'image/png');
      downloadBlob(blob, strip.fileName);
    } catch (err) {
      setStatusBanner({ type: 'error', text: err.message || 'Download failed.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleDownloadZip = async () => {
    if (!selectedStrips.length) return;
    setStatusBanner(null);
    try {
      const resolved = await resolveStripsData(selectedStrips);
      setBusyAction('Building ZIP archive...');
      const zip = new JSZip();
      resolved.forEach((item) => {
        zip.file(item.filename, item.base64Data, { base64: true });
      });
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const stamp = new Date().toISOString().slice(0, 10);
      downloadBlob(zipBlob, `dancu-please_photostrips_${stamp}_${resolved.length}.zip`);
      setStatusBanner({
        type: 'success',
        text: `Downloaded ZIP with ${resolved.length} photo strip${resolved.length === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      setStatusBanner({ type: 'error', text: err.message || 'Failed to generate ZIP.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleGeneratePdf = async ({ uploadToDrive }) => {
    if (!selectedStrips.length) return;
    setStatusBanner(null);

    try {
      const resolved = await resolveStripsData(selectedStrips);
      setBusyAction('Composing A4 landscape print PDF (50 × 150 mm)...');
      const pdf = generatePrintReadyPdf(resolved);

      // Always download locally or upload as requested
      if (!uploadToDrive) {
        downloadBlob(pdf.blob, pdf.filename);
        setStatusBanner({
          type: 'success',
          text: `Print PDF ready (${pdf.pageCount} A4 landscape page${pdf.pageCount === 1 ? '' : 's'}, ${
            pdf.stripCount
          } strips). Print at 100% / Actual Size.`,
        });
        return;
      }

      if (authMode !== 'drive') {
        downloadBlob(pdf.blob, pdf.filename);
        setStatusBanner({
          type: 'info',
          text: 'Local Demo Mode: downloaded PDF to your device. Connect Apps Script to upload directly to Google Drive.',
        });
        return;
      }

      setBusyAction('Uploading print PDF to Google Drive (Print - A4 PDF)...');
      const uploadRes = await uploadPrintPdf({
        blob: pdf.blob,
        filename: pdf.filename,
        passcode,
        stripCount: pdf.stripCount,
        pageCount: pdf.pageCount,
      });

      // Also offer immediate local copy
      downloadBlob(pdf.blob, pdf.filename);
      setStatusBanner({
        type: 'success',
        text: `Uploaded "${uploadRes.fileName}" to Drive / Print - A4 PDF (${pdf.pageCount} page${
          pdf.pageCount === 1 ? '' : 's'
        }) and downloaded a local copy.`,
      });
    } catch (err) {
      setStatusBanner({ type: 'error', text: err.message || 'Failed to generate or upload print PDF.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleTestCorsHealth = async () => {
    setBusyAction('Testing Apps Script CORS connection...');
    setStatusBanner(null);
    const res = await checkBackendHealth();
    setBusyAction('');
    if (res.ok) {
      setStatusBanner({
        type: 'success',
        text: `CORS & Backend OK · Drive Root: "${res.rootFolderName}" · Subfolders ready (${res.subfolders?.strips}, ${res.subfolders?.printPdf}).`,
      });
    } else {
      setStatusBanner({
        type: 'error',
        text: `Backend health check failed: ${res.error}`,
      });
    }
  };

  const getPreviewSrc = (strip) => {
    if (strip.dataUrl) return strip.dataUrl;
    return imageCache[strip.fileId]?.dataUrl || '';
  };

  return (
    <div className="admin-app">
      <header className="top-bar">
        <button
          type="button"
          className="top-brand"
          onClick={() => navigateTo('/')}
          title="Back to Guest Photo Booth"
        >
          <img src={LOGO_URL} alt={EVENT_INFO.brand} className="top-brand-logo" />
          <span className="admin-badge">Admin</span>
        </button>

        <div className="admin-top-actions">
          <button type="button" className="btn-ghost-sm" onClick={() => navigateTo('/')}>
            ← Guest Booth
          </button>
          {authMode !== 'locked' && (
            <button type="button" className="btn-secondary btn-sm" onClick={handleSignOut}>
              Sign Out
            </button>
          )}
        </div>
      </header>

      <main className="admin-main">
        {/* ================= LOCKED / LOGIN GATE ================= */}
        {authMode === 'locked' && (
          <section className="admin-login-card fade-in">
            <div className="date-pill">{EVENT_INFO.dateDisplay} · Print Station</div>
            <h1>Host Admin Panel</h1>
            <p className="muted-copy">
              View submitted photostrips, export ZIP archives, and generate 5-up A4 landscape print PDFs.
            </p>

            {driveConfigured ? (
              <form onSubmit={handleLoginSubmit} className="login-form">
                <label htmlFor="admin-passcode">Admin Passcode</label>
                <input
                  id="admin-passcode"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter Apps Script ADMIN_PASSCODE"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  disabled={isAuthenticating}
                />
                {authError && <div className="notice-banner is-error">{authError}</div>}
                <button type="submit" className="btn-primary btn-full" disabled={isAuthenticating}>
                  {isAuthenticating ? 'Verifying...' : 'Unlock Admin Panel'}
                </button>
              </form>
            ) : (
              <div className="unconfigured-box">
                <h3>Google Apps Script URL Not Configured</h3>
                <p>
                  Set <code>VITE_APPS_SCRIPT_URL</code> in your <code>.env</code> or GitHub repository variables to
                  connect your private Google Drive album.
                </p>
                <button
                  type="button"
                  className="btn-primary btn-full"
                  onClick={() => setAuthMode('local-demo')}
                >
                  Open Local Demo Mode (Strips on This Device)
                </button>
              </div>
            )}

            {driveConfigured && (
              <div className="login-secondary">
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={handleTestCorsHealth}
                  disabled={Boolean(busyAction)}
                >
                  {busyAction || 'Test Apps Script Connection'}
                </button>
                {statusBanner && (
                  <div className={`notice-banner is-${statusBanner.type}`}>{statusBanner.text}</div>
                )}
              </div>
            )}
          </section>
        )}

        {/* ================= AUTHENTICATED DASHBOARD ================= */}
        {authMode !== 'locked' && (
          <section className="admin-dashboard fade-in">
            <div className="admin-hero-bar">
              <div>
                <div className="admin-mode-row">
                  <h1>Submitted Photostrips</h1>
                  <span className={`mode-chip ${authMode === 'drive' ? 'is-live' : 'is-demo'}`}>
                    {authMode === 'drive' ? 'Google Drive Private Album' : 'Local Demo Mode'}
                  </span>
                </div>
                <p className="muted-copy">
                  {strips.length} total strip{strips.length === 1 ? '' : 's'} · {selectedStrips.length} selected (
                  {estimatedPages} A4 landscape sheet{estimatedPages === 1 ? '' : 's'} at 5 per page)
                </p>
              </div>

              <div className="admin-utility-btns">
                {authMode === 'drive' && (
                  <button
                    type="button"
                    className="btn-ghost-sm"
                    onClick={handleTestCorsHealth}
                    disabled={Boolean(busyAction)}
                  >
                    Test CORS
                  </button>
                )}
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => loadStrips(authMode, passcode)}
                  disabled={isLoadingList || Boolean(busyAction)}
                >
                  {isLoadingList ? 'Refreshing...' : 'Refresh'}
                </button>
              </div>
            </div>

            {statusBanner && (
              <div className={`notice-banner is-${statusBanner.type}`} role="status">
                {statusBanner.text}
              </div>
            )}

            {/* Print & Export Toolbar */}
            <div className="admin-toolbar">
              <div className="toolbar-group">
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => setSelectedIds(new Set(strips.map((s) => s.fileId)))}
                  disabled={!strips.length}
                >
                  Select All
                </button>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => setSelectedIds(new Set())}
                  disabled={!selectedIds.size}
                >
                  Clear
                </button>
              </div>

              <div className="toolbar-group toolbar-primary-actions">
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={handleDownloadZip}
                  disabled={!selectedStrips.length || Boolean(busyAction)}
                >
                  Download ZIP ({selectedStrips.length})
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => handleGeneratePdf({ uploadToDrive: false })}
                  disabled={!selectedStrips.length || Boolean(busyAction)}
                >
                  Download Print PDF (A4)
                </button>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => handleGeneratePdf({ uploadToDrive: true })}
                  disabled={!selectedStrips.length || Boolean(busyAction)}
                >
                  {authMode === 'drive' ? 'Generate & Upload PDF to Drive' : 'Generate Print PDF'}
                </button>
              </div>
            </div>

            {busyAction && (
              <div className="busy-bar" role="status">
                <span className="spinner" aria-hidden="true" />
                <span>{busyAction}</span>
              </div>
            )}

            {/* Print Specification Reminder */}
            <div className="print-spec-bar">
              <strong>Print Engine:</strong> A4 Landscape (297 × 210 mm) · 5 strips/page · Exact 50 × 150 mm strips ·
              Crop marks &amp; 50 mm scale bar · Print at <strong>100% / Actual Size</strong>
            </div>

            {/* Gallery */}
            {isLoadingList && strips.length === 0 ? (
              <div className="empty-gallery">Loading photostrips...</div>
            ) : strips.length === 0 ? (
              <div className="empty-gallery">
                <p>No photostrips submitted yet.</p>
                <button type="button" className="btn-primary" onClick={() => navigateTo('/')}>
                  Create a Test Strip in Guest Booth
                </button>
              </div>
            ) : (
              <div className="admin-gallery-grid">
                {strips.map((strip) => {
                  const isSelected = selectedIds.has(strip.fileId);
                  const previewSrc = getPreviewSrc(strip);
                  const cacheState = imageCache[strip.fileId];

                  return (
                    <article
                      key={strip.fileId}
                      className={`gallery-card ${isSelected ? 'is-selected' : ''}`}
                    >
                      <div className="gallery-card-top">
                        <label className="select-checkbox">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(strip.fileId)}
                          />
                          <span>Include</span>
                        </label>
                        <span className="file-size-tag">{formatBytes(strip.sizeBytes)}</span>
                      </div>

                      <button
                        type="button"
                        className="gallery-thumb-btn"
                        onClick={() => previewSrc && setLightboxStrip({ ...strip, previewSrc })}
                        disabled={!previewSrc}
                        title="Click to inspect full preview"
                      >
                        {previewSrc ? (
                          <img src={previewSrc} alt={strip.fileName} className="gallery-thumb-img" />
                        ) : cacheState?.status === 'error' ? (
                          <span className="thumb-placeholder">Preview unavailable</span>
                        ) : (
                          <span className="thumb-placeholder">Loading preview...</span>
                        )}
                      </button>

                      <div className="gallery-card-meta">
                        <div className="gallery-filename" title={strip.fileName}>
                          {strip.fileName}
                        </div>
                        <div className="gallery-time">{formatTimestamp(strip.createdAt)}</div>
                      </div>

                      <button
                        type="button"
                        className="btn-secondary btn-sm btn-full"
                        onClick={() => handleDownloadSingle(strip)}
                        disabled={Boolean(busyAction)}
                      >
                        Download PNG
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Lightbox Modal */}
      {lightboxStrip && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxStrip(null)}
        >
          <div className="lightbox-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-header">
              <span>{lightboxStrip.fileName}</span>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setLightboxStrip(null)}
                aria-label="Close preview"
              >
                ×
              </button>
            </div>
            <img src={lightboxStrip.previewSrc} alt={lightboxStrip.fileName} className="lightbox-img" />
            <div className="lightbox-footer">
              <span>{formatTimestamp(lightboxStrip.createdAt)}</span>
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => handleDownloadSingle(lightboxStrip)}
              >
                Download PNG
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
