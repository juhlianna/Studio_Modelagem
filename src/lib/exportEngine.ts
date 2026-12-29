import { jsPDF } from 'jspdf';
import { PatternPiece, SIZE_COLORS, SizeCode } from '../types/pattern';
import {
  computeNotchGeometry,
  computeSeamAllowancePolygon,
  getGradedNodes,
  getWorkspaceBounds,
  localToWorld,
  nodesToSvgPath,
  polygonToSvgPath,
  round2,
  sampleNodesPolyline,
} from './vectorEngine';

export type PaperFormatId = 'A4' | 'A3' | 'A2' | 'A1' | 'custom';

export const PAPER_FORMATS: Record<Exclude<PaperFormatId, 'custom'>, { label: string; w: number; h: number }> = {
  A4: { label: 'A4 (210 × 297 mm)', w: 210, h: 297 },
  A3: { label: 'A3 (297 × 420 mm)', w: 297, h: 420 },
  A2: { label: 'A2 (420 × 594 mm)', w: 420, h: 594 },
  A1: { label: 'A1 (594 × 841 mm)', w: 594, h: 841 },
};

export interface PdfExportOptions {
  projectName: string;
  format: PaperFormatId;
  customWidthMm?: number;
  customHeightMm?: number;
  overlapMm: number; // assembly margin per page edge
  showSeamLine: boolean;
  showStitchLine: boolean;
  showNotches: boolean;
  showGrainline: boolean;
  showGrading: boolean;
  gradingSizes: SizeCode[];
  includeInstructions: boolean;
}

export function getPdfGridPreview(
  pieces: PatternPiece[],
  format: PaperFormatId,
  overlapMm: number,
  customW = 210,
  customH = 297
): { cols: number; rows: number; totalPages: number; pageW: number; pageH: number; contentW: number; contentH: number; patternW: number; patternH: number } {
  const pageW = format === 'custom' ? Math.max(100, customW) : PAPER_FORMATS[format].w;
  const pageH = format === 'custom' ? Math.max(100, customH) : PAPER_FORMATS[format].h;
  const safeOverlap = Math.max(5, Math.min(30, overlapMm));
  const printableW = pageW - safeOverlap * 2;
  const printableH = pageH - safeOverlap * 2;

  const b = getWorkspaceBounds(pieces, true);
  const pad = 12;
  const contentW = Math.max(20, b.width + pad * 2);
  const contentH = Math.max(20, b.height + pad * 2);

  const cols = Math.max(1, Math.ceil(contentW / printableW));
  const rows = Math.max(1, Math.ceil(contentH / printableH));

  return {
    cols,
    rows,
    totalPages: cols * rows,
    pageW,
    pageH,
    contentW: round2(contentW),
    contentH: round2(contentH),
    patternW: round2(b.width),
    patternH: round2(b.height),
  };
}

/**
 * Exports a genuine 1:1 millimeter-scale multi-page tiled PDF using jsPDF.
 * Includes registration alignment crosshairs, assembly frame, 5x5 cm calibration test square,
 * cut lines, stitch lines, notches, grainlines, fold indications, grading nest, and Portuguese print guide.
 */
