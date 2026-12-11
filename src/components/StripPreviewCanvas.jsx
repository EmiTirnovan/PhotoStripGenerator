import { useEffect, useRef, useState } from 'react';
import { STRIP_SPEC } from '../constants/stripSpec';
import { loadOverlayImage, renderStripToCanvas } from '../utils/canvasComposer';

/**
 * Live WYSIWYG canvas preview of the 5 × 15 cm photostrip.
 * Uses scaled dimensions (e.g. 296 × 886 px = 0.5× of 300 DPI) for crisp retina display
 * and smooth 60fps updates while dragging/zooming photos.
 */
export default function StripPreviewCanvas({ photos, overlayUrl, slots = STRIP_SPEC.slots, className = '' }) {
  const canvasRef = useRef(null);
  const [overlayImg, setOverlayImg] = useState(null);
  const [overlayError, setOverlayError] = useState(false);

  useEffect(() => {
    let active = true;
    setOverlayError(false);
    loadOverlayImage(overlayUrl)
      .then((img) => {
        if (active) setOverlayImg(img);
      })
      .catch(() => {
        if (active) {
          setOverlayImg(null);
          setOverlayError(true);
        }
      });
    return () => {
      active = false;
    };
  }, [overlayUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderStripToCanvas(canvas, photos, overlayImg, slots);
  }, [photos, overlayImg, slots]);

  return (
    <div className={`strip-preview-shell ${className}`}>
      <canvas
        ref={canvasRef}
        width={Math.round(STRIP_SPEC.widthPx * 0.6)}
        height={Math.round(STRIP_SPEC.heightPx * 0.6)}
        className="strip-preview-canvas"
        aria-label="Live photo strip preview"
      />
      {overlayError && <span className="strip-preview-warning">Overlay image missing</span>}
    </div>
  );
}
