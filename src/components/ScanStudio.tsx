import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ImageUp,
  Check,
  X,
  AlertTriangle,
  ScanLine,
  Maximize2,
  Ruler,
  Wand2,
  ArrowRight,
  RotateCcw,
  RefreshCw,
  Square,
  Crosshair,
  Loader2,
} from 'lucide-react';
import {
  AIAnalysisResult,
  CATEGORY_LABELS,
  ImageQualityReport,
  PatternPiece,
  Point2D,
} from '../types/pattern';
import {
  analyzeImageQuality,
  CVExtractionResult,
  DetectedReferenceSquare,
  detectReferenceSquare,
  drawImageToWorkingCanvas,
  extractPatternVectors,
  loadImageElement,
  renderPdfFirstPageToDataUrl,
  warpPerspectiveCanvas,
} from '../lib/cvEngine';
import { round2 } from '../lib/vectorEngine';

interface ScanStudioProps {
  initialMode?: 'upload' | 'camera';
  onSendToEditor: (pieces: PatternPiece[], refImageDataUrl?: string, projectName?: string) => void;
}

type PreviewLayer = 'original' | 'mask' | 'edges' | 'vector';
type CalibMode = 'none' | 'two-points' | 'quad';

export function ScanStudio({ initialMode = 'upload', onSendToEditor }: ScanStudioProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);

  const [sourceDataUrl, setSourceDataUrl] = useState<string | null>(null);
  const [workingDataUrl, setWorkingDataUrl] = useState<string | null>(null);
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 800, h: 600 });

  const [quality, setQuality] = useState<ImageQualityReport | null>(null);
  const [detectedSquare, setDetectedSquare] = useState<DetectedReferenceSquare | null>(null);
  const [previewLayer, setPreviewLayer] = useState<PreviewLayer>('vector');

  // Calibration state
  const [calibMode, setCalibMode] = useState<CalibMode>('none');
  const [twoPts, setTwoPts] = useState<Point2D[]>([]);
  const [refDistanceCm, setRefDistanceCm] = useState<string>('10');
  const [pixelsPerMm, setPixelsPerMm] = useState<number>(0); // 0 = not yet calibrated
  const [calibLabel, setCalibLabel] = useState<string>('Não calibrado');

  // 4-corner perspective quad (TL, TR, BR, BL in working canvas px)
  const [quadPts, setQuadPts] = useState<Point2D[]>([]);
  const [draggingQuadIdx, setDraggingQuadIdx] = useState<number | null>(null);
  const [perspectiveApplied, setPerspectiveApplied] = useState(false);

  // CV parameters
  const [thresholdBias, setThresholdBias] = useState(0);
  const [contrastBoost, setContrastBoost] = useState(1.25);
  const [invertForeground, setInvertForeground] = useState(false);
  const [simplifyTolerancePx, setSimplifyTolerancePx] = useState(3.2);
  const [minAreaRatio, setMinAreaRatio] = useState(0.015);
  const [detectNotches, setDetectNotches] = useState(true);
  const [fitBezierCurves, setFitBezierCurves] = useState(true);
  const [excludeReferenceSquare, setExcludeReferenceSquare] = useState(true);

  const [cvResult, setCvResult] = useState<CVExtractionResult | null>(null);

  // AI Vision review state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AIAnalysisResult | null>(null);
  const [approvedSuggestions, setApprovedSuggestions] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (initialMode === 'camera') {
      startCamera();
    }
    return () => {
      stopCamera();
    };
  }, [initialMode]);

  // Re-run real CV extraction whenever working image or parameters change
  useEffect(() => {
    if (!workingCanvasRef.current || !workingDataUrl) return;
    const result = extractPatternVectors(workingCanvasRef.current, {
      thresholdBias,
      contrastBoost,
      invertForeground,
      simplifyTolerancePx,
      minAreaRatio,
      detectNotches,
      fitBezierCurves,
      excludeReferenceSquare,
      pixelsPerMm: pixelsPerMm > 0 ? pixelsPerMm : 2.5,
    });
    setCvResult(result);
  }, [
    workingDataUrl,
    thresholdBias,
    contrastBoost,
    invertForeground,
    simplifyTolerancePx,
    minAreaRatio,
    detectNotches,
    fitBezierCurves,
    excludeReferenceSquare,
    pixelsPerMm,
  ]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Câmera não disponível neste navegador. Use a importação de imagem.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError('Permissão de câmera negada ou dispositivo sem câmera. Você pode importar JPG, PNG ou PDF.');
    }
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video) return;
    const c = document.createElement('canvas');
    c.width = video.videoWidth || 1024;
    c.height = video.videoHeight || 768;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(video, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', 0.92);
    stopCamera();
    ingestDataUrl(dataUrl);
  };

  const ingestDataUrl = async (dataUrl: string) => {
    setLoadingMsg('Analisando qualidade e contornos...');
    setAiResult(null);
    setAiError(null);
    setApprovedSuggestions({});
    setTwoPts([]);
    setCalibMode('none');
    setPerspectiveApplied(false);
    setPixelsPerMm(0);
    setCalibLabel('Não calibrado');

    try {
      const img = await loadImageElement(dataUrl);
      const wc = drawImageToWorkingCanvas(img, 960);
      workingCanvasRef.current = wc;
      setSourceDataUrl(dataUrl);
      setWorkingDataUrl(wc.toDataURL('image/jpeg', 0.92));
      setImgDims({ w: wc.width, h: wc.height });

      const qReport = analyzeImageQuality(wc);
      setQuality(qReport);

      const sq = detectReferenceSquare(wc);
      setDetectedSquare(sq);

      // Default perspective quad slightly inset
      const padX = Math.round(wc.width * 0.08);
      const padY = Math.round(wc.height * 0.08);
      setQuadPts([
        { x: padX, y: padY },
        { x: wc.width - padX, y: padY },
        { x: wc.width - padX, y: wc.height - padY },
        { x: padX, y: wc.height - padY },
      ]);

      setPreviewLayer('vector');
    } catch (err: unknown) {
      setCameraError(err instanceof Error ? err.message : 'Erro ao processar imagem.');
    } finally {
      setLoadingMsg(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    setLoadingMsg(file.type === 'application/pdf' ? 'Convertendo página do PDF...' : 'Carregando fotografia...');

    try {
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const dataUrl = await renderPdfFirstPageToDataUrl(file, 2.0);
        await ingestDataUrl(dataUrl);
      } else {
        const reader = new FileReader();
        reader.onload = async () => {
          if (typeof reader.result === 'string') {
            await ingestDataUrl(reader.result);
          }
        };
        reader.readAsDataURL(file);
      }
    } catch (err: unknown) {
      setCameraError(err instanceof Error ? err.message : 'Falha ao ler arquivo.');
      setLoadingMsg(null);
    }
    e.target.value = '';
  };

  const loadSamplePhoto = async () => {
    await ingestDataUrl('/src/assets/images/calibration_sample_pattern_1798544093045.jpg');
  };

  const applyDetectedSquareCalibration = () => {
    if (!detectedSquare) return;
    const pxPerMm = detectedSquare.avgSidePx / 100; // 10x10 cm = 100x100 mm
    setPixelsPerMm(round2(pxPerMm * 100) / 100);
    setCalibLabel(`Quadrado 10 × 10 cm (${round2(pxPerMm)} px/mm)`);
    setCalibMode('none');
  };

  const applyTwoPointCalibration = () => {
    if (twoPts.length < 2) return;
    const distCm = parseFloat(refDistanceCm.replace(',', '.'));
    if (!Number.isFinite(distCm) || distCm <= 0) return;
    const pxDist = Math.hypot(twoPts[1].x - twoPts[0].x, twoPts[1].y - twoPts[0].y);
    if (pxDist < 8) return;
    const distMm = distCm * 10;
    const pxPerMm = pxDist / distMm;
    setPixelsPerMm(pxPerMm);
    setCalibLabel(`2 pontos = ${distCm} cm (${round2(pxPerMm)} px/mm)`);
    setCalibMode('none');
  };

  const applyPerspectiveWarp = () => {
    if (!workingCanvasRef.current || quadPts.length !== 4) return;
    const warped = warpPerspectiveCanvas(
      workingCanvasRef.current,
      quadPts as [Point2D, Point2D, Point2D, Point2D]
    );
    workingCanvasRef.current = warped;
    setWorkingDataUrl(warped.toDataURL('image/jpeg', 0.92));
    setImgDims({ w: warped.width, h: warped.height });
    setPerspectiveApplied(true);
    setCalibMode('none');

    const sq = detectReferenceSquare(warped);
    setDetectedSquare(sq);
    setQuality(analyzeImageQuality(warped));
  };

  const resetOriginalImage = () => {
    if (sourceDataUrl) {
      ingestDataUrl(sourceDataUrl);
    }
  };

  const getRelativeImagePoint = (e: React.PointerEvent<SVGSVGElement>): Point2D => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * imgDims.w;
    const y = ((e.clientY - rect.top) / rect.height) * imgDims.h;
    return { x: Math.max(0, Math.min(imgDims.w, x)), y: Math.max(0, Math.min(imgDims.h, y)) };
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (calibMode === 'two-points') {
      const pt = getRelativeImagePoint(e);
      setTwoPts((prev) => (prev.length >= 2 ? [pt] : [...prev, pt]));
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (calibMode === 'quad' && draggingQuadIdx !== null) {
      const pt = getRelativeImagePoint(e);
      setQuadPts((prev) => prev.map((p, i) => (i === draggingQuadIdx ? pt : p)));
    }
  };

  const handleSvgPointerUp = () => {
    setDraggingQuadIdx(null);
  };

  const runAiVisionAnalysis = async () => {
    if (!workingDataUrl) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/analyze-pattern', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: workingDataUrl,
          mimeType: 'image/jpeg',
          userContext:
            pixelsPerMm > 0
              ? `Escala já calibrada manualmente: ${calibLabel}. Foram detectadas ${cvResult?.pieces.length ?? 0} peças por visão computacional.`
              : `Escala ainda não calibrada pelo usuário. Foram detectadas ${cvResult?.pieces.length ?? 0} peças.`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao analisar com Gemini API.');
      }
      setAiResult(data.analysis as AIAnalysisResult);
      setApprovedSuggestions({});
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Falha ao conectar com serviço de IA.');
    } finally {
      setAiLoading(false);
    }
  };

  const buildFinalPieces = (): PatternPiece[] => {
    if (!cvResult) return [];
    return cvResult.pieces.map((piece, idx) => {
      const aiPiece = aiResult?.detectedPieces[idx];
      const key = `piece_${idx}`;
      if (aiPiece && approvedSuggestions[key]) {
        return {
          ...piece,
          name: aiPiece.suggestedName,
          category: aiPiece.suggestedCategory,
        };
      }
      return piece;
    });
  };

  const handleSendToEditor = () => {
    const finalPieces = buildFinalPieces();
    if (finalPieces.length === 0) return;
    onSendToEditor(
      finalPieces,
      workingDataUrl ?? undefined,
      finalPieces[0]?.name || 'Molde Digitalizado'
    );
  };

  return (
    <div className="max-w-[1440px] mx-auto px-5 md:px-6 py-6 space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DCE7E0] pb-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#143326]">
            Digitalização de moldes
          </h1>
          <p className="text-sm text-[#3F5A4C]">
            Capture ou importe JPG, PNG ou PDF · Calibre em centímetros reais · Revise com IA
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#DCE7E0] text-sm font-medium text-[#143326] hover:border-[#143326] cursor-pointer whitespace-nowrap"
          >
            <ImageUp className="w-4 h-4" />
            Importar arquivo
          </button>
          <button
            onClick={cameraActive ? stopCamera : startCamera}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#DCE7E0] text-sm font-medium text-[#143326] hover:border-[#143326] cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-4 h-4" />
            {cameraActive ? 'Fechar câmera' : 'Usar câmera'}
          </button>
          {cvResult && cvResult.pieces.length > 0 && (
            <button
              onClick={handleSendToEditor}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#143326] text-white text-sm font-semibold hover:bg-[#1B4332] cursor-pointer whitespace-nowrap"
            >
              Abrir no editor
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {cameraError && (
        <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{cameraError}</span>
          </div>
          <button onClick={() => setCameraError(null)} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Empty upload / camera state */}
      {!workingDataUrl && !cameraActive && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border-2 border-dashed border-[#C3D5CA] rounded-2xl p-10 md:p-14 text-center flex flex-col items-center justify-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#EBF2EE] text-[#143326] flex items-center justify-center">
              <ScanLine className="w-7 h-7" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#143326] mb-1">
                Envie a foto do seu molde de papel
              </h2>
              <p className="text-sm text-[#668374] max-w-md mx-auto">
                Formatos aceitos: JPG, PNG e PDF. Para maior precisão, coloque o molde reto sobre um fundo
                de cor contrastante ao lado de uma régua ou quadrado preto de 10 × 10 cm.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#143326] text-white text-sm font-semibold hover:bg-[#1B4332] cursor-pointer"
              >
                <ImageUp className="w-4 h-4" />
                Selecionar JPG, PNG ou PDF
              </button>
              <button
                onClick={startCamera}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#DCE7E0] bg-white text-[#143326] text-sm font-medium hover:bg-[#F4F7F5] cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                Fotografar agora
              </button>
            </div>
            {loadingMsg && (
              <p className="text-xs text-[#3F5A4C] flex items-center gap-2 pt-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {loadingMsg}
              </p>
            )}
          </div>

          <div className="lg:col-span-4 bg-white border border-[#DCE7E0] rounded-2xl overflow-hidden flex flex-col">
            <div className="h-44 bg-[#143326]">
              <img
                src="/src/assets/images/calibration_sample_pattern_1798544093045.jpg"
                alt="Exemplo de fotografia de molde branco sobre fundo verde escuro com quadrado de referência preto 10x10 cm"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#143326] mb-1">
                  Testar com foto de exemplo
                </h3>
                <p className="text-xs text-[#668374] leading-relaxed">
                  Experimente o detector automático do quadrado de 10 × 10 cm, remoção de fundo, bordas Sobel e vetorização real usando esta imagem calibrável.
                </p>
              </div>
              <button
                onClick={loadSamplePhoto}
                className="w-full py-2.5 px-4 rounded-xl bg-[#EBF2EE] text-[#143326] text-sm font-semibold hover:bg-[#DCE7E0] cursor-pointer"
              >
                Carregar foto de exemplo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Camera Capture */}
      {cameraActive && (
        <div className="bg-[#0D2219] rounded-2xl overflow-hidden border border-[#1B4332] relative">
          <video ref={videoRef} playsInline muted className="w-full max-h-[62vh] object-contain mx-auto" />
          {/* Alignment grid guide */}
          <div className="pointer-events-none absolute inset-6 border border-dashed border-[#DFC382]/60 rounded-xl" />
          <div className="p-4 bg-[#143326] flex items-center justify-between gap-4">
            <p className="text-xs text-[#DCE7E0]">
              Enquadre o molde paralelo à câmera junto à régua ou quadrado de 10 × 10 cm.
            </p>
            <div className="flex items-center gap-3">
              <button
                onClick={stopCamera}
                className="px-4 py-2 rounded-xl border border-[#367358] text-white text-xs font-medium hover:bg-[#1B4332] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={captureFromCamera}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#B89246] text-[#0D2219] text-sm font-semibold hover:bg-[#C9A45C] cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                Capturar foto
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Digitization Workspace */}
      {workingDataUrl && !cameraActive && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Canvas Viewport */}
          <div className="lg:col-span-8 space-y-3">
            {/* Layer Switcher + Calibration Controls */}
            <div className="bg-white border border-[#DCE7E0] rounded-xl p-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-[#F4F7F5] p-1 rounded-lg">
                {(
                  [
                    ['original', 'Original'],
                    ['mask', 'Fundo removido'],
                    ['edges', 'Bordas'],
                    ['vector', 'Vetor'],
                  ] as [PreviewLayer, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => setPreviewLayer(id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                      previewLayer === id
                        ? 'bg-white text-[#143326] shadow-sm'
                        : 'text-[#668374] hover:text-[#143326]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    setCalibMode(calibMode === 'two-points' ? 'none' : 'two-points');
                    setTwoPts([]);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer border ${
                    calibMode === 'two-points'
                      ? 'bg-[#143326] text-white border-[#143326]'
                      : 'bg-white text-[#143326] border-[#DCE7E0] hover:bg-[#F4F7F5]'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  Calibrar 2 pontos
                </button>
                <button
                  onClick={() => setCalibMode(calibMode === 'quad' ? 'none' : 'quad')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer border ${
                    calibMode === 'quad'
                      ? 'bg-[#143326] text-white border-[#143326]'
                      : 'bg-white text-[#143326] border-[#DCE7E0] hover:bg-[#F4F7F5]'
                  }`}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Perspectiva
                </button>
                {perspectiveApplied && (
                  <button
                    onClick={resetOriginalImage}
                    title="Restaurar imagem original"
                    className="p-1.5 rounded-lg border border-[#DCE7E0] text-[#3F5A4C] hover:bg-[#F4F7F5] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Active Calibration Instruction Bar */}
            {calibMode === 'two-points' && (
              <div className="bg-[#F6EED9] border border-[#DFC382] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#5E4719]">
                <span>
                  Clique em <strong>2 pontos</strong> da imagem com distância conhecida ({twoPts.length}/2 marcados).
                </span>
                <div className="flex items-center gap-2">
                  <label className="font-medium">Distância (cm):</label>
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={refDistanceCm}
                    onChange={(e) => setRefDistanceCm(e.target.value)}
                    className="w-20 px-2 py-1 rounded-lg bg-white border border-[#DFC382] font-mono tabular-nums text-[#143326]"
                  />
                  <button
                    disabled={twoPts.length < 2}
                    onClick={applyTwoPointCalibration}
                    className="px-3 py-1.5 rounded-lg bg-[#143326] text-white font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Aplicar escala
                  </button>
                </div>
              </div>
            )}

            {calibMode === 'quad' && (
              <div className="bg-[#EBF2EE] border border-[#C3D5CA] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#143326]">
                <span>Arraste os <strong>4 cantos dourados</strong> sobre a área plana da foto para corrigir a perspectiva.</span>
                <button
                  onClick={applyPerspectiveWarp}
                  className="px-3.5 py-1.5 rounded-lg bg-[#143326] text-white font-semibold cursor-pointer"
                >
                  Retificar perspectiva
                </button>
              </div>
            )}

            {/* Main Interactive Image + SVG Overlay */}
            <div
              ref={imageContainerRef}
              className="bg-[#0D2219] rounded-2xl border border-[#DCE7E0] overflow-hidden relative flex items-center justify-center p-3"
            >
              <div className="relative w-full max-w-full">
                <img
                  src={
                    previewLayer === 'mask' && cvResult
                      ? cvResult.maskDataUrl
                      : previewLayer === 'edges' && cvResult
                      ? cvResult.edgesDataUrl
                      : workingDataUrl
                  }
                  alt="Pré-visualização da digitalização do molde"
                  className="w-full h-auto block rounded-lg select-none"
                  draggable={false}
                />

                <svg
                  viewBox={`0 0 ${imgDims.w} ${imgDims.h}`}
                  onPointerDown={handleSvgPointerDown}
                  onPointerMove={handleSvgPointerMove}
                  onPointerUp={handleSvgPointerUp}
                  onPointerLeave={handleSvgPointerUp}
                  className={`absolute inset-0 w-full h-full ${
                    calibMode === 'two-points' ? 'cursor-crosshair' : ''
                  }`}
                >
                  {/* Auto-detected 10x10cm black reference square */}
                  {detectedSquare && calibMode === 'none' && (
                    <polygon
                      points={detectedSquare.corners.map((c) => `${c.x},${c.y}`).join(' ')}
                      fill="rgba(184, 146, 70, 0.14)"
                      stroke="#DFC382"
                      strokeWidth="2.5"
                      strokeDasharray="6 4"
                    />
                  )}

                  {/* Extracted vector contour overlay */}
                  {previewLayer === 'vector' &&
                    cvResult &&
                    cvResult.pieces.map((p) => {
                      const scale = pixelsPerMm > 0 ? pixelsPerMm : 2.5;
                      const pts = p.nodes
                        .map((n) => `${(p.x + n.x) * scale},${(p.y + n.y) * scale}`)
                        .join(' ');
                      return (
                        <g key={p.id}>
                          <polygon
                            points={pts}
                            fill="rgba(235, 242, 238, 0.18)"
                            stroke="#DFC382"
                            strokeWidth="2.8"
                          />
                          {p.nodes.map((n) => (
                            <circle
                              key={n.id}
                              cx={(p.x + n.x) * scale}
                              cy={(p.y + n.y) * scale}
                              r={n.type === 'corner' ? 4 : 2.5}
                              fill={n.type === 'corner' ? '#FFFFFF' : '#DFC382'}
                              stroke="#143326"
                              strokeWidth="1.2"
                            />
                          ))}
                        </g>
                      );
                    })}

                  {/* Two-point calibration markers */}
                  {calibMode === 'two-points' && twoPts.length > 0 && (
                    <g>
                      {twoPts.length === 2 && (
                        <line
                          x1={twoPts[0].x}
                          y1={twoPts[0].y}
                          x2={twoPts[1].x}
                          y2={twoPts[1].y}
                          stroke="#DFC382"
                          strokeWidth="3"
                        />
                      )}
                      {twoPts.map((pt, idx) => (
                        <g key={idx}>
                          <circle cx={pt.x} cy={pt.y} r="7" fill="#B89246" stroke="#FFFFFF" strokeWidth="2" />
                          <text
                            x={pt.x + 11}
                            y={pt.y - 8}
                            fill="#FFFFFF"
                            fontSize="14"
                            fontWeight="bold"
                          >
                            P{idx + 1}
                          </text>
                        </g>
                      ))}
                    </g>
                  )}

                  {/* Perspective Quad drag handles */}
                  {calibMode === 'quad' && quadPts.length === 4 && (
                    <g>
                      <polygon
                        points={quadPts.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill="rgba(184, 146, 70, 0.12)"
                        stroke="#DFC382"
                        strokeWidth="2.5"
                      />
                      {quadPts.map((pt, idx) => (
                        <circle
                          key={idx}
                          cx={pt.x}
                          cy={pt.y}
                          r="10"
                          fill="#B89246"
                          stroke="#FFFFFF"
                          strokeWidth="2.5"
                          className="cursor-move"
                          onPointerDown={(ev) => {
                            ev.stopPropagation();
                            setDraggingQuadIdx(idx);
                          }}
                        />
                      ))}
                    </g>
                  )}
                </svg>
              </div>
            </div>

            {/* Quality warnings */}
            {quality && (
              <div
                className={`rounded-xl border p-4 text-xs space-y-2 ${
                  quality.isReliable
                    ? 'bg-[#EBF2EE] border-[#C3D5CA] text-[#143326]'
                    : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span className="flex items-center gap-2">
                    {quality.isReliable ? (
                      <Check className="w-4 h-4 text-[#16A34A]" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-[#D97706]" />
                    )}
                    {quality.isReliable
                      ? 'Qualidade de imagem adequada para digitalização'
                      : 'Atenção à qualidade da fotografia'}
                  </span>
                  <span className="font-mono tabular-nums font-normal opacity-80">
                    {quality.width} × {quality.height} px · Nitidez {quality.sharpnessScore} · Contraste{' '}
                    {quality.contrastRange}
                  </span>
                </div>
                {quality.warnings.length > 0 && (
                  <ul className="list-disc pl-5 space-y-1">
                    {quality.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Right Inspector Panel */}
          <div className="lg:col-span-4 space-y-4">
            {/* Scale Calibration Card */}
            <div className="bg-white border border-[#DCE7E0] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#143326] flex items-center gap-2">
                  <Ruler className="w-4 h-4 text-[#B89246]" />
                  Calibração de escala
                </h3>
                <span className="text-xs font-mono tabular-nums text-[#668374]">
                  {pixelsPerMm > 0 ? `${round2(pixelsPerMm)} px/mm` : 'Pendente'}
                </span>
              </div>
              <p className="text-xs text-[#668374]">{calibLabel}</p>

              {detectedSquare && (
                <button
                  onClick={applyDetectedSquareCalibration}
                  className="w-full py-2 px-3 rounded-xl bg-[#F6EED9] border border-[#DFC382] text-[#5E4719] text-xs font-semibold hover:bg-[#EFE2BF] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Usar quadrado 10 × 10 cm detectado ({Math.round(detectedSquare.avgSidePx)} px)
                </button>
              )}

              <button
                onClick={() => {
                  setCalibMode('two-points');
                  setTwoPts([]);
                }}
                className="w-full py-2 px-3 rounded-xl border border-[#DCE7E0] text-[#143326] text-xs font-medium hover:bg-[#F4F7F5] cursor-pointer"
              >
                Marcar 2 pontos com medida real
              </button>
            </div>

            {/* Computer Vision Controls */}
            <div className="bg-white border border-[#DCE7E0] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#143326]">
                  Extração de contornos
                </h3>
                <span className="text-xs font-mono tabular-nums text-[#3F5A4C]">
                  {cvResult?.pieces.length ?? 0} peças · {cvResult?.detectedNotchCount ?? 0} piques
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[#3F5A4C]">
                    <span>Ajuste de limiar (Otsu)</span>
                    <span className="font-mono tabular-nums">{thresholdBias > 0 ? `+${thresholdBias}` : thresholdBias}</span>
                  </div>
                  <input
                    type="range"
                    min={-45}
                    max={45}
                    value={thresholdBias}
                    onChange={(e) => setThresholdBias(Number(e.target.value))}
                    className="w-full accent-[#143326]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#3F5A4C]">
                    <span>Contraste</span>
                    <span className="font-mono tabular-nums">{contrastBoost.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={2.4}
                    step={0.05}
                    value={contrastBoost}
                    onChange={(e) => setContrastBoost(Number(e.target.value))}
                    className="w-full accent-[#143326]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#3F5A4C]">
                    <span>Suavização vetorial</span>
                    <span className="font-mono tabular-nums">{simplifyTolerancePx.toFixed(1)} px</span>
                  </div>
                  <input
                    type="range"
                    min={1.4}
                    max={9}
                    step={0.2}
                    value={simplifyTolerancePx}
                    onChange={(e) => setSimplifyTolerancePx(Number(e.target.value))}
                    className="w-full accent-[#143326]"
                  />
                </label>

                <div className="pt-1 space-y-2">
                  <label className="flex items-center gap-2 text-[#143326] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fitBezierCurves}
                      onChange={(e) => setFitBezierCurves(e.target.checked)}
                      className="accent-[#143326]"
                    />
                    Converter bordas curvas em Bézier
                  </label>
                  <label className="flex items-center gap-2 text-[#143326] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={detectNotches}
                      onChange={(e) => setDetectNotches(e.target.checked)}
                      className="accent-[#143326]"
                    />
                    Detectar piques em V automaticamente
                  </label>
                  <label className="flex items-center gap-2 text-[#143326] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={excludeReferenceSquare}
                      onChange={(e) => setExcludeReferenceSquare(e.target.checked)}
                      className="accent-[#143326]"
                    />
                    Ignorar quadrado preto de referência
                  </label>
                  <label className="flex items-center gap-2 text-[#143326] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={invertForeground}
                      onChange={(e) => setInvertForeground(e.target.checked)}
                      className="accent-[#143326]"
                    />
                    Inverter fundo/molde
                  </label>
                </div>
              </div>

              {cvResult?.warning && (
                <p className="text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-2.5">
                  {cvResult.warning}
                </p>
              )}
            </div>

            {/* Gemini AI Visual Assistance */}
            <div className="bg-white border border-[#DCE7E0] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#143326] flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-[#B89246]" />
                  Assistente visual (IA)
                </h3>
                <button
                  onClick={runAiVisionAnalysis}
                  disabled={aiLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#143326] text-white text-xs font-semibold hover:bg-[#1B4332] disabled:opacity-50 cursor-pointer"
                >
                  {aiLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Analisar foto
                </button>
              </div>
              <p className="text-xs text-[#668374]">
                Identifica partes, curvas, marcações e falhas de captura. Todas as sugestões exigem sua aprovação.
              </p>

              {aiError && (
                <p className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-2.5">
                  {aiError}
                </p>
              )}

              {aiResult && (
                <div className="space-y-3 pt-1 text-xs">
                  <p className="text-[#143326] leading-relaxed">{aiResult.summary}</p>

                  <div className="p-2.5 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]">
                    {aiResult.measurementsWarning}
                  </div>

                  {aiResult.detectedPieces.length > 0 && (
                    <div className="space-y-2">
                      <p className="font-semibold text-[#143326]">Peças sugeridas</p>
                      {aiResult.detectedPieces.map((dp, idx) => {
                        const key = `piece_${idx}`;
                        const accepted = Boolean(approvedSuggestions[key]);
                        return (
                          <div
                            key={key}
                            className="p-2.5 rounded-lg border border-[#DCE7E0] bg-[#F8FAF8] space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="font-semibold text-[#143326]">{dp.suggestedName}</p>
                                <p className="text-[#668374]">
                                  {CATEGORY_LABELS[dp.suggestedCategory]} · Confiança {dp.confidence}
                                </p>
                              </div>
                              <button
                                onClick={() =>
                                  setApprovedSuggestions((prev) => ({
                                    ...prev,
                                    [key]: !prev[key],
                                  }))
                                }
                                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                                  accepted
                                    ? 'bg-[#143326] text-white'
                                    : 'bg-white border border-[#DCE7E0] text-[#143326] hover:border-[#B89246]'
                                }`}
                              >
                                {accepted ? 'Aprovada' : 'Aprovar'}
                              </button>
                            </div>
                            <p className="text-[#3F5A4C]">{dp.description}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {aiResult.contourFlaws.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="font-semibold text-[#143326]">Possíveis falhas no contorno</p>
                      {aiResult.contourFlaws.map((flaw, i) => (
                        <div key={i} className="p-2 rounded-lg border border-[#EBF2EE] text-[#3F5A4C]">
                          <strong className="text-[#143326]">{flaw.issue}</strong> ({flaw.severity}) —{' '}
                          {flaw.correctionSuggestion}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Final Send CTA */}
            <button
              onClick={handleSendToEditor}
              disabled={!cvResult || cvResult.pieces.length === 0}
              className="w-full py-3 px-5 rounded-xl bg-[#B89246] text-[#0D2219] text-sm font-semibold hover:bg-[#C9A45C] disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
            >
              Vetorizar e abrir no editor
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
