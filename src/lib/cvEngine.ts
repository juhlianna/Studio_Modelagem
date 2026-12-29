import {
  ImageQualityReport,
  InternalLine,
  PatternNotch,
  PatternPiece,
  Point2D,
  VectorNode,
} from '../types/pattern';
import { clamp, round2, uid } from './vectorEngine';

export interface ProcessOptions {
  thresholdBias: number; // -40..+40
  contrastBoost: number; // 1.0..2.5
  invertForeground: boolean; // false = light paper on dark bg; true = dark outline/paper on white bg
  simplifyTolerancePx: number; // 1.5..8.0
  minAreaRatio: number; // 0.01..0.25
  detectNotches: boolean;
  fitBezierCurves: boolean;
  excludeReferenceSquare: boolean;
  pixelsPerMm: number; // calibrated scale
}

export interface DetectedReferenceSquare {
  corners: [Point2D, Point2D, Point2D, Point2D]; // TL, TR, BR, BL in image px
  avgSidePx: number;
  confidence: number;
}

export interface CVExtractionResult {
  pieces: PatternPiece[];
  maskDataUrl: string;
  edgesDataUrl: string;
  processedWidth: number;
  processedHeight: number;
  detectedNotchCount: number;
  backgroundIsLight: boolean;
  warning?: string;
}

/**
 * Loads a File (JPG, PNG, WebP) or data URL into an HTMLImageElement.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem selecionada.'));
    img.src = src;
  });
}

/**
 * Converts a PDF file's first page to a crisp PNG data URL using pdfjs-dist.
 */
export async function renderPdfFirstPageToDataUrl(file: File, scale = 2.0): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  // Use bundled module worker via Vite ?url fallback or standard unpkg CDN fallback ONLY if needed.
  // Better: disable worker or use fake worker cleanly in browsers that allow it.
  try {
    const workerUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  } catch {
    pdfjs.GlobalWorkerOptions.workerSrc = '';
  }
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto gráfico indisponível para renderizar o PDF.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas.toDataURL('image/png');
}

/**
 * Resizes an image to a practical working canvas (max dimension <= 1100px) preserving aspect ratio.
 */
export function drawImageToWorkingCanvas(
  img: HTMLImageElement,
  maxDim = 1000
): HTMLCanvasElement {
  const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const w = Math.max(1, Math.round((img.naturalWidth || img.width) * ratio));
  const h = Math.max(1, Math.round((img.naturalHeight || img.height) * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

/**
 * Computes real computer-vision image quality metrics:
 * Laplacian variance sharpness, luminance contrast dynamic range, glare & shadow clipping.
 */
export function analyzeImageQuality(canvas: HTMLCanvasElement): ImageQualityReport {
  const ctx = canvas.getContext('2d')!;
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  const gray = new Float32Array(width * height);

  let sum = 0;
  let minL = 255;
  let maxL = 0;
  let glareCount = 0;
  let shadowCount = 0;
  const total = width * height;

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    gray[i] = lum;
    sum += lum;
    if (lum < minL) minL = lum;
    if (lum > maxL) maxL = lum;
    if (lum > 248) glareCount++;
    if (lum < 14) shadowCount++;
  }

  const mean = sum / total;

  // Discrete Laplacian variance (sample step 1 for accuracy)
  let lapSum = 0;
  let lapSq = 0;
  let lapN = 0;
  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const idx = y * width + x;
      const lap =
        gray[idx - width] +
        gray[idx + width] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      lapSum += lap;
      lapSq += lap * lap;
      lapN++;
    }
  }
  const lapMean = lapSum / Math.max(1, lapN);
  const sharpnessScore = round2(Math.max(0, lapSq / Math.max(1, lapN) - lapMean * lapMean));
  const contrastRange = round2(maxL - minL);
  const glareRatio = round2(glareCount / total);
  const shadowRatio = round2(shadowCount / total);

  const warnings: string[] = [];
  if (width < 400 || height < 400) {
    warnings.push('Resolução baixa: fotografe mais de perto para maior precisão nos contornos.');
  }
  if (sharpnessScore < 45) {
    warnings.push('Imagem possivelmente desfocada. Apoie o celular e garanta foco nítido nas bordas do molde.');
  }
  if (contrastRange < 85) {
    warnings.push('Baixo contraste entre o molde e o fundo. Use um fundo de cor contrastante (ex.: tecido escuro sob molde claro).');
  }
  if (glareRatio > 0.25) {
    warnings.push('Excesso de reflexo/luz estourada detectado. Prefira iluminação difusa sem flash.');
  }
  if (shadowRatio > 0.45) {
    warnings.push('Área muito escura detectada. Aumente a iluminação uniforme sobre o molde.');
  }

  return {
    width,
    height,
    sharpnessScore,
    contrastRange,
    brightnessMean: round2(mean),
    glareRatio,
    shadowRatio,
    isReliable: warnings.length === 0,
    warnings,
  };
}

