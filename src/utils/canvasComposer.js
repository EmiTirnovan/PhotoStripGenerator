import { STRIP_SPEC } from '../constants/stripSpec';

/**
 * Load an image from a File/Blob with EXIF orientation support when available.
 */
export async function loadPhotoFromFile(file) {
  const objectUrl = URL.createObjectURL(file);

  // Use createImageBitmap when supported (modern mobile browsers auto-apply EXIF rotation)
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        image: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        previewUrl: objectUrl,
        cleanup: () => {
          bitmap.close?.();
          URL.revokeObjectURL(objectUrl);
        },
      };
    } catch {
      // Fall back to HTMLImageElement below
    }
  }

  const img = await loadImageElement(objectUrl);
  return {
    image: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    previewUrl: objectUrl,
    cleanup: () => URL.revokeObjectURL(objectUrl),
  };
}

const overlayCache = new Map();

/**
 * Load and cache a static image asset (e.g. PNG overlay).
 */
export function loadOverlayImage(url) {
  if (overlayCache.has(url)) {
    return overlayCache.get(url);
  }
  const promise = loadImageElement(url).catch((err) => {
    overlayCache.delete(url);
    throw err;
  });
  overlayCache.set(url, promise);
  return promise;
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

/**
 * Compute exact draw rectangle inside a slot so the photo always covers the slot
 * without empty gaps, honoring zoom (>= 1) and normalized offsetX/offsetY in [-1, 1].
 */
export function computeSlotDrawRect(imgWidth, imgHeight, slot, crop) {
  const zoom = Math.max(1, Math.min(3.5, crop?.zoom ?? 1));
  const offsetX = Math.max(-1, Math.min(1, crop?.offsetX ?? 0));
  const offsetY = Math.max(-1, Math.min(1, crop?.offsetY ?? 0));

  // Small 6 px bleed under the opaque overlay border prevents hairline gaps around rounded cutouts
  const bleed = 6;
  const targetX = slot.x - bleed;
  const targetY = slot.y - bleed;
  const targetW = slot.w + bleed * 2;
  const targetH = slot.h + bleed * 2;

  const baseScale = Math.max(targetW / imgWidth, targetH / imgHeight);
  const drawW = imgWidth * baseScale * zoom;
  const drawH = imgHeight * baseScale * zoom;

  const maxPanX = Math.max(0, (drawW - targetW) / 2);
  const maxPanY = Math.max(0, (drawH - targetH) / 2);

  const drawX = targetX + (targetW - drawW) / 2 + offsetX * maxPanX;
  const drawY = targetY + (targetH - drawH) / 2 + offsetY * maxPanY;

  return { drawX, drawY, drawW, drawH, clipX: targetX, clipY: targetY, clipW: targetW, clipH: targetH };
}

/**
 * Render the 3 photos + transparent PNG overlay onto a canvas context.
 * Scales cleanly to any canvas size (preview or full 591×1772 300 DPI).
 */
export function renderStripToCanvas(canvas, photos, overlayImage, slots = STRIP_SPEC.slots) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const scaleX = canvas.width / STRIP_SPEC.widthPx;
  const scaleY = canvas.height / STRIP_SPEC.heightPx;

  ctx.save();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scaleX, scaleY);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Neutral dark matte background inside empty slots before photos load
  ctx.fillStyle = '#141416';
  ctx.fillRect(0, 0, STRIP_SPEC.widthPx, STRIP_SPEC.heightPx);

  slots.forEach((slot, idx) => {
    const item = photos[idx];
    if (!item || !item.image) return;

    const rect = computeSlotDrawRect(item.width, item.height, slot, item.crop);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.clipX, rect.clipY, rect.clipW, rect.clipH);
    ctx.clip();
    ctx.drawImage(item.image, rect.drawX, rect.drawY, rect.drawW, rect.drawH);
    ctx.restore();
  });

  if (overlayImage) {
    ctx.drawImage(overlayImage, 0, 0, STRIP_SPEC.widthPx, STRIP_SPEC.heightPx);
  }

  ctx.restore();
}

/**
 * Generate the final 300 DPI (591 × 1772 px) PNG Blob and data URL.
 */
export async function generateHighResStrip(photos, overlayUrl, slots = STRIP_SPEC.slots) {
  const overlayImage = await loadOverlayImage(overlayUrl);

  const canvas = document.createElement('canvas');
  canvas.width = STRIP_SPEC.widthPx;
  canvas.height = STRIP_SPEC.heightPx;

  renderStripToCanvas(canvas, photos, overlayImage, slots);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error('Could not export PNG from canvas.'));
      },
      'image/png'
    );
  });

  const dataUrl = canvas.toDataURL('image/png');
  const filename = createUniqueStripFilename();

  return {
    blob,
    dataUrl,
    filename,
    width: STRIP_SPEC.widthPx,
    height: STRIP_SPEC.heightPx,
    createdAt: new Date().toISOString(),
  };
}

export function createUniqueStripFilename() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 7);
  return `dancu-please_strip_${stamp}_${rand}.png`;
}
