// Photostrip physical and pixel specification: 5 × 15 cm at 300 DPI
export const STRIP_SPEC = {
  dpi: 300,
  widthMm: 50,
  heightMm: 150,
  widthPx: 591, // Math.round(50 / 25.4 * 300)
  heightPx: 1772, // Math.round(150 / 25.4 * 300)
  photoCount: 3,
  // Default slot fallback (overridden per overlay below to match each PNG's exact transparent cutouts)
  slots: [
    { id: 0, label: 'Photo 1', x: 56, y: 64, w: 478, h: 389 },
    { id: 1, label: 'Photo 2', x: 56, y: 485, w: 478, h: 392 },
    { id: 2, label: 'Photo 3', x: 56, y: 911, w: 478, h: 392 },
  ],
};

export const EVENT_INFO = {
  brand: 'Dancu, Please!',
  subtitle: 'Birthday Photo Booth',
  dateDisplay: '20.12.2026',
  dateLong: '20 December 2026',
};

const BASE = import.meta.env.BASE_URL || '/';

export function assetPath(relativePath) {
  const clean = relativePath.replace(/^\/+/, '');
  return `${BASE}${clean}`;
}

export const LOGO_URL = assetPath('logo.png');

export const OVERLAYS = [
  {
    id: 'overlay-1',
    name: 'Film Tape',
    description: 'Kodak 400 & tape',
    src: assetPath('overlays/overlay-1.png'),
    swatch: 'linear-gradient(135deg, #161618, #2b2c30)',
    slots: [
      { id: 0, label: 'Photo 1', x: 56, y: 64, w: 478, h: 389 },
      { id: 1, label: 'Photo 2', x: 56, y: 485, w: 478, h: 392 },
      { id: 2, label: 'Photo 3', x: 56, y: 911, w: 478, h: 392 },
    ],
  },
  {
    id: 'overlay-2',
    name: 'Red Slash',
    description: 'Halftone & red ink',
    src: assetPath('overlays/overlay-2.png'),
    swatch: 'linear-gradient(135deg, #181012, #8c141c)',
    slots: [
      { id: 0, label: 'Photo 1', x: 57, y: 60, w: 479, h: 390 },
      { id: 1, label: 'Photo 2', x: 57, y: 482, w: 479, h: 393 },
      { id: 2, label: 'Photo 3', x: 57, y: 909, w: 479, h: 393 },
    ],
  },
  {
    id: 'overlay-3',
    name: 'Crimson Paint',
    description: 'Splatter & doodles',
    src: assetPath('overlays/overlay-3.png'),
    swatch: 'linear-gradient(135deg, #21090c, #b51524)',
    slots: [
      { id: 0, label: 'Photo 1', x: 58, y: 91, w: 473, h: 338 },
      { id: 1, label: 'Photo 2', x: 56, y: 471, w: 475, h: 342 },
      { id: 2, label: 'Photo 3', x: 56, y: 852, w: 475, h: 343 },
    ],
  },
  {
    id: 'overlay-4',
    name: 'Disco Chrome',
    description: 'Y2K metal & disco ball',
    src: assetPath('overlays/overlay-4.png'),
    swatch: 'linear-gradient(135deg, #4b4e54, #9ca2ad)',
    slots: [
      { id: 0, label: 'Photo 1', x: 53, y: 87, w: 485, h: 342 },
      { id: 1, label: 'Photo 2', x: 53, y: 467, w: 487, h: 349 },
      { id: 2, label: 'Photo 3', x: 53, y: 854, w: 485, h: 346 },
    ],
  },
  {
    id: 'overlay-5',
    name: 'Punk Frame',
    description: 'Red borders & bolt',
    src: assetPath('overlays/overlay-5.png'),
    swatch: 'linear-gradient(135deg, #170a0d, #c41826)',
    slots: [
      { id: 0, label: 'Photo 1', x: 57, y: 111, w: 479, h: 374 },
      { id: 1, label: 'Photo 2', x: 57, y: 523, w: 481, h: 379 },
      { id: 2, label: 'Photo 3', x: 57, y: 938, w: 479, h: 381 },
    ],
  },
  {
    id: 'overlay-6',
    name: 'Acid Chrome',
    description: 'Liquid chrome & lime',
    src: assetPath('overlays/overlay-6.png'),
    swatch: 'linear-gradient(135deg, #323a35, #7fe02b)',
    slots: [
      { id: 0, label: 'Photo 1', x: 57, y: 106, w: 479, h: 378 },
      { id: 1, label: 'Photo 2', x: 57, y: 515, w: 480, h: 380 },
      { id: 2, label: 'Photo 3', x: 57, y: 934, w: 482, h: 378 },
    ],
  },
];

export const DEFAULT_CROP = {
  zoom: 1,
  offsetX: 0, // normalized [-1, 1] of available horizontal pan range
  offsetY: 0, // normalized [-1, 1] of available vertical pan range
};