/**
 * Solves an 8x8 linear system (Gaussian elimination with partial pivoting)
 * for computing the 3x3 planar perspective homography matrix.
 */
function solveLinear8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) pivotRow = r;
    }
    if (Math.abs(M[pivotRow][col]) < 1e-10) return null;
    [M[col], M[pivotRow]] = [M[pivotRow], M[col]];

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

function computeHomography(src: Point2D[], dst: Point2D[]): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear8(A, b);
  if (!h) return null;
  return [...h, 1];
}

/**
 * Performs real bilinear perspective rectification warping a 4-corner quad into a flat orthogonal image.
 */
export function warpPerspectiveCanvas(
  srcCanvas: HTMLCanvasElement,
  quadCorners: [Point2D, Point2D, Point2D, Point2D] // TL, TR, BR, BL in src px
): HTMLCanvasElement {
  const [tl, tr, br, bl] = quadCorners;
  const topW = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const botW = Math.hypot(br.x - bl.x, br.y - bl.y);
  const leftH = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const rightH = Math.hypot(br.x - tr.x, br.y - tr.y);

  const outW = Math.max(120, Math.min(1200, Math.round((topW + botW) / 2)));
  const outH = Math.max(120, Math.min(1200, Math.round((leftH + rightH) / 2)));

  const dstCorners: Point2D[] = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];

  // Inverse homography maps destination -> source pixels
  const Hinv = computeHomography(dstCorners, quadCorners);
  if (!Hinv) return srcCanvas;

  const srcCtx = srcCanvas.getContext('2d')!;
  const srcImg = srcCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
  const srcD = srcImg.data;
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(outW, outH);
  const outD = outImg.data;

  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = Hinv;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = h6 * x + h7 * y + h8;
      if (Math.abs(denom) < 1e-6) continue;
      const sx = (h0 * x + h1 * y + h2) / denom;
      const sy = (h3 * x + h4 * y + h5) / denom;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) continue;

      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;
      const oi = (y * outW + x) * 4;

      for (let c = 0; c < 3; c++) {
        const v0 = srcD[i00 + c] * (1 - fx) + srcD[i10 + c] * fx;
        const v1 = srcD[i01 + c] * (1 - fx) + srcD[i11 + c] * fx;
        outD[oi + c] = Math.round(v0 * (1 - fy) + v1 * fy);
      }
      outD[oi + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Attempts to automatically detect a dark solid 10x10cm calibration square in the image.
 */
export function detectReferenceSquare(canvas: HTMLCanvasElement): DetectedReferenceSquare | null {
  const ctx = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  const data = ctx.getImageData(0, 0, w, h).data;

  // Build dark-pixel binary mask (luminance < 48)
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    if (lum < 42) mask[i] = 1;
  }

  // Connected components BFS to find solid near-square dark region
  const visited = new Uint8Array(w * h);
  const totalArea = w * h;
  let best: DetectedReferenceSquare | null = null;
  let bestScore = 0;

  const queue = new Int32Array(totalArea);

  for (let y = 2; y < h - 2; y += 2) {
    for (let x = 2; x < w - 2; x += 2) {
      const start = y * w + x;
      if (!mask[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let count = 0;
      const borderPts: Point2D[] = [];

      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % w;
        const cy = (idx - cx) / w;
        count++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        let isEdge = false;
        const nbs = [idx - 1, idx + 1, idx - w, idx + w];
        for (const ni of nbs) {
          if (ni < 0 || ni >= totalArea || !mask[ni]) {
            isEdge = true;
            continue;
          }
          if (!visited[ni]) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
        if (isEdge) borderPts.push({ x: cx, y: cy });
      }

      const areaRatio = count / totalArea;
      if (areaRatio < 0.004 || areaRatio > 0.25) continue;

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const aspect = Math.min(bw, bh) / Math.max(bw, bh);
      const rectangularity = count / (bw * bh);

      if (aspect > 0.78 && rectangularity > 0.78 && borderPts.length >= 20) {
        const score = rectangularity * aspect * Math.min(1, areaRatio * 20);
        if (score > bestScore) {
          bestScore = score;
          // Extreme-sum corners (TL, TR, BR, BL) handle slight rotation
          let tl = borderPts[0];
          let tr = borderPts[0];
          let br = borderPts[0];
          let bl = borderPts[0];
          for (const p of borderPts) {
            if (p.x + p.y < tl.x + tl.y) tl = p;
            if (p.x - p.y > tr.x - tr.y) tr = p;
            if (p.x + p.y > br.x + br.y) br = p;
            if (p.x - p.y < bl.x - bl.y) bl = p;
          }
          const avgSide =
            (Math.hypot(tr.x - tl.x, tr.y - tl.y) +
              Math.hypot(br.x - tr.x, br.y - tr.y) +
              Math.hypot(bl.x - br.x, bl.y - br.y) +
              Math.hypot(tl.x - bl.x, tl.y - bl.y)) /
            4;

          best = {
            corners: [tl, tr, br, bl],
            avgSidePx: round2(avgSide),
            confidence: round2(clamp(score, 0, 1)),
          };
        }
      }
    }
  }

  return best;
}

/**
 * Otsu automatic threshold computation for bimodal foreground/background separation.
 */
function computeOtsuThreshold(gray: Uint8Array): number {
  const hist = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let varMax = 0;
  let threshold = 128;
  const total = gray.length;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) * (mB - mF);
    if (varBetween > varMax) {
      varMax = varBetween;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Simple 3x3 morphological closing/opening pass to remove salt-and-pepper noise.
 */
function morphPass(src: Uint8Array, w: number, h: number, dilate: boolean): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (dilate) {
        out[idx] =
          src[idx] ||
          src[idx - 1] ||
          src[idx + 1] ||
          src[idx - w] ||
          src[idx + w]
            ? 1
            : 0;
      } else {
        out[idx] =
          src[idx] &&
          src[idx - 1] &&
          src[idx + 1] &&
          src[idx - w] &&
          src[idx + w]
            ? 1
            : 0;
      }
    }
  }
  return out;
}

