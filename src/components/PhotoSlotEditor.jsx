import { useEffect, useRef, useState } from 'react';
import { DEFAULT_CROP, STRIP_SPEC } from '../constants/stripSpec';
import { computeSlotDrawRect } from '../utils/canvasComposer';

/**
 * Interactive pan + zoom + pinch cropper for one photo slot.
 * Renders via canvas using the exact same `computeSlotDrawRect` math as the final 300 DPI export
 * so what the guest sees is pixel-identical to the printed strip.
 */
export default function PhotoSlotEditor({
  photo,
  slotIndex,
  slots = STRIP_SPEC.slots,
  totalSlots,
  onChangeCrop,
  onMove,
  onReplace,
}) {
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const pointersRef = useRef(new Map());
  const gestureRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const slot = slots[slotIndex] || STRIP_SPEC.slots[slotIndex] || STRIP_SPEC.slots[0];
  const slotAspect = slot.w / slot.h;
  const crop = photo?.crop || DEFAULT_CROP;

  // Render cropped photo into interactive canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !photo?.image) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const localSlot = { x: 0, y: 0, w: canvas.width, h: canvas.height };
    const rect = computeSlotDrawRect(photo.width, photo.height, localSlot, crop);
    ctx.drawImage(photo.image, rect.drawX, rect.drawY, rect.drawW, rect.drawH);
  }, [photo, crop, slot.w, slot.h]);

  // Convert pixel delta on screen into normalized [-1, 1] offset change
  const applyPanDelta = (startCrop, dxPx, dyPx) => {
    const stage = stageRef.current;
    if (!stage || !photo) return startCrop;
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return startCrop;

    const baseScale = Math.max(rect.width / photo.width, rect.height / photo.height);
    const drawW = photo.width * baseScale * startCrop.zoom;
    const drawH = photo.height * baseScale * startCrop.zoom;
    const maxPanX = Math.max(0, (drawW - rect.width) / 2);
    const maxPanY = Math.max(0, (drawH - rect.height) / 2);

    const nextOffsetX =
      maxPanX > 0.5 ? Math.max(-1, Math.min(1, startCrop.offsetX + dxPx / maxPanX)) : 0;
    const nextOffsetY =
      maxPanY > 0.5 ? Math.max(-1, Math.min(1, startCrop.offsetY + dyPx / maxPanY)) : 0;

    return { ...startCrop, offsetX: nextOffsetX, offsetY: nextOffsetY };
  };

  const handlePointerDown = (e) => {
    if (!photo) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setIsDragging(true);

    const pts = Array.from(pointersRef.current.values());
    if (pts.length === 1) {
      gestureRef.current = {
        mode: 'pan',
        startX: pts[0].x,
        startY: pts[0].y,
        startCrop: { ...crop },
      };
    } else if (pts.length === 2) {
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      gestureRef.current = {
        mode: 'pinch',
        startDist: dist,
        startMidX: (pts[0].x + pts[1].x) / 2,
        startMidY: (pts[0].y + pts[1].y) / 2,
        startCrop: { ...crop },
      };
    }
  };

  const handlePointerMove = (e) => {
    if (!pointersRef.current.has(e.pointerId) || !gestureRef.current) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = Array.from(pointersRef.current.values());

    if (gestureRef.current.mode === 'pan' && pts.length === 1) {
      const dx = pts[0].x - gestureRef.current.startX;
      const dy = pts[0].y - gestureRef.current.startY;
      onChangeCrop(applyPanDelta(gestureRef.current.startCrop, dx, dy));
    } else if (gestureRef.current.mode === 'pinch' && pts.length >= 2) {
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const ratio = dist / gestureRef.current.startDist;
      const nextZoom = Math.max(1, Math.min(3, gestureRef.current.startCrop.zoom * ratio));
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const dx = midX - gestureRef.current.startMidX;
      const dy = midY - gestureRef.current.startMidY;
      const zoomedCrop = { ...gestureRef.current.startCrop, zoom: nextZoom };
      onChangeCrop(applyPanDelta(zoomedCrop, dx, dy));
    }
  };

  const handlePointerUp = (e) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      gestureRef.current = null;
      setIsDragging(false);
    } else if (pointersRef.current.size === 1) {
      const [remaining] = Array.from(pointersRef.current.values());
      gestureRef.current = {
        mode: 'pan',
        startX: remaining.x,
        startY: remaining.y,
        startCrop: { ...crop },
      };
    }
  };

  const handleWheel = (e) => {
    if (!photo) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.1 : -0.1;
    const nextZoom = Math.max(1, Math.min(3, Number((crop.zoom + step).toFixed(2))));
    onChangeCrop({ ...crop, zoom: nextZoom });
  };

  return (
    <div className="crop-editor-card">
      <div className="crop-editor-header">
        <span className="slot-badge">
          {slot.label} of {totalSlots}
        </span>
        <div className="crop-header-actions">
          <button
            type="button"
            className="btn-icon"
            onClick={() => onMove(-1)}
            disabled={slotIndex === 0}
            aria-label="Move photo up"
            title="Move up"
          >
            ↑
          </button>
          <button
            type="button"
            className="btn-icon"
            onClick={() => onMove(1)}
            disabled={slotIndex === totalSlots - 1}
            aria-label="Move photo down"
            title="Move down"
          >
            ↓
          </button>
          <button type="button" className="btn-ghost-sm" onClick={onReplace}>
            Replace
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`crop-stage ${isDragging ? 'is-dragging' : ''}`}
        style={{ aspectRatio: `${slotAspect}` }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      >
        <canvas ref={canvasRef} width={slot.w} height={slot.h} className="crop-stage-canvas" />
        <div className="crop-grid" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
        <div className="crop-hint-pill">Drag to reposition · Pinch or slide to zoom</div>
      </div>

      <div className="crop-controls">
        <label className="zoom-label" htmlFor={`zoom-slider-${slotIndex}`}>
          <span>Zoom</span>
          <strong>{Math.round(crop.zoom * 100)}%</strong>
        </label>
        <div className="zoom-row">
          <button
            type="button"
            className="btn-icon"
            onClick={() => onChangeCrop({ ...crop, zoom: Math.max(1, Number((crop.zoom - 0.15).toFixed(2))) })}
            aria-label="Zoom out"
          >
            −
          </button>
          <input
            id={`zoom-slider-${slotIndex}`}
            type="range"
            min="1"
            max="3"
            step="0.02"
            value={crop.zoom}
            onChange={(e) => onChangeCrop({ ...crop, zoom: Number(e.target.value) })}
            className="zoom-slider"
          />
          <button
            type="button"
            className="btn-icon"
            onClick={() => onChangeCrop({ ...crop, zoom: Math.min(3, Number((crop.zoom + 0.15).toFixed(2))) })}
            aria-label="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => onChangeCrop({ ...DEFAULT_CROP })}
            disabled={crop.zoom === 1 && crop.offsetX === 0 && crop.offsetY === 0}
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
