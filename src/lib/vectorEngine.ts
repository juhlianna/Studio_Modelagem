import {
  ElasticityMode,
  PatternNotch,
  PatternPiece,
  Point2D,
  SizeCode,
  VectorNode,
} from '../types/pattern';

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function evalCubicBezier(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, t: number): Point2D {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
    y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
  };
}

export function evalCubicBezierTangent(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, t: number): Point2D {
  const mt = 1 - t;
  return {
    x: 3 * mt * mt * (p1.x - p0.x) + 6 * mt * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x),
    y: 3 * mt * mt * (p1.y - p0.y) + 6 * mt * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y),
  };
}

/**
 * Returns nodes transformed by grading deltas for a target size.
 * Falls back gracefully to base nodes when no delta exists for a node/size.
 */
export function getGradedNodes(piece: PatternPiece, size?: SizeCode): VectorNode[] {
  if (!size || size === piece.sizeLabel) return piece.nodes;
  return piece.nodes.map((node) => {
    const delta = node.gradeRules?.[size];
    if (!delta || (delta.x === 0 && delta.y === 0)) return node;
    return {
      ...node,
      x: round2(node.x + delta.x),
      y: round2(node.y + delta.y),
      handleIn: node.handleIn
        ? { x: round2(node.handleIn.x + delta.x), y: round2(node.handleIn.y + delta.y) }
        : undefined,
      handleOut: node.handleOut
        ? { x: round2(node.handleOut.x + delta.x), y: round2(node.handleOut.y + delta.y) }
        : undefined,
    };
  });
}

/**
 * Converts a node list into an SVG path `d` string in local piece mm coordinates.
 */
export function nodesToSvgPath(nodes: VectorNode[], closed: boolean): string {
  if (nodes.length === 0) return '';
  const parts: string[] = [`M ${round2(nodes[0].x)} ${round2(nodes[0].y)}`];
  const segCount = closed ? nodes.length : nodes.length - 1;

  for (let i = 0; i < segCount; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % nodes.length];
    if (a.handleOut || b.handleIn) {
      const c1 = a.handleOut ?? { x: a.x, y: a.y };
      const c2 = b.handleIn ?? { x: b.x, y: b.y };
      parts.push(
        `C ${round2(c1.x)} ${round2(c1.y)}, ${round2(c2.x)} ${round2(c2.y)}, ${round2(b.x)} ${round2(b.y)}`
      );
    } else {
      parts.push(`L ${round2(b.x)} ${round2(b.y)}`);
    }
  }
  if (closed) parts.push('Z');
  return parts.join(' ');
}

export interface SampledVertex {
  x: number;
  y: number;
  edgeIndex: number;
}

/**
 * Samples a piece contour into a dense polyline preserving edge indices for per-edge seam allowance.
 */
export function sampleNodesPolyline(
  nodes: VectorNode[],
  closed: boolean,
  stepsPerCurve = 12
): SampledVertex[] {
  if (nodes.length < 2) return nodes.map((n, i) => ({ x: n.x, y: n.y, edgeIndex: i }));
  const out: SampledVertex[] = [];
  const segCount = closed ? nodes.length : nodes.length - 1;

  for (let i = 0; i < segCount; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % nodes.length];
    const isCurve = Boolean(a.handleOut || b.handleIn);
    const steps = isCurve ? stepsPerCurve : 1;

    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      if (isCurve) {
        const pt = evalCubicBezier(a, a.handleOut ?? a, b.handleIn ?? b, b, t);
        out.push({ x: pt.x, y: pt.y, edgeIndex: i });
      } else {
        out.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          edgeIndex: i,
        });
      }
    }
  }
  if (!closed && nodes.length > 0) {
    const last = nodes[nodes.length - 1];
    out.push({ x: last.x, y: last.y, edgeIndex: Math.max(0, nodes.length - 2) });
  }
  return out;
}

/**
 * Signed area (> 0 means clockwise in SVG y-down space).
 */
export function computeSignedArea(pts: Point2D[]): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/**
 * Computes the true outward seam allowance polygon in mm supporting per-edge overrides.
 * Uses miter-clamped line-offset intersections to prevent sharp-angle spikes.
 */