export function exportRealScalePdf(pieces: PatternPiece[], opts: PdfExportOptions): void {
  const visiblePieces = pieces.filter((p) => p.visible && p.nodes.length >= 2);
  if (visiblePieces.length === 0) return;

  const preview = getPdfGridPreview(
    visiblePieces,
    opts.format,
    opts.overlapMm,
    opts.customWidthMm,
    opts.customHeightMm
  );
  const { pageW, pageH, cols, rows } = preview;
  const margin = Math.max(5, Math.min(30, opts.overlapMm));
  const printableW = pageW - margin * 2;
  const printableH = pageH - margin * 2;

  const b = getWorkspaceBounds(visiblePieces, true);
  const globalPad = 12;
  const originX = b.minX - globalPad;
  const originY = b.minY - globalPad;

  const orientation = pageW > pageH ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: [pageW, pageH] });

  const totalPages = cols * rows;
  let pageNum = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      pageNum++;
      if (pageNum > 1) doc.addPage([pageW, pageH], orientation);

      const tileOriginX = originX + c * printableW;
      const tileOriginY = originY + r * printableH;

      const toPdf = (wx: number, wy: number) => ({
        x: wx - tileOriginX + margin,
        y: wy - tileOriginY + margin,
      });

      // Clip all pattern lines strictly inside the printable assembly frame using PDF graphics state
      doc.saveGraphicsState();
      doc.rect(margin, margin, printableW, printableH);
      doc.clip();

      // Subtle cm reference ticks inside printable border
      doc.setDrawColor(232, 239, 234);
      doc.setLineWidth(0.12);
      const startGx = Math.floor(tileOriginX / 10) * 10;
      const startGy = Math.floor(tileOriginY / 10) * 10;
      for (let gx = startGx; gx <= tileOriginX + printableW; gx += 10) {
        const px = gx - tileOriginX + margin;
        doc.line(px, margin, px, margin + printableH);
      }
      for (let gy = startGy; gy <= tileOriginY + printableH; gy += 10) {
        const py = gy - tileOriginY + margin;
        doc.line(margin, py, margin + printableW, py);
      }

      // Draw each pattern piece at exact 1:1 mm scale
      for (const piece of visiblePieces) {
        // Optional grading overlay
        if (opts.showGrading && opts.gradingSizes.length > 0) {
          for (const sz of opts.gradingSizes) {
            if (sz === piece.sizeLabel) continue;
            const gNodes = getGradedNodes(piece, sz);
            const gPoly = sampleNodesPolyline(gNodes, piece.closed, 8).map((pt) => {
              const wpt = localToWorld(piece, pt);
              return toPdf(wpt.x, wpt.y);
            });
            const hex = SIZE_COLORS[sz] || '#668374';
            const [cr, cg, cb] = hexToRgb(hex);
            doc.setDrawColor(cr, cg, cb);
            doc.setLineWidth(0.28);
            doc.setLineDashPattern([2, 1.5], 0);
            drawPolyline(doc, gPoly, piece.closed);
          }
          doc.setLineDashPattern([], 0);
        }

        const seamPoly = computeSeamAllowancePolygon(
          piece.nodes,
          piece.closed,
          piece.defaultSeamMm,
          piece.customEdgeSeams
        );
        const hasSeam = seamPoly.length > 2;

        // Stitch line (base contour)
        if (opts.showStitchLine) {
          const basePoly = sampleNodesPolyline(piece.nodes, piece.closed, 10).map((pt) => {
            const wpt = localToWorld(piece, pt);
            return toPdf(wpt.x, wpt.y);
          });
          if (hasSeam) {
            doc.setDrawColor(184, 146, 70); // gold dashed stitch line
            doc.setLineWidth(0.32);
            doc.setLineDashPattern([2.5, 1.5], 0);
          } else {
            doc.setDrawColor(20, 51, 38); // solid forest cut line when seam=0
            doc.setLineWidth(0.45);
            doc.setLineDashPattern([], 0);
          }
          drawPolyline(doc, basePoly, piece.closed);
          doc.setLineDashPattern([], 0);
        }

        // Cut line (seam allowance outer border)
        if (opts.showSeamLine && hasSeam) {
          const cutPoly = seamPoly.map((pt) => {
            const wpt = localToWorld(piece, pt);
            return toPdf(wpt.x, wpt.y);
          });
          doc.setDrawColor(20, 51, 38);
          doc.setLineWidth(0.48);
          drawPolyline(doc, cutPoly, true);
        }

        // Notches
        if (opts.showNotches) {
          doc.setDrawColor(180, 42, 42);
          doc.setLineWidth(0.32);
          for (const nt of piece.notches) {
            const geom = computeNotchGeometry(piece.nodes, piece.closed, nt);
            if (!geom) continue;
            const tip = toPdf(localToWorld(piece, geom.tip).x, localToWorld(piece, geom.tip).y);
            if (nt.kind === 'v') {
              const l = toPdf(localToWorld(piece, geom.left).x, localToWorld(piece, geom.left).y);
              const rt = toPdf(localToWorld(piece, geom.right).x, localToWorld(piece, geom.right).y);
              doc.line(l.x, l.y, tip.x, tip.y);
              doc.line(rt.x, rt.y, tip.x, tip.y);
            } else {
              const bs = toPdf(localToWorld(piece, geom.base).x, localToWorld(piece, geom.base).y);
              doc.line(bs.x, bs.y, tip.x, tip.y);
            }
          }
        }

        // Grainline / Fold / Internal lines
        if (opts.showGrainline) {
          for (const ln of piece.internalLines) {
            const a = toPdf(
              localToWorld(piece, { x: ln.x1, y: ln.y1 }).x,
              localToWorld(piece, { x: ln.x1, y: ln.y1 }).y
            );
            const z = toPdf(
              localToWorld(piece, { x: ln.x2, y: ln.y2 }).x,
              localToWorld(piece, { x: ln.x2, y: ln.y2 }).y
            );
            doc.setDrawColor(ln.kind === 'fold' ? 184 : 63, ln.kind === 'fold' ? 146 : 90, ln.kind === 'fold' ? 70 : 76);
            doc.setLineWidth(ln.kind === 'fold' ? 0.35 : 0.28);
            if (ln.kind === 'dart' || ln.kind === 'elastic') {
              doc.setLineDashPattern([1.5, 1.2], 0);
            }
            doc.line(a.x, a.y, z.x, z.y);
            doc.setLineDashPattern([], 0);

            if (ln.kind === 'grainline') {
              drawArrowHead(doc, a, z, 2.2);
              drawArrowHead(doc, z, a, 2.2);
            }
            if (ln.label) {
              doc.setFontSize(6.5);
              doc.setTextColor(63, 90, 76);
              doc.text(ln.label, (a.x + z.x) / 2 + 1.5, (a.y + z.y) / 2);
            }
          }
        }

        // Piece identification label at center
        const pb = sampleNodesPolyline(piece.nodes, piece.closed, 4);
        if (pb.length > 0) {
          const avgX = pb.reduce((s, p) => s + p.x, 0) / pb.length;
          const avgY = pb.reduce((s, p) => s + p.y, 0) / pb.length;
          const wCenter = localToWorld(piece, { x: avgX, y: avgY });
          const pdfC = toPdf(wCenter.x, wCenter.y);
          doc.setTextColor(20, 51, 38);
          doc.setFontSize(8.5);
          doc.setFont('helvetica', 'bold');
          doc.text(piece.name, pdfC.x, pdfC.y - 2, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7);
          const meta = `Tam: ${piece.sizeLabel} | Cortar ${piece.cutQuantity}x${piece.onFold ? ' (na dobra)' : ''}${
            piece.defaultSeamMm > 0 ? ` | Margem ${piece.defaultSeamMm / 10} cm` : ''
          }`;
          doc.text(meta, pdfC.x, pdfC.y + 2.5, { align: 'center' });
        }
      }

      // 5 x 5 cm (50 x 50 mm) calibration test square on Page 1
      if (pageNum === 1) {
        const sx = margin + 6;
        const sy = margin + 6;
        doc.setDrawColor(20, 51, 38);
        doc.setLineWidth(0.5);
        doc.rect(sx, sy, 50, 50);
        doc.setDrawColor(184, 146, 70);
        doc.setLineWidth(0.25);
        doc.line(sx, sy + 25, sx + 50, sy + 25);
        doc.line(sx + 25, sy, sx + 25, sy + 50);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(20, 51, 38);
        doc.text('QUADRADO DE TESTE', sx + 25, sy + 21, { align: 'center' });
        doc.setFontSize(9);
        doc.text('5 × 5 cm', sx + 25, sy + 27, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6);
        doc.text('(50 × 50 mm)', sx + 25, sy + 32, { align: 'center' });
      }

      doc.restoreGraphicsState();

      // Assembly trim frame (dashed border for taping tiles together)
      doc.setDrawColor(142, 169, 154);
      doc.setLineWidth(0.28);
      doc.setLineDashPattern([3, 2], 0);
      doc.rect(margin, margin, printableW, printableH);
      doc.setLineDashPattern([], 0);

      // Registration alignment crosshairs at all 4 tile corners
      const corners = [
        [margin, margin],
        [margin + printableW, margin],
        [margin, margin + printableH],
        [margin + printableW, margin + printableH],
      ];
      doc.setDrawColor(20, 51, 38);
      doc.setLineWidth(0.32);
      for (const [cx, cy] of corners) {
        doc.line(cx - 3.5, cy, cx + 3.5, cy);
        doc.line(cx, cy - 3.5, cx, cy + 3.5);
        doc.circle(cx, cy, 1.4);
      }

      // Header & footer metadata outside trim frame
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(20, 51, 38);
      doc.text(
        `Juhlianna Modelagem Digital — ${opts.projectName}`,
        margin,
        Math.max(4, margin - 3)
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(63, 90, 76);
      doc.text(
        `Escala real 1:1 (100%) | Pág. ${pageNum}/${totalPages} · L${r + 1}-C${c + 1}`,
        margin + printableW,
        Math.max(4, margin - 3),
        { align: 'right' }
      );

      if (opts.includeInstructions) {
        doc.setFontSize(6.3);
        doc.setTextColor(95, 114, 104);
        doc.text(
          'IMPRESSÃO: Use escala 100% / Tamanho Real (NÃO marcar "Ajustar à página"). Meça o quadrado de 5 × 5 cm na página 1 antes de cortar.',
          margin,
          pageH - Math.max(3, margin * 0.4)
        );
      }
    }
  }

  const safeName = opts.projectName.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'molde';
  doc.save(`${safeName}-${opts.format.toLowerCase()}-1a1.pdf`);
}