/**
 * Ramer-Douglas-Peucker polyline simplification.
 */
function rdpSimplify(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 3) return pts;
  let maxDist = 0;
  let index = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const mag = Math.hypot(dx, dy) || 1;

  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const dist = Math.abs(dy * p.x - dx * p.y + last.x * first.y - last.y * first.x) / mag;
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdpSimplify(pts.slice(0, index + 1), epsilon);
    const right = rdpSimplify(pts.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function simplifyClosedPolygon(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length < 6) return pts;
  // Split at farthest pair so RDP doesn't collapse closed loops
  let maxD = -1;
  let farIdx = Math.floor(pts.length / 2);
  const p0 = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - p0.x, pts[i].y - p0.y);
    if (d > maxD) {
      maxD = d;
      farIdx = i;
    }
  }
  const partA = rdpSimplify(pts.slice(0, farIdx + 1), epsilon);
  const partB = rdpSimplify([...pts.slice(farIdx), pts[0]], epsilon);
  return [...partA.slice(0, -1), ...partB.slice(0, -1)];
}

/**
 * Moore-Neighbor contour tracing around a connected binary mask component.
 */
function traceContour(mask: Uint8Array, w: number, h: number, startX: number, startY: number): Point2D[] {
  const dirs = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];
  const contour: Point2D[] = [];
  let cx = startX;
  let cy = startY;
  let backDir = 4; // came from west
  const maxSteps = w * h * 2;

  for (let step = 0; step < maxSteps; step++) {
    contour.push({ x: cx, y: cy });
    let found = false;
    const startSearch = (backDir + 1) % 8;
    for (let k = 0; k < 8; k++) {
      const d = (startSearch + k) % 8;
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (nx >= 0 && nx < w && ny >= 0 && ny < h && mask[ny * w + nx]) {
        backDir = (d + 4) % 8;
        cx = nx;
        cy = ny;
        found = true;
        break;
      }
    }
    if (!found) break;
    if (cx === startX && cy === startY && step > 3) break;
  }
  return contour;
}

