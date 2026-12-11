import { useEffect, useRef, useState } from 'react';
import { DEFAULT_CROP, EVENT_INFO, LOGO_URL, OVERLAYS, STRIP_SPEC } from '../constants/stripSpec';
import { generateHighResStrip, loadPhotoFromFile } from '../utils/canvasComposer';
import { downloadBlob, formatBytes } from '../utils/download';
import { saveLocalStrip } from '../utils/localBackup';
import { isDriveConfigured, uploadPhotostrip } from '../services/driveApi';
import { navigateTo } from '../utils/router';
import PhotoSlotEditor from './PhotoSlotEditor';
import StripPreviewCanvas from './StripPreviewCanvas';

const MAX_INPUT_FILE_MB = 25;

export default function GuestBooth() {
  // Stages: 'landing' | 'select' | 'customize' | 'result'
  const [stage, setStage] = useState('landing');
  const [photos, setPhotos] = useState([null, null, null]);
  const [activeSlot, setActiveSlot] = useState(0);
  const [selectedOverlayId, setSelectedOverlayId] = useState(OVERLAYS[0].id);
  const [notice, setNotice] = useState('');
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);

  // Generation & upload state
  const [isGenerating, setIsGenerating] = useState(false);
  const [generated, setGenerated] = useState(null); // { blob, dataUrl, filename, createdAt }
  const [uploadState, setUploadState] = useState({
    status: 'idle', // 'idle' | 'uploading' | 'success' | 'error' | 'unconfigured'
    message: '',
    driveFileName: '',
  });
  const [downloadCount, setDownloadCount] = useState(0);

  const batchInputRef = useRef(null);
  const singleInputRef = useRef(null);
  const replaceIndexRef = useRef(0);
  const photosRef = useRef(photos);
  photosRef.current = photos;

  const selectedOverlay = OVERLAYS.find((o) => o.id === selectedOverlayId) || OVERLAYS[0];
  const filledCount = photos.filter(Boolean).length;
  const allThreeSelected = filledCount === STRIP_SPEC.photoCount;

  // Clean up object URLs and ImageBitmaps on unmount
  useEffect(() => {
    return () => {
      photosRef.current.forEach((p) => p?.cleanup?.());
    };
  }, []);

  const validateImageFiles = (files) => {
    const valid = [];
    const skipped = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) {
        skipped.push(`${file.name} (not an image)`);
        continue;
      }
      if (file.size > MAX_INPUT_FILE_MB * 1024 * 1024) {
        skipped.push(`${file.name} (over ${MAX_INPUT_FILE_MB} MB)`);
        continue;
      }
      valid.push(file);
    }
    return { valid, skipped };
  };

  // Multi-file selection: fills empty slots or replaces all 3 when picking 3 fresh photos
  const handleBatchFilePick = async (event) => {
    const rawFiles = Array.from(event.target.files || []);
    event.target.value = '';
    if (!rawFiles.length) return;

    setNotice('');
    const { valid, skipped } = validateImageFiles(rawFiles);
    if (!valid.length) {
      setNotice('Please select image files (JPG, PNG, HEIC, or WebP).');
      return;
    }

    let messageParts = [];
    if (skipped.length) {
      messageParts.push(`Skipped ${skipped.length} unsupported/oversized file(s).`);
    }

    let filesToUse = valid;
    if (valid.length > STRIP_SPEC.photoCount) {
      filesToUse = valid.slice(0, STRIP_SPEC.photoCount);
      messageParts.push(`You picked ${valid.length} photos — we kept the first 3. You can swap any slot below.`);
    }

    setIsLoadingFiles(true);
    try {
      const loaded = await Promise.all(
        filesToUse.map(async (file) => {
          const decoded = await loadPhotoFromFile(file);
          return {
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            ...decoded,
            crop: { ...DEFAULT_CROP },
          };
        })
      );

      setPhotos((prev) => {
        const next = [...prev];
        // If user selected 3 photos at once, replace all 3 slots cleanly
        if (loaded.length === STRIP_SPEC.photoCount) {
          prev.forEach((p) => p?.cleanup?.());
          return loaded;
        }
        // Otherwise fill empty slots first, then overwrite from slot 0
        let cursor = 0;
        for (let i = 0; i < STRIP_SPEC.photoCount && cursor < loaded.length; i += 1) {
          if (!next[i]) {
            next[i] = loaded[cursor++];
          }
        }
        for (let i = 0; i < STRIP_SPEC.photoCount && cursor < loaded.length; i += 1) {
          next[i]?.cleanup?.();
          next[i] = loaded[cursor++];
        }
        return next;
      });

      if (loaded.length < STRIP_SPEC.photoCount && filledCount + loaded.length < STRIP_SPEC.photoCount) {
        const remaining = STRIP_SPEC.photoCount - Math.min(STRIP_SPEC.photoCount, filledCount + loaded.length);
        messageParts.push(`Select ${remaining} more photo${remaining === 1 ? '' : 's'} to complete your strip of 3.`);
      }
      setNotice(messageParts.join(' '));
      setStage((curr) => (curr === 'landing' ? 'select' : curr));
    } catch (err) {
      setNotice(err.message || 'Could not read one of the selected photos.');
    } finally {
      setIsLoadingFiles(false);
    }
  };

  // Single-slot replacement
  const triggerReplaceSlot = (idx) => {
    replaceIndexRef.current = idx;
    singleInputRef.current?.click();
  };

  const handleSingleSlotPick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const { valid } = validateImageFiles([file]);
    if (!valid.length) {
      setNotice('Please select a valid image under 25 MB.');
      return;
    }

    const idx = replaceIndexRef.current;
    setIsLoadingFiles(true);
    setNotice('');
    try {
      const decoded = await loadPhotoFromFile(file);
      const newPhoto = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        ...decoded,
        crop: { ...DEFAULT_CROP },
      };
      setPhotos((prev) => {
        const next = [...prev];
        next[idx]?.cleanup?.();
        next[idx] = newPhoto;
        return next;
      });
      setActiveSlot(idx);
    } catch (err) {
      setNotice(err.message || 'Could not load that photo.');
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const removeSlot = (idx) => {
    setPhotos((prev) => {
      const next = [...prev];
      next[idx]?.cleanup?.();
      next[idx] = null;
      return next;
    });
  };

  const moveSlot = (idx, direction) => {
    const target = idx + direction;
    if (target < 0 || target >= STRIP_SPEC.photoCount) return;
    setPhotos((prev) => {
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[target];
      next[target] = temp;
      return next;
    });
    setActiveSlot(target);
  };

  const updateSlotCrop = (idx, nextCrop) => {
    setPhotos((prev) => {
      const next = [...prev];
      if (!next[idx]) return prev;
      next[idx] = { ...next[idx], crop: nextCrop };
      return next;
    });
  };

  const performDriveUpload = async (stripResult, overlayId) => {
    if (!isDriveConfigured()) {
      setUploadState({
        status: 'unconfigured',
        message: 'Google Drive backend URL is not configured yet. Your local download still works!',
        driveFileName: '',
      });
      return;
    }

    setUploadState({
      status: 'uploading',
      message: 'Saving your photo strip to the party album...',
      driveFileName: '',
    });

    try {
      const res = await uploadPhotostrip({
        blob: stripResult.blob,
        filename: stripResult.filename,
        overlayId,
      });
      setUploadState({
        status: 'success',
        message: 'Saved to Dancu’s party album for printing!',
        driveFileName: res.fileName || stripResult.filename,
      });
    } catch (err) {
      setUploadState({
        status: 'error',
        message: err.message || 'Could not upload to Google Drive. You can still download your strip below.',
        driveFileName: '',
      });
    }
  };

  const handleGenerateStrip = async () => {
    if (!allThreeSelected) {
      setNotice('Please choose all 3 photos first.');
      return;
    }
    setIsGenerating(true);
    setNotice('');
    setDownloadCount(0);

    try {
      const result = await generateHighResStrip(photos, selectedOverlay.src, selectedOverlay.slots);
      setGenerated(result);
      setStage('result');

      // Save to local device cache (for offline/demo admin testing)
      saveLocalStrip({
        filename: result.filename,
        dataUrl: result.dataUrl,
        createdAt: result.createdAt,
        sizeBytes: result.blob.size,
        overlayId: selectedOverlay.id,
      });

      // Automatically upload the final composed PNG to Google Drive (non-blocking for local download)
      performDriveUpload(result, selectedOverlay.id);
    } catch (err) {
      setNotice(err.message || 'Could not generate your photo strip. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadToDevice = () => {
    if (!generated?.blob) return;
    downloadBlob(generated.blob, generated.filename);
    setDownloadCount((c) => c + 1);
  };

  const handleStartOver = () => {
    photos.forEach((p) => p?.cleanup?.());
    setPhotos([null, null, null]);
    setGenerated(null);
    setActiveSlot(0);
    setDownloadCount(0);
    setUploadState({ status: 'idle', message: '', driveFileName: '' });
    setNotice('');
    setStage('select');
  };

  return (
    <div className="booth-app">
      {/* Hidden native file inputs */}
      <input
        ref={batchInputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        onChange={handleBatchFilePick}
      />
      <input
        ref={singleInputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={handleSingleSlotPick}
      />

      {/* Top navigation bar for active steps */}
      {stage !== 'landing' && (
        <header className="top-bar">
          <button
            type="button"
            className="top-brand"
            onClick={() => setStage('landing')}
            aria-label="Back to welcome screen"
          >
            <img src={LOGO_URL} alt={EVENT_INFO.brand} className="top-brand-logo" />
            <span className="top-brand-date">{EVENT_INFO.dateDisplay}</span>
          </button>

          <nav className="step-pills" aria-label="Booth progress">
            <span className={`step-pill ${stage === 'select' ? 'is-active' : 'is-done'}`}>1. Photos</span>
            <span
              className={`step-pill ${
                stage === 'customize' ? 'is-active' : stage === 'result' ? 'is-done' : ''
              }`}
            >
              2. Style
            </span>
            <span className={`step-pill ${stage === 'result' ? 'is-active' : ''}`}>3. Save</span>
          </nav>
        </header>
      )}

      <main className="booth-main">
        {/* ================= LANDING ================= */}
        {stage === 'landing' && (
          <section className="landing-card fade-in">
            <div className="date-pill">{EVENT_INFO.dateDisplay}</div>

            <div className="landing-logo-wrap">
              <img src={LOGO_URL} alt={EVENT_INFO.brand} className="landing-logo" />
            </div>

            <h1 className="landing-title">{EVENT_INFO.brand}</h1>
            <p className="landing-subtitle">
              Birthday Photo Booth · <strong>{EVENT_INFO.dateLong}</strong>
            </p>
            <p className="landing-lead">
              Pick 3 favorite shots from your camera roll, frame them just right, and leave with a classic 5 × 15 cm
              photo strip — ready to save and print tonight.
            </p>

            <div className="landing-preview-strip" aria-hidden="true">
              {OVERLAYS.slice(0, 3).map((ov, i) => (
                <div key={ov.id} className={`mini-strip-card tilt-${i}`}>
                  <img src={ov.src} alt="" />
                </div>
              ))}
            </div>

            <div className="landing-actions">
              <button
                type="button"
                className="btn-primary btn-lg"
                onClick={() => setStage('select')}
              >
                Start Photo Strip
              </button>
            </div>

            <ol className="how-it-works">
              <li>
                <span>01</span>
                Choose 3 photos from your gallery
              </li>
              <li>
                <span>02</span>
                Crop, zoom, reorder &amp; pick a frame
              </li>
              <li>
                <span>03</span>
                Download HD strip &amp; send to print
              </li>
            </ol>
          </section>
        )}

        {/* ================= STEP 1: SELECT 3 PHOTOS ================= */}
        {stage === 'select' && (
          <section className="stage-panel fade-in">
            <div className="panel-heading">
              <h2>Select 3 Photos</h2>
              <p>Choose exactly 3 photos from your phone gallery. You can reorder and crop them next.</p>
            </div>

            {notice && (
              <div className="notice-banner" role="status">
                {notice}
              </div>
            )}

            <div className="select-cta-row">
              <button
                type="button"
                className="btn-primary"
                onClick={() => batchInputRef.current?.click()}
                disabled={isLoadingFiles}
              >
                {isLoadingFiles
                  ? 'Loading photos...'
                  : filledCount === 0
                  ? 'Choose 3 Photos from Gallery'
                  : 'Pick / Replace Photos'}
              </button>
              <span className="counter-chip">{filledCount} / 3 selected</span>
            </div>

            <div className="slot-picker-grid">
              {STRIP_SPEC.slots.map((slot, idx) => {
                const item = photos[idx];
                return (
                  <div key={slot.id} className={`slot-card ${item ? 'has-photo' : ''}`}>
                    <div className="slot-card-top">
                      <span className="slot-index">Frame {idx + 1}</span>
                      {item && (
                        <div className="slot-card-controls">
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => moveSlot(idx, -1)}
                            disabled={idx === 0}
                            aria-label={`Move frame ${idx + 1} up`}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => moveSlot(idx, 1)}
                            disabled={idx === STRIP_SPEC.photoCount - 1}
                            aria-label={`Move frame ${idx + 1} down`}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="btn-icon btn-icon-danger"
                            onClick={() => removeSlot(idx)}
                            aria-label={`Remove frame ${idx + 1}`}
                          >
                            ×
                          </button>
                        </div>
                      )}
                    </div>

                    {item ? (
                      <button
                        type="button"
                        className="slot-thumb-btn"
                        onClick={() => triggerReplaceSlot(idx)}
                        title="Tap to replace photo"
                      >
                        <img src={item.previewUrl} alt={`Selected photo ${idx + 1}`} className="slot-thumb" />
                        <span className="slot-replace-tag">Tap to replace</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="slot-empty-btn"
                        onClick={() => triggerReplaceSlot(idx)}
                        disabled={isLoadingFiles}
                      >
                        <span className="plus-circle">+</span>
                        <span>Add Photo {idx + 1}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="stage-footer">
              <button type="button" className="btn-secondary" onClick={() => setStage('landing')}>
                Back
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!allThreeSelected || isLoadingFiles}
                onClick={() => {
                  setNotice('');
                  setActiveSlot(0);
                  setStage('customize');
                }}
              >
                Next: Crop &amp; Frame →
              </button>
            </div>
          </section>
        )}

        {/* ================= STEP 2: CROP, REORDER, OVERLAY & LIVE PREVIEW ================= */}
        {stage === 'customize' && (
          <section className="customize-layout fade-in">
            <div className="customize-controls-col">
              <div className="panel-heading compact">
                <h2>Frame Your Strip</h2>
                <p>Tap a photo to zoom, drag, or reorder. Pick one of {OVERLAYS.length} party overlays below.</p>
              </div>

              {notice && (
                <div className="notice-banner" role="status">
                  {notice}
                </div>
              )}

              {/* Slot tabs */}
              <div className="slot-tabs" role="tablist" aria-label="Select photo frame to edit">
                {STRIP_SPEC.slots.map((slot, idx) => (
                  <button
                    key={slot.id}
                    type="button"
                    role="tab"
                    aria-selected={activeSlot === idx}
                    className={`slot-tab ${activeSlot === idx ? 'is-active' : ''}`}
                    onClick={() => setActiveSlot(idx)}
                  >
                    {photos[idx] && (
                      <img src={photos[idx].previewUrl} alt="" className="slot-tab-thumb" />
                    )}
                    <span>Photo {idx + 1}</span>
                  </button>
                ))}
              </div>

              {/* Active slot interactive cropper */}
              <PhotoSlotEditor
                photo={photos[activeSlot]}
                slotIndex={activeSlot}
                slots={selectedOverlay.slots}
                totalSlots={STRIP_SPEC.photoCount}
                onChangeCrop={(nextCrop) => updateSlotCrop(activeSlot, nextCrop)}
                onMove={(dir) => moveSlot(activeSlot, dir)}
                onReplace={() => triggerReplaceSlot(activeSlot)}
              />

              {/* Overlay selector */}
              <div className="overlay-picker-block">
                <div className="block-label-row">
                  <h3>Choose Overlay Frame</h3>
                  <span>{OVERLAYS.length} styles</span>
                </div>
                <div className="overlay-grid">
                  {OVERLAYS.map((ov) => (
                    <button
                      key={ov.id}
                      type="button"
                      className={`overlay-option ${selectedOverlayId === ov.id ? 'is-selected' : ''}`}
                      onClick={() => setSelectedOverlayId(ov.id)}
                    >
                      <span className="overlay-swatch" style={{ background: ov.swatch }}>
                        <img src={ov.src} alt="" className="overlay-mini-img" />
                      </span>
                      <span className="overlay-meta">
                        <strong>{ov.name}</strong>
                        <small>{ov.description}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Live Preview column */}
            <aside className="customize-preview-col">
              <div className="preview-sticky-card">
                <div className="block-label-row">
                  <h3>Live Preview</h3>
                  <span>5 × 15 cm · 300 DPI</span>
                </div>

                <StripPreviewCanvas
                  photos={photos}
                  overlayUrl={selectedOverlay.src}
                  slots={selectedOverlay.slots}
                />

                <div className="preview-actions">
                  <button
                    type="button"
                    className="btn-primary btn-lg btn-full"
                    onClick={handleGenerateStrip}
                    disabled={isGenerating || !allThreeSelected}
                  >
                    {isGenerating ? 'Generating 300 DPI Strip...' : 'Generate Photo Strip'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-full"
                    onClick={() => setStage('select')}
                    disabled={isGenerating}
                  >
                    ← Change Photos
                  </button>
                </div>
              </div>
            </aside>
          </section>
        )}

        {/* ================= STEP 3: RESULT, DOWNLOAD & AUTO-UPLOAD ================= */}
        {stage === 'result' && generated && (
          <section className="result-panel fade-in">
            <div className="result-header">
              <span className="success-pill">Photo Strip Ready</span>
              <h2>Looking Great!</h2>
              <p>
                High-resolution 5 × 15 cm PNG ({generated.width} × {generated.height} px ·{' '}
                {formatBytes(generated.blob.size)})
              </p>
            </div>

            <div className="result-grid">
              <div className="result-strip-frame">
                <img
                  src={generated.dataUrl}
                  alt="Your generated Dancu, Please! photo strip"
                  className="result-strip-img"
                />
              </div>

              <div className="result-actions-card">
                {/* Local download works independently of Drive upload */}
                <button
                  type="button"
                  className="btn-primary btn-lg btn-full"
                  onClick={handleDownloadToDevice}
                >
                  {downloadCount > 0 ? 'Download to Device Again' : 'Download to Device'}
                </button>

                {downloadCount > 0 && (
                  <p className="download-confirmed">
                    Saved to your device ({downloadCount}×). Tap above anytime to download again.
                  </p>
                )}

                {/* Google Drive auto-upload status box */}
                <div className={`upload-status-box status-${uploadState.status}`} role="status">
                  <div className="upload-status-title">
                    {uploadState.status === 'uploading' && 'Uploading to Party Album...'}
                    {uploadState.status === 'success' && 'Uploaded to Google Drive'}
                    {uploadState.status === 'error' && 'Cloud Upload Issue'}
                    {uploadState.status === 'unconfigured' && 'Local Mode Only'}
                  </div>
                  <p>{uploadState.message}</p>
                  {uploadState.driveFileName && (
                    <code className="upload-filename">{uploadState.driveFileName}</code>
                  )}
                  {uploadState.status === 'error' && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => performDriveUpload(generated, selectedOverlay.id)}
                    >
                      Retry Upload
                    </button>
                  )}
                </div>

                <div className="result-secondary-actions">
                  <button
                    type="button"
                    className="btn-secondary btn-full"
                    onClick={() => setStage('customize')}
                  >
                    Adjust Crop or Frame
                  </button>
                  <button type="button" className="btn-ghost btn-full" onClick={handleStartOver}>
                    Create Another Photo Strip
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="booth-footer">
        <span>
          {EVENT_INFO.brand} · {EVENT_INFO.dateDisplay}
        </span>
        <button
          type="button"
          className="footer-admin-link"
          onClick={() => navigateTo('/admin')}
        >
          Host Admin
        </button>
      </footer>
    </div>
  );
}