function drawPolyline(doc: jsPDF, pts: { x: number; y: number }[], closed: boolean): void {
  if (pts.length < 2) return;
  for (let i = 0; i < pts.length - 1; i++) {
    doc.line(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
  }
  if (closed) {
    const last = pts[pts.length - 1];
    doc.line(last.x, last.y, pts[0].x, pts[0].y);
  }
}

function drawArrowHead(doc: jsPDF, from: { x: number; y: number }, to: { x: number; y: number }, size: number): void {
  const dx = from.x - to.x;
  const dy = from.y - to.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  doc.line(to.x, to.y, to.x + ux * size + px * size * 0.55, to.y + uy * size + py * size * 0.55);
  doc.line(to.x, to.y, to.x + ux * size - px * size * 0.55, to.y + uy * size - py * size * 0.55);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Exports pure millimeter SVG preserving exact real-world dimensions and layers.
 */
export function exportVectorSvg(
  pieces: PatternPiece[],
  projectName: string,
  gradingSizes: SizeCode[] = []
): void {
  const visible = pieces.filter((p) => p.visible && p.nodes.length >= 2);
  if (visible.length === 0) return;

  const b = getWorkspaceBounds(visible, true);
  const pad = 15;
  const vx = round2(b.minX - pad);
  const vy = round2(b.minY - pad);
  const vw = round2(b.width + pad * 2);
  const vh = round2(b.height + pad * 2);

  const layers = visible
    .map((p) => {
      const worldNodes = p.nodes.map((n) => {
        const wp = localToWorld(p, n);
        const wi = n.handleIn ? localToWorld(p, n.handleIn) : undefined;
        const wo = n.handleOut ? localToWorld(p, n.handleOut) : undefined;
        return { ...n, x: wp.x, y: wp.y, handleIn: wi, handleOut: wo };
      });
      const stitchD = nodesToSvgPath(worldNodes, p.closed);
      const seamPts = computeSeamAllowancePolygon(p.nodes, p.closed, p.defaultSeamMm, p.customEdgeSeams).map((pt) =>
        localToWorld(p, pt)
      );
      const cutD = seamPts.length > 2 ? polygonToSvgPath(seamPts, true) : '';

      const gradingSvg = gradingSizes
        .filter((sz) => sz !== p.sizeLabel)
        .map((sz) => {
          const gPts = sampleNodesPolyline(getGradedNodes(p, sz), p.closed, 8).map((pt) =>
            localToWorld(p, pt)
          );
          return `<path d="${polygonToSvgPath(gPts, p.closed)}" fill="none" stroke="${
            SIZE_COLORS[sz] || '#668374'
          }" stroke-width="0.35" stroke-dasharray="2 1.5"/>`;
        })
        .join('\n');

      const notchesSvg = p.notches
        .map((nt) => {
          const geom = computeNotchGeometry(p.nodes, p.closed, nt);
          if (!geom) return '';
          const tip = localToWorld(p, geom.tip);
          if (nt.kind === 'v') {
            const l = localToWorld(p, geom.left);
            const r = localToWorld(p, geom.right);
            return `<polyline points="${l.x},${l.y} ${tip.x},${tip.y} ${r.x},${r.y}" fill="none" stroke="#B42A2A" stroke-width="0.35"/>`;
          }
          const bs = localToWorld(p, geom.base);
          return `<line x1="${bs.x}" y1="${bs.y}" x2="${tip.x}" y2="${tip.y}" stroke="#B42A2A" stroke-width="0.35"/>`;
        })
        .join('\n');

      const linesSvg = p.internalLines
        .map((ln) => {
          const a = localToWorld(p, { x: ln.x1, y: ln.y1 });
          const z = localToWorld(p, { x: ln.x2, y: ln.y2 });
          return `<line x1="${a.x}" y1="${a.y}" x2="${z.x}" y2="${z.y}" stroke="${
            ln.kind === 'fold' ? '#B89246' : '#3F5A4C'
          }" stroke-width="0.35"/>`;
        })
        .join('\n');

      return `
  <g id="piece-${p.id}">
    ${gradingSvg}
    ${cutD ? `<path d="${cutD}" fill="none" stroke="#143326" stroke-width="0.5"/>` : ''}
    <path d="${stitchD}" fill="none" stroke="${cutD ? '#B89246' : '#143326'}" stroke-width="${
        cutD ? '0.35' : '0.5'
      }" ${cutD ? 'stroke-dasharray="3 2"' : ''}/>
    ${notchesSvg}
    ${linesSvg}
  </g>`;
    })
    .join('\n');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${vw}mm" height="${vh}mm" viewBox="${vx} ${vy} ${vw} ${vh}">
  <title>${escapeXml(projectName)} — Juhlianna Modelagem Digital (mm 1:1)</title>
  ${layers}
</svg>`;

  downloadTextFile(svg, `${slugify(projectName)}.svg`, 'image/svg+xml;charset=utf-8');
}

/**
 * Exports standard AutoCAD ASCII DXF preserving real-world millimeter units ($INSUNITS = 4)
 * with separated CAD layers: CORTE, COSTURA, PIQUES, FIO, GRADACAO, TEXTO.
 */
export function exportVectorDxf(
  pieces: PatternPiece[],
  projectName: string,
  gradingSizes: SizeCode[] = []
): void {
  const visible = pieces.filter((p) => p.visible && p.nodes.length >= 2);
  if (visible.length === 0) return;

  const lines: string[] = [
    '0', 'SECTION', '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1015',
    '9', '$INSUNITS', '70', '4', // 4 = Millimeters
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', '6',
    ...dxfLayer('CORTE', 3),
    ...dxfLayer('COSTURA', 2),
    ...dxfLayer('PIQUES', 1),
    ...dxfLayer('FIO', 4),
    ...dxfLayer('GRADACAO', 5),
    ...dxfLayer('TEXTO', 7),
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  // Note: DXF Y-axis points UP while SVG Y-axis points DOWN. Flip Y to preserve orientation.
  const b = getWorkspaceBounds(visible, true);
  const flipY = (y: number) => round2(b.maxY - y);

  for (const p of visible) {
    const seamPts = computeSeamAllowancePolygon(p.nodes, p.closed, p.defaultSeamMm, p.customEdgeSeams);
    const hasSeam = seamPts.length > 2;

    if (hasSeam) {
      const worldSeam = seamPts.map((pt) => {
        const w = localToWorld(p, pt);
        return { x: round2(w.x), y: flipY(w.y) };
      });
      lines.push(...dxfLwPolyline('CORTE', worldSeam, true));
    }

    const basePoly = sampleNodesPolyline(p.nodes, p.closed, 12).map((pt) => {
      const w = localToWorld(p, pt);
      return { x: round2(w.x), y: flipY(w.y) };
    });
    lines.push(...dxfLwPolyline(hasSeam ? 'COSTURA' : 'CORTE', basePoly, p.closed));

    for (const sz of gradingSizes) {
      if (sz === p.sizeLabel) continue;
      const gPoly = sampleNodesPolyline(getGradedNodes(p, sz), p.closed, 10).map((pt) => {
        const w = localToWorld(p, pt);
        return { x: round2(w.x), y: flipY(w.y) };
      });
      lines.push(...dxfLwPolyline('GRADACAO', gPoly, p.closed));
    }

    for (const nt of p.notches) {
      const geom = computeNotchGeometry(p.nodes, p.closed, nt);
      if (!geom) continue;
      const tip = localToWorld(p, geom.tip);
      if (nt.kind === 'v') {
        const l = localToWorld(p, geom.left);
        const r = localToWorld(p, geom.right);
        lines.push(...dxfLine('PIQUES', l.x, flipY(l.y), tip.x, flipY(tip.y)));
        lines.push(...dxfLine('PIQUES', r.x, flipY(r.y), tip.x, flipY(tip.y)));
      } else {
        const bs = localToWorld(p, geom.base);
        lines.push(...dxfLine('PIQUES', bs.x, flipY(bs.y), tip.x, flipY(tip.y)));
      }
    }

    for (const ln of p.internalLines) {
      const a = localToWorld(p, { x: ln.x1, y: ln.y1 });
      const z = localToWorld(p, { x: ln.x2, y: ln.y2 });
      lines.push(...dxfLine('FIO', a.x, flipY(a.y), z.x, flipY(z.y)));
    }

    const avg = basePoly.reduce((acc, pt) => ({ x: acc.x + pt.x, y: acc.y + pt.y }), { x: 0, y: 0 });
    if (basePoly.length > 0) {
      lines.push(
        '0', 'TEXT',
        '8', 'TEXTO',
        '10', String(round2(avg.x / basePoly.length)),
        '20', String(round2(avg.y / basePoly.length)),
        '30', '0',
        '40', '6',
        '1', `${p.name} - ${p.sizeLabel}`
      );
    }
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  downloadTextFile(lines.join('\n'), `${slugify(projectName)}.dxf`, 'application/dxf;charset=utf-8');
}

function dxfLayer(name: string, color: number): string[] {
  return ['0', 'LAYER', '2', name, '70', '0', '62', String(color), '6', 'CONTINUOUS'];
}

function dxfLwPolyline(layer: string, pts: { x: number; y: number }[], closed: boolean): string[] {
  const out = [
    '0', 'LWPOLYLINE',
    '8', layer,
    '90', String(pts.length),
    '70', closed ? '1' : '0',
  ];
  for (const pt of pts) {
    out.push('10', String(round2(pt.x)), '20', String(round2(pt.y)));
  }
  return out;
}

function dxfLine(layer: string, x1: number, y1: number, x2: number, y2: number): string[] {
  return [
    '0', 'LINE', '8', layer,
    '10', String(round2(x1)), '20', String(round2(y1)), '30', '0',
    '11', String(round2(x2)), '21', String(round2(y2)), '31', '0',
  ];
}

function escapeXml(str: string): string {
  return str.replace(/[<>&'"]/g, (ch) => {
    switch (ch) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case "'": return '&apos;';
      default: return '&quot;';
    }
  });
}

function slugify(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'molde';
}

function downloadTextFile(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