/**
 * Detects corner vertices via turning angle, then generates smooth Catmull-Rom Cubic Bézier
 * handles strictly along curved segments while keeping crisp corners sharp.
 */
function polygonToBezierNodes(pts: Point2D[], fitCurves: boolean): VectorNode[] {
  const n = pts.length;
  if (n < 3) {
    return pts.map((p) => ({ id: uid('nd'), x: p.x, y: p.y, type: 'corner' as const }));
  }

  const isCorner = pts.map((curr, i) => {
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const l1 = Math.hypot(v1x, v1y) || 1;
    const l2 = Math.hypot(v2x, v2y) || 1;
    const cos = clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1);
    const angleDeg = (Math.acos(cos) * 180) / Math.PI;
    return angleDeg > 38; // sharp corner threshold
  });

  return pts.map((curr, i) => {
    const node: VectorNode = {
      id: uid('nd'),
      x: round2(curr.x),
      y: round2(curr.y),
      type: isCorner[i] ? 'corner' : 'smooth',
    };

    if (fitCurves && !isCorner[i]) {
      const prev = pts[(i - 1 + n) % n];
      const next = pts[(i + 1) % n];
      const tx = (next.x - prev.x) * 0.18;
      const ty = (next.y - prev.y) * 0.18;
      node.handleIn = { x: round2(curr.x - tx), y: round2(curr.y - ty) };
      node.handleOut = { x: round2(curr.x + tx), y: round2(curr.y + ty) };
    }
    return node;
  });
}

/**
 * Full real-time CV pipeline:
 * 1. Contrast enhance & grayscale
 * 2. Corner-sampled background detection + Otsu thresholding
 * 3. Morphological noise removal
 * 4. Sobel edge magnitude visualization
 * 5. Multi-component contour extraction (separating pattern pieces)
 * 6. RDP simplification + corner-aware Cubic Bézier curve fitting
 * 7. Curvature V-notch candidate detection
 * 8. Conversion into calibrated real millimeter `PatternPiece[]`
 */