export function computeSeamAllowancePolygon(
  nodes: VectorNode[],
  closed: boolean,
  defaultSeamMm: number,
  customEdgeSeams: Record<number, number> = {}
): Point2D[] {
  const hasAny =
    defaultSeamMm > 0 || Object.values(customEdgeSeams).some((v) => Number.isFinite(v) && v > 0);
  if (!hasAny || nodes.length < 3 || !closed) return [];

  const poly = sampleNodesPolyline(nodes, true, 10);
  if (poly.length < 3) return [];

  // Deduplicate ultra-short consecutive segments
  const clean: SampledVertex[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(cur.x - prev.x, cur.y - prev.y) > 0.15) {
      clean.push(cur);
    }
  }
  if (clean.length < 3) return [];

  const signedArea = computeSignedArea(clean);
  // In y-down screen coordinates:
  // Clockwise (signedArea > 0): outward normal of tangent (dx, dy) is (dy, -dx).
  // Counter-clockwise (signedArea < 0): outward normal is (-dy, dx).
  const sign = signedArea >= 0 ? 1 : -1;

  interface OffsetSeg {
    p1: Point2D;
    p2: Point2D;
    nx: number;
    ny: number;
    dist: number;
  }

  const segs: OffsetSeg[] = [];
  for (let i = 0; i < clean.length; i++) {
    const a = clean[i];
    const b = clean[(i + 1) % clean.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (sign * dy) / len;
    const ny = (sign * -dx) / len;
    const dist = Math.max(0, customEdgeSeams[a.edgeIndex] ?? defaultSeamMm);
    segs.push({
      p1: { x: a.x + nx * dist, y: a.y + ny * dist },
      p2: { x: b.x + nx * dist, y: b.y + ny * dist },
      nx,
      ny,
      dist,
    });
  }

  const result: Point2D[] = [];
  for (let i = 0; i < segs.length; i++) {
    const prev = segs[(i - 1 + segs.length) % segs.length];
    const curr = segs[i];
    const origin = clean[i];
    const maxMiter = Math.max(prev.dist, curr.dist) * 2.2 + 0.5;

    const rX = prev.p2.x - prev.p1.x;
    const rY = prev.p2.y - prev.p1.y;
    const sX = curr.p2.x - curr.p1.x;
    const sY = curr.p2.y - curr.p1.y;
    const denom = rX * sY - rY * sX;

    if (Math.abs(denom) > 1e-4) {
      const qpx = curr.p1.x - prev.p1.x;
      const qpy = curr.p1.y - prev.p1.y;
      const t = (qpx * sY - qpy * sX) / denom;
      const ix = prev.p1.x + t * rX;
      const iy = prev.p1.y + t * rY;
      const miterDist = Math.hypot(ix - origin.x, iy - origin.y);
      if (miterDist <= maxMiter) {
        result.push({ x: round2(ix), y: round2(iy) });
      } else {
        // Bevel clamp prevents sharp corner spikes
        result.push({ x: round2(prev.p2.x), y: round2(prev.p2.y) });
        result.push({ x: round2(curr.p1.x), y: round2(curr.p1.y) });
      }
    } else {
      result.push({ x: round2(curr.p1.x), y: round2(curr.p1.y) });
    }
  }

  return result;
}

