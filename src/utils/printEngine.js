import { jsPDF } from 'jspdf';
import { EVENT_INFO, STRIP_SPEC } from '../constants/stripSpec';

/**
 * Print Engine specification:
 * - Sheet: A4 Landscape = 297 × 210 mm
 * - Photostrip: exact 50 × 150 mm
 * - Capacity: 5 strips per page
 * - Horizontal layout: 15.5 mm left + 5×50 mm strips + 4×4 mm gutters + 15.5 mm right = 297.0 mm
 * - Vertical layout: 30 mm top + 150 mm strip + 30 mm bottom = 210.0 mm
 * - Cutting guides: precision L-shaped corner crop marks offset 2 mm outside every strip edge
 *   plus light dashed guillotine guide ticks in the page margins so strips never get marked.
 */
export const PRINT_LAYOUT = {
  pageWidthMm: 297,
  pageHeightMm: 210,
  stripWidthMm: STRIP_SPEC.widthMm, // 50
  stripHeightMm: STRIP_SPEC.heightMm, // 150
  stripsPerPage: 5,
  gutterMm: 4,
  marginXMm: 15.5, // (297 - (5*50 + 4*4)) / 2
  marginYMm: 30, // (210 - 150) / 2
  cropOffsetMm: 2,
  cropLengthMm: 6,
};

function drawCropMarks(doc, x, y, w, h) {
  const off = PRINT_LAYOUT.cropOffsetMm;
  const len = PRINT_LAYOUT.cropLengthMm;

  doc.setDrawColor(45, 45, 52);
  doc.setLineWidth(0.2);

  // Top-left corner
  doc.line(x, y - off - len, x, y - off);
  doc.line(x - off - len, y, x - off, y);

  // Top-right corner
  doc.line(x + w, y - off - len, x + w, y - off);
  doc.line(x + w + off, y, x + w + off + len, y);

  // Bottom-left corner
  doc.line(x, y + h + off, x, y + h + off + len);
  doc.line(x - off - len, y + h, x - off, y + h);

  // Bottom-right corner
  doc.line(x + w, y + h + off, x + w, y + h + off + len);
  doc.line(x + w + off, y + h, x + w + off + len, y + h);

  // Subtle hairline frame border for exact cut reference
  doc.setDrawColor(195, 195, 200);
  doc.setLineWidth(0.1);
  doc.rect(x, y, w, h);
}

function drawPageChrome(doc, pageIndex, totalPages, stripsOnPage) {
  const { pageWidthMm, pageHeightMm, marginXMm } = PRINT_LAYOUT;

  // Top header — well above crop marks (y = 11 mm)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(40, 36, 46);
  doc.text(`${EVENT_INFO.brand}  ·  ${EVENT_INFO.dateDisplay}  ·  PRINT SHEET`, marginXMm, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(95, 92, 102);
  doc.text(
    `Page ${pageIndex + 1} of ${totalPages}  (${stripsOnPage} strip${stripsOnPage === 1 ? '' : 's'})`,
    pageWidthMm - marginXMm,
    11,
    { align: 'right' }
  );

  // Print instruction reminder
  doc.setFontSize(7.5);
  doc.setTextColor(120, 48, 72);
  doc.text(
    'PRINT AT 100% / ACTUAL SIZE — DO NOT SCALE OR FIT TO PAGE  (Strip size: 50 × 150 mm on A4 Landscape 297 × 210 mm)',
    marginXMm,
    16
  );

  // Bottom 50 mm physical calibration ruler so the operator can verify 100% scale with a ruler
  const rulerY = pageHeightMm - 11;
  const rulerW = 50;
  doc.setDrawColor(50, 46, 56);
  doc.setLineWidth(0.25);
  doc.line(marginXMm, rulerY, marginXMm + rulerW, rulerY);
  // Ticks every 10 mm
  for (let mm = 0; mm <= rulerW; mm += 10) {
    const tickH = mm === 0 || mm === rulerW ? 3 : 1.8;
    doc.line(marginXMm + mm, rulerY - tickH, marginXMm + mm, rulerY);
  }
  doc.setFontSize(7);
  doc.setTextColor(85, 82, 92);
  doc.text('Scale check: exactly 50 mm (5 cm)', marginXMm + rulerW + 3, rulerY - 0.3);

  doc.text(`Generated ${new Date().toLocaleDateString()}`, pageWidthMm - marginXMm, rulerY - 0.3, {
    align: 'right',
  });
}

/**
 * Generate a multi-page print-ready A4 Landscape PDF containing up to 5 photostrips per page.
 *
 * @param {Array<{ filename: string, dataUrl: string }>} strips
 * @returns {{ blob: Blob, filename: string, pageCount: number, stripCount: number }}
 */
export function generatePrintReadyPdf(strips) {
  if (!strips || strips.length === 0) {
    throw new Error('Select at least one photostrip to generate a print PDF.');
  }

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
    hotfixes: ['px_scaling'],
  });

  const {
    stripWidthMm,
    stripHeightMm,
    stripsPerPage,
    gutterMm,
    marginXMm,
    marginYMm,
  } = PRINT_LAYOUT;

  const totalPages = Math.ceil(strips.length / stripsPerPage);

  for (let page = 0; page < totalPages; page += 1) {
    if (page > 0) {
      doc.addPage('a4', 'landscape');
    }

    const startIdx = page * stripsPerPage;
    const pageStrips = strips.slice(startIdx, startIdx + stripsPerPage);

    drawPageChrome(doc, page, totalPages, pageStrips.length);

    pageStrips.forEach((strip, slotIndex) => {
      const x = marginXMm + slotIndex * (stripWidthMm + gutterMm);
      const y = marginYMm;

      // Exact physical placement: 50 × 150 mm
      doc.addImage(strip.dataUrl, 'PNG', x, y, stripWidthMm, stripHeightMm, undefined, 'FAST');
      drawCropMarks(doc, x, y, stripWidthMm, stripHeightMm);

      // Tiny discreet index label under bottom crop mark
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(125, 122, 132);
      doc.text(
        `#${startIdx + slotIndex + 1}`,
        x + stripWidthMm / 2,
        y + stripHeightMm + PRINT_LAYOUT.cropOffsetMm + PRINT_LAYOUT.cropLengthMm + 3.2,
        { align: 'center' }
      );
    });
  }

  const blob = doc.output('blob');
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(
    now.getMinutes()
  )}${pad(now.getSeconds())}`;
  const filename = `dancu-please_print-a4_${stamp}_${strips.length}strips.pdf`;

  return {
    blob,
    filename,
    pageCount: totalPages,
    stripCount: strips.length,
  };
}