export function extractPatternVectors(
  canvas: HTMLCanvasElement,
  options: ProcessOptions
): CVExtractionResult {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const total = w * h;

  // Step 1: Luminance + contrast boost
  const gray = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const rawLum = 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2];
    const boosted = clamp((rawLum - 128) * options.contrastBoost + 128, 0, 255);
    gray[i] = Math.round(boosted);
  }

  // Estimate background luminance from outer border strip
  let borderSum = 0;
  let borderN = 0;
  for (let x = 0; x < w; x += 2) {
    borderSum += gray[x] + gray[(h - 1) * w + x];
    borderN += 2;
  }
  for (let y = 0; y < h; y += 2) {
    borderSum += gray[y * w] + gray[y * w + (w - 1)];
    borderN += 2;
  }
  const bgLum = borderSum / Math.max(1, borderN);
  const backgroundIsLight = bgLum > 140;

  // Step 2: Otsu thresholding + user bias
  const otsu = computeOtsuThreshold(gray);
  const threshold = clamp(otsu + options.thresholdBias, 20, 235);
  const shouldInvert = options.invertForeground ? !backgroundIsLight : backgroundIsLight;

  let binary: Uint8Array = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    binary[i] = shouldInvert ? (gray[i] < threshold ? 1 : 0) : gray[i] >= threshold ? 1 : 0;
  }

  // Step 3: Morphological open/close cleanup
  binary = morphPass(binary, w, h, false);
  binary = morphPass(binary, w, h, true);
  binary = morphPass(binary, w, h, true);
  binary = morphPass(binary, w, h, false);

  // Build mask preview
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const maskCtx = maskCanvas.getContext('2d')!;
  const maskImg = maskCtx.createImageData(w, h);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (binary[i]) {
      maskImg.data[o] = 235;
      maskImg.data[o + 1] = 242;
      maskImg.data[o + 2] = 238;
    } else {
      maskImg.data[o] = 20;
      maskImg.data[o + 1] = 51;
      maskImg.data[o + 2] = 38;
    }
    maskImg.data[o + 3] = 255;
  }
  maskCtx.putImageData(maskImg, 0, 0);

  // Step 4: Sobel edge detection preview
  const edgesCanvas = document.createElement('canvas');
  edgesCanvas.width = w;
  edgesCanvas.height = h;
  const edgesCtx = edgesCanvas.getContext('2d')!;
  const edgesImg = edgesCtx.createImageData(w, h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const gx =
        -gray[idx - w - 1] +
        gray[idx - w + 1] -
        2 * gray[idx - 1] +
        2 * gray[idx + 1] -
        gray[idx + w - 1] +
        gray[idx + w + 1];
      const gy =
        -gray[idx - w - 1] -
        2 * gray[idx - w] -
        gray[idx - w + 1] +
        gray[idx + w - 1] +
        2 * gray[idx + w] +
        gray[idx + w + 1];
      const mag = Math.min(255, Math.hypot(gx, gy) * 0.45);
      const o = idx * 4;
      edgesImg.data[o] = mag > 55 ? 201 : 20;
      edgesImg.data[o + 1] = mag > 55 ? 164 : 40;
      edgesImg.data[o + 2] = mag > 55 ? 92 : 30;
      edgesImg.data[o + 3] = 255;
    }
  }
  edgesCtx.putImageData(edgesImg, 0, 0);

  // Step 5: Connected components + contour tracing
  const labels = new Int32Array(total);
  const queue = new Int32Array(total);
  let nextLabel = 1;

  interface ComponentInfo {
    label: number;
    area: number;
    startX: number;
    startY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }

  const comps: ComponentInfo[] = [];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const start = y * w + x;
      if (!binary[start] || labels[start] !== 0) continue;

      const label = nextLabel++;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      labels[start] = label;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;

      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % w;
        const cy = (idx - cx) / w;
        area++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const nbs = [idx - 1, idx + 1, idx - w, idx + w];
        for (const ni of nbs) {
          if (ni >= 0 && ni < total && binary[ni] && labels[ni] === 0) {
            labels[ni] = label;
            queue[tail++] = ni;
          }
        }
      }

      if (area / total >= options.minAreaRatio) {
        comps.push({ label, area, startX: x, startY: y, minX, maxX, minY, maxY });
      }
    }
  }

  // Sort biggest components first, cap to 10 pieces
  comps.sort((a, b) => b.area - a.area);
  const scale = options.pixelsPerMm > 0 ? 1 / options.pixelsPerMm : 0.4; // fallback mm/px

  const extractedPieces: PatternPiece[] = [];
  let totalNotches = 0;

  for (let ci = 0; ci < Math.min(10, comps.length); ci++) {
    const comp = comps[ci];
    const bw = comp.maxX - comp.minX + 1;
    const bh = comp.maxY - comp.minY + 1;

    // Exclude solid dark reference square if requested and nearly square
    if (options.excludeReferenceSquare) {
      const aspect = Math.min(bw, bh) / Math.max(bw, bh);
      const fill = comp.area / (bw * bh);
      if (aspect > 0.88 && fill > 0.92 && comp.area / total < 0.08 && comps.length > 1) {
        continue;
      }
    }

    // Build isolated mask for this component
    const compMask = new Uint8Array(total);
    for (let y = comp.minY; y <= comp.maxY; y++) {
      for (let x = comp.minX; x <= comp.maxX; x++) {
        const idx = y * w + x;
        if (labels[idx] === comp.label) compMask[idx] = 1;
      }
    }

    const rawContour = traceContour(compMask, w, h, comp.startX, comp.startY);
    if (rawContour.length < 15) continue;

    // Simplify & convert to mm relative to component top-left
    const simplifiedPx = simplifyClosedPolygon(rawContour, options.simplifyTolerancePx);
    if (simplifiedPx.length < 3) continue;

    const simplifiedMm: Point2D[] = simplifiedPx.map((p) => ({
      x: round2((p.x - comp.minX) * scale),
      y: round2((p.y - comp.minY) * scale),
    }));

    const nodes = polygonToBezierNodes(simplifiedMm, options.fitBezierCurves);

    // Detect sharp concave V-notch candidates along simplified contour
    const notches: PatternNotch[] = [];
    if (options.detectNotches && simplifiedPx.length >= 6) {
      for (let i = 0; i < simplifiedPx.length; i++) {
        const prev = simplifiedPx[(i - 1 + simplifiedPx.length) % simplifiedPx.length];
        const curr = simplifiedPx[i];
        const next = simplifiedPx[(i + 1) % simplifiedPx.length];
        const d1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
        const d2 = Math.hypot(next.x - curr.x, next.y - curr.y);
        if (d1 < 4 || d2 < 4 || d1 > 28 || d2 > 28) continue;

        const ux = (prev.x - curr.x) / d1;
        const uy = (prev.y - curr.y) / d1;
        const vx = (next.x - curr.x) / d2;
        const vy = (next.y - curr.y) / d2;
        const dot = clamp(ux * vx + uy * vy, -1, 1);
        const interiorDeg = (Math.acos(dot) * 180) / Math.PI;
        if (interiorDeg > 35 && interiorDeg < 110) {
          // Verify midpoint between prev and next falls outside component mask (concavity = inward notch)
          const mx = Math.round((prev.x + next.x) / 2);
          const my = Math.round((prev.y + next.y) / 2);
          if (mx >= 0 && mx < w && my >= 0 && my < h && !compMask[my * w + mx]) {
            notches.push({
              id: uid('nt'),
              edgeIndex: i,
              t: 0.5,
              kind: 'v',
              depthMm: 5,
              label: `P${notches.length + 1}`,
            });
          }
        }
      }
      totalNotches += notches.length;
    }

    const pieceW = bw * scale;
    const pieceH = bh * scale;
    const internalLines: InternalLine[] = [
      {
        id: uid('ln'),
        x1: round2(pieceW * 0.5),
        y1: round2(pieceH * 0.25),
        x2: round2(pieceW * 0.5),
        y2: round2(pieceH * 0.72),
        kind: 'grainline',
        label: 'Fio do tecido',
      },
    ];

    extractedPieces.push({
      id: uid('pc'),
      name: `Peça Digitalizada ${extractedPieces.length + 1}`,
      category: 'base_geral',
      sizeLabel: 'M',
      cutQuantity: 1,
      onFold: false,
      grainAngleDeg: 0,
      fabric: {
        type: 'Malha / Microfibra',
        elasticity: 'none',
        stretchPercent: 0,
        notes: 'Extraída automaticamente por visão computacional. Revise medidas e curvas.',
      },
      nodes,
      closed: true,
      x: round2(comp.minX * scale),
      y: round2(comp.minY * scale),
      rotationDeg: 0,
      flipX: false,
      flipY: false,
      defaultSeamMm: 0,
      customEdgeSeams: {},
      notches,
      internalLines,
      color: '#143326',
      visible: true,
      locked: false,
    });
  }

  return {
    pieces: extractedPieces,
    maskDataUrl: maskCanvas.toDataURL('image/png'),
    edgesDataUrl: edgesCanvas.toDataURL('image/png'),
    processedWidth: w,
    processedHeight: h,
    detectedNotchCount: totalNotches,
    backgroundIsLight,
    warning:
      extractedPieces.length === 0
        ? 'Nenhum contorno de molde foi isolado. Ajuste o limiar de contraste ou inverta a detecção de fundo.'
        : undefined,
  };
}