export function polygonToSvgPath(pts: Point2D[], closed = true): string {
  if (pts.length === 0) return '';
  return (
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${round2(p.x)} ${round2(p.y)}`).join(' ') +
    (closed ? ' Z' : '')
  );
}

/**
 * Returns local axis-aligned bounding box in mm for a node list.
 */
export function getNodesBounds(nodes: VectorNode[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
} {
  if (nodes.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  const poly = sampleNodesPolyline(nodes, nodes.length > 2, 8);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX: round2(minX),
    minY: round2(minY),
    maxX: round2(maxX),
    maxY: round2(maxY),
    width: round2(maxX - minX),
    height: round2(maxY - minY),
  };
}

/**
 * Transforms a local mm point into workspace mm coordinates applying piece flip, rotation, and offset.
 */
export function localToWorld(piece: PatternPiece, pt: Point2D): Point2D {
  const b = getNodesBounds(piece.nodes);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;

  let dx = pt.x - cx;
  let dy = pt.y - cy;
  if (piece.flipX) dx = -dx;
  if (piece.flipY) dy = -dy;

  const rad = (piece.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;

  return {
    x: round2(piece.x + cx + rx),
    y: round2(piece.y + cy + ry),
  };
}

export function worldToLocal(piece: PatternPiece, worldPt: Point2D): Point2D {
  const b = getNodesBounds(piece.nodes);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;

  const dx = worldPt.x - piece.x - cx;
  const dy = worldPt.y - piece.y - cy;

  const rad = (-piece.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  let rx = dx * cos - dy * sin;
  let ry = dx * sin + dy * cos;

  if (piece.flipX) rx = -rx;
  if (piece.flipY) ry = -ry;

  return {
    x: round2(rx + cx),
    y: round2(ry + cy),
  };
}

export function getWorkspaceBounds(pieces: PatternPiece[], includeSeam = true): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
} {
  if (pieces.length === 0) {
    return { minX: 0, minY: 0, maxX: 200, maxY: 200, width: 200, height: 200 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const piece of pieces) {
    if (!piece.visible) continue;
    const poly = sampleNodesPolyline(piece.nodes, piece.closed, 8);
    const seamPoly = includeSeam
      ? computeSeamAllowancePolygon(piece.nodes, piece.closed, piece.defaultSeamMm, piece.customEdgeSeams)
      : [];
    for (const p of [...poly, ...seamPoly]) {
      const w = localToWorld(piece, p);
      if (w.x < minX) minX = w.x;
      if (w.y < minY) minY = w.y;
      if (w.x > maxX) maxX = w.x;
      if (w.y > maxY) maxY = w.y;
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 200, maxY: 200, width: 200, height: 200 };
  }

  return {
    minX: round2(minX),
    minY: round2(minY),
    maxX: round2(maxX),
    maxY: round2(maxY),
    width: round2(maxX - minX),
    height: round2(maxY - minY),
  };
}

export function computePiecePerimeterMm(piece: PatternPiece): number {
  const poly = sampleNodesPolyline(piece.nodes, piece.closed, 12);
  let total = 0;
  const count = piece.closed ? poly.length : poly.length - 1;
  for (let i = 0; i < count; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return round2(total);
}

export function computePieceAreaCm2(piece: PatternPiece): number {
  const poly = sampleNodesPolyline(piece.nodes, true, 12);
  return round2(Math.abs(computeSignedArea(poly)) / 100);
}

/**
 * Scales piece nodes to exact target width and/or height in mm around its top-left origin.
 */
export function scalePieceNodes(
  piece: PatternPiece,
  targetWidthMm?: number,
  targetHeightMm?: number,
  lockAspect = true
): PatternPiece {
  const b = getNodesBounds(piece.nodes);
  if (b.width <= 0.1 || b.height <= 0.1) return piece;

  let sx = targetWidthMm && targetWidthMm > 1 ? targetWidthMm / b.width : 1;
  let sy = targetHeightMm && targetHeightMm > 1 ? targetHeightMm / b.height : 1;

  if (lockAspect) {
    if (targetWidthMm && !targetHeightMm) sy = sx;
    if (targetHeightMm && !targetWidthMm) sx = sy;
  }

  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;

  const scalePt = (p: Point2D): Point2D => ({
    x: round2(cx + (p.x - cx) * sx),
    y: round2(cy + (p.y - cy) * sy),
  });

  return {
    ...piece,
    nodes: piece.nodes.map((n) => ({
      ...n,
      ...scalePt(n),
      handleIn: n.handleIn ? scalePt(n.handleIn) : undefined,
      handleOut: n.handleOut ? scalePt(n.handleOut) : undefined,
    })),
    internalLines: piece.internalLines.map((l) => {
      const a = scalePt({ x: l.x1, y: l.y1 });
      const c = scalePt({ x: l.x2, y: l.y2 });
      return { ...l, x1: a.x, y1: a.y, x2: c.x, y2: c.y };
    }),
  };
}

/**
 * Applies lingerie fabric negative-ease stretch reduction mathematically around piece centroid.
 */
export function applyElasticityReduction(
  piece: PatternPiece,
  elasticity: ElasticityMode,
  stretchPercent: number
): PatternPiece {
  if (elasticity === 'none' || stretchPercent <= 0) {
    return { ...piece, fabric: { ...piece.fabric, elasticity, stretchPercent } };
  }

  // Standard negative ease calculation: factor = 1 / (1 + stretch/100) clamped safely
  const safeStretch = clamp(stretchPercent, 0, 80);
  const factor = clamp(1 / (1 + safeStretch / 100), 0.55, 1);

  const sx = elasticity === 'horizontal' || elasticity === 'four_way' ? factor : 1;
  const sy = elasticity === 'vertical' || elasticity === 'four_way' ? factor : 1;

  const b = getNodesBounds(piece.nodes);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const mapPt = (p: Point2D): Point2D => ({
    x: round2(cx + (p.x - cx) * sx),
    y: round2(cy + (p.y - cy) * sy),
  });

  return {
    ...piece,
    fabric: { ...piece.fabric, elasticity, stretchPercent: safeStretch },
    nodes: piece.nodes.map((n) => ({
      ...n,
      ...mapPt(n),
      handleIn: n.handleIn ? mapPt(n.handleIn) : undefined,
      handleOut: n.handleOut ? mapPt(n.handleOut) : undefined,
    })),
    internalLines: piece.internalLines.map((l) => {
      const a = mapPt({ x: l.x1, y: l.y1 });
      const c = mapPt({ x: l.x2, y: l.y2 });
      return { ...l, x1: a.x, y1: a.y, x2: c.x, y2: c.y };
    }),
  };
}

/**
 * Returns world/local notch geometry points (base + tip) for rendering & export.
 */
export function computeNotchGeometry(
  nodes: VectorNode[],
  closed: boolean,
  notch: PatternNotch
): { base: Point2D; left: Point2D; right: Point2D; tip: Point2D } | null {
  if (nodes.length < 2) return null;
  const idx = ((notch.edgeIndex % nodes.length) + nodes.length) % nodes.length;
  const a = nodes[idx];
  const b = nodes[(idx + 1) % nodes.length];
  if (!closed && idx >= nodes.length - 1) return null;

  const t = clamp(notch.t, 0.02, 0.98);
  const base = evalCubicBezier(a, a.handleOut ?? a, b.handleIn ?? b, b, t);
  const tan = evalCubicBezierTangent(a, a.handleOut ?? a, b.handleIn ?? b, b, t);
  const len = Math.hypot(tan.x, tan.y) || 1;
  const tx = tan.x / len;
  const ty = tan.y / len;

  const poly = sampleNodesPolyline(nodes, closed, 8);
  const sign = computeSignedArea(poly) >= 0 ? 1 : -1;
  // Inward normal points toward the interior of the pattern piece
  const inNx = (-sign * ty);
  const inNy = (sign * tx);

  const d = notch.depthMm || 5;
  const halfW = notch.kind === 'v' ? d * 0.45 : 0;

  return {
    base: { x: round2(base.x), y: round2(base.y) },
    left: { x: round2(base.x - tx * halfW), y: round2(base.y - ty * halfW) },
    right: { x: round2(base.x + tx * halfW), y: round2(base.y + ty * halfW) },
    tip: { x: round2(base.x + inNx * d), y: round2(base.y + inNy * d) },
  };
}

/**
 * Generates a compact inline SVG thumbnail string for Firestore storage (<= 32KB).
 */
export function generateThumbnailSvg(pieces: PatternPiece[]): string {
  const b = getWorkspaceBounds(pieces, true);
  const pad = Math.max(b.width, b.height) * 0.12 || 15;
  const vx = round2(b.minX - pad);
  const vy = round2(b.minY - pad);
  const vw = round2(b.width + pad * 2);
  const vh = round2(b.height + pad * 2);
  const strokeW = round2(Math.max(vw, vh) * 0.012);

  const paths = pieces
    .filter((p) => p.visible && p.nodes.length >= 2)
    .slice(0, 12)
    .map((p) => {
      const worldPts = sampleNodesPolyline(p.nodes, p.closed, 5).map((pt) => localToWorld(p, pt));
      const d = polygonToSvgPath(worldPts, p.closed);
      return `<path d="${d}" fill="#EBF2EE" stroke="#143326" stroke-width="${strokeW}" stroke-linejoin="round"/>`;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}">${paths}</svg>`;
  return svg.length <= 31000 ? svg : '';
}

/**
 * Normalizes a pattern piece's local nodes so its top-left bounding corner sits at (0, 0)
 * while adjusting piece workspace offset accordingly.
 */
export function normalizePieceOrigin(piece: PatternPiece): PatternPiece {
  const b = getNodesBounds(piece.nodes);
  if (Math.abs(b.minX) < 0.01 && Math.abs(b.minY) < 0.01) return piece;
  const shift = (p: Point2D): Point2D => ({
    x: round2(p.x - b.minX),
    y: round2(p.y - b.minY),
  });
  return {
    ...piece,
    x: round2(piece.x + b.minX),
    y: round2(piece.y + b.minY),
    nodes: piece.nodes.map((n) => ({
      ...n,
      ...shift(n),
      handleIn: n.handleIn ? shift(n.handleIn) : undefined,
      handleOut: n.handleOut ? shift(n.handleOut) : undefined,
    })),
    internalLines: piece.internalLines.map((l) => ({
      ...l,
      x1: round2(l.x1 - b.minX),
      y1: round2(l.y1 - b.minY),
      x2: round2(l.x2 - b.minX),
      y2: round2(l.y2 - b.minY),
    })),
  };
}

/**
 * Duplicates a pattern piece shifted neatly to the right.
 */
export function duplicatePiece(piece: PatternPiece): PatternPiece {
  const b = getNodesBounds(piece.nodes);
  return {
    ...piece,
    id: uid('pc'),
    name: `${piece.name} (Cópia)`,
    x: round2(piece.x + b.width + 25),
    nodes: piece.nodes.map((n) => ({
      ...n,
      id: uid('nd'),
      handleIn: n.handleIn ? { ...n.handleIn } : undefined,
      handleOut: n.handleOut ? { ...n.handleOut } : undefined,
      gradeRules: n.gradeRules ? { ...n.gradeRules } : undefined,
    })),
    notches: piece.notches.map((nt) => ({ ...nt, id: uid('nt') })),
    internalLines: piece.internalLines.map((il) => ({ ...il, id: uid('ln') })),
    customEdgeSeams: { ...piece.customEdgeSeams },
  };
}
