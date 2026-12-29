import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MousePointer2,
  Hand,
  Spline,
  Minus,
  PenTool,
  Scissors,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  Copy,
  Trash2,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize,
  Grid3x3,
  Ruler,
  Save,
  Eye,
  EyeOff,
  Plus,
  Check,
  Image as ImageIcon,
  Download,
} from 'lucide-react';
import {
  CATEGORY_LABELS,
  EditorTool,
  ElasticityMode,
  PatternCategory,
  PatternPiece,
  Point2D,
  SIZE_COLORS,
  SizeCode,
  STANDARD_SIZES,
  VectorNode,
} from '../types/pattern';
import {
  applyElasticityReduction,
  clamp,
  computeNotchGeometry,
  computePieceAreaCm2,
  computePiecePerimeterMm,
  computeSeamAllowancePolygon,
  duplicatePiece,
  getGradedNodes,
  getNodesBounds,
  getWorkspaceBounds,
  localToWorld,
  nodesToSvgPath,
  polygonToSvgPath,
  round2,
  scalePieceNodes,
  uid,
  worldToLocal,
} from '../lib/vectorEngine';

interface PatternEditorProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  pieces: PatternPiece[];
  onPiecesChange: (pieces: PatternPiece[], pushHistory?: boolean) => void;
  gradingSizes: SizeCode[];
  onGradingSizesChange: (sizes: SizeCode[]) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  saving: boolean;
  saveStatus: string | null;
  referenceImageUrl?: string | null;
  onGoExport: () => void;
  planAllowsGrading: boolean;
  planAllowsSeam: boolean;
}

type InspectorTab = 'piece' | 'seam' | 'grading' | 'fabric';

export function PatternEditor({
  projectName,
  onProjectNameChange,
  pieces,
  onPiecesChange,
  gradingSizes,
  onGradingSizesChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSave,
  saving,
  saveStatus,
  referenceImageUrl,
  onGoExport,
  planAllowsGrading,
  planAllowsSeam,
}: PatternEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const [tool, setTool] = useState<EditorTool>('select');
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(pieces[0]?.id ?? null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('piece');

  // Viewport transform (pan in mm, zoom in px/mm)
  const [zoom, setZoom] = useState<number>(1.8); // px per mm
  const [pan, setPan] = useState<Point2D>({ x: 40, y: 40 }); // px offset
  const [showGrid, setShowGrid] = useState(true);
  const [showRulers, setShowRulers] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(false);
  const [showGradingOverlay, setShowGradingOverlay] = useState(false);
  const [showRefBg, setShowRefBg] = useState(Boolean(referenceImageUrl));
  const [refOpacity, setRefOpacity] = useState(0.32);

  // Dimension inputs for exact resize
  const [widthCmInput, setWidthCmInput] = useState('');
  const [heightCmInput, setHeightCmInput] = useState('');
  const [lockAspect, setLockAspect] = useState(true);
  const [customSeamCm, setCustomSeamCm] = useState('1.0');
  const [customSizeInput, setCustomSizeInput] = useState('');
  const [editGradeSize, setEditGradeSize] = useState<SizeCode>('G');

  // Cursor coordinate tracking (world mm)
  const [cursorMm, setCursorMm] = useState<Point2D>({ x: 0, y: 0 });
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 900, h: 620 });

  // Active manual drawing nodes (world mm)
  const [draftPts, setDraftPts] = useState<Point2D[]>([]);

  // Dragging state
  const dragRef = useRef<{
    mode: 'none' | 'pan' | 'move-piece' | 'move-node' | 'move-handleIn' | 'move-handleOut';
    startScreen: Point2D;
    startPan: Point2D;
    startPiecePos: Point2D;
    pieceId?: string;
    nodeId?: string;
    hasMoved?: boolean;
  }>({
    mode: 'none',
    startScreen: { x: 0, y: 0 },
    startPan: { x: 0, y: 0 },
    startPiecePos: { x: 0, y: 0 },
  });

  const selectedPiece = useMemo(
    () => pieces.find((p) => p.id === selectedPieceId) ?? pieces[0] ?? null,
    [pieces, selectedPieceId]
  );

  const selectedNode = useMemo(
    () => selectedPiece?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [selectedPiece, selectedNodeId]
  );

  useEffect(() => {
    if (!selectedPieceId && pieces[0]) setSelectedPieceId(pieces[0].id);
  }, [pieces, selectedPieceId]);

  useEffect(() => {
    if (!selectedPiece) return;
    const b = getNodesBounds(selectedPiece.nodes);
    setWidthCmInput((b.width / 10).toFixed(1));
    setHeightCmInput((b.height / 10).toFixed(1));
  }, [selectedPiece?.id, selectedPiece?.nodes]);

  // Measure canvas container for crisp rulers
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setCanvasSize({ w: rect.width, h: rect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
      } else if (e.key === 'v' || e.key === 'V') setTool('select');
      else if (e.key === 'h' || e.key === 'H') setTool('pan');
      else if (e.key === 'a' || e.key === 'A') setTool('node');
      else if (e.key === 'l' || e.key === 'L') setTool('line');
      else if (e.key === 'b' || e.key === 'B') setTool('bezier');
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (tool === 'node' && selectedPiece && selectedNodeId && selectedPiece.nodes.length > 3) {
          updatePiece(selectedPiece.id, (p) => ({
            ...p,
            nodes: p.nodes.filter((n) => n.id !== selectedNodeId),
          }));
          setSelectedNodeId(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool, selectedPiece, selectedNodeId, onUndo, onRedo]);

  const updatePiece = (
    id: string,
    updater: (p: PatternPiece) => PatternPiece,
    pushHistory = true
  ) => {
    onPiecesChange(
      pieces.map((p) => (p.id === id ? updater(p) : p)),
      pushHistory
    );
  };

  const screenToMm = (clientX: number, clientY: number): Point2D => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const sx = clientX - rect.left - (showRulers ? 28 : 0);
    const sy = clientY - rect.top - (showRulers ? 28 : 0);
    let x = (sx - pan.x) / zoom;
    let y = (sy - pan.y) / zoom;
    if (snapToGrid) {
      x = Math.round(x / 5) * 5;
      y = Math.round(y / 5) * 5;
    }
    return { x: round2(x), y: round2(y) };
  };

  const fitView = () => {
    const b = getWorkspaceBounds(pieces, true);
    const rulerOff = showRulers ? 28 : 0;
    const availW = Math.max(200, canvasSize.w - rulerOff - 80);
    const availH = Math.max(200, canvasSize.h - rulerOff - 80);
    const nextZoom = clamp(Math.min(availW / Math.max(20, b.width), availH / Math.max(20, b.height)), 0.35, 8);
    setZoom(nextZoom);
    setPan({
      x: (availW - b.width * nextZoom) / 2 + 40 - b.minX * nextZoom,
      y: (availH - b.height * nextZoom) / 2 + 40 - b.minY * nextZoom,
    });
  };

  useEffect(() => {
    const timer = setTimeout(fitView, 60);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces.length === 0]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = clamp(zoom * factor, 0.25, 14);
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const rulerOff = showRulers ? 28 : 0;
    const mx = e.clientX - rect.left - rulerOff;
    const my = e.clientY - rect.top - rulerOff;
    const worldX = (mx - pan.x) / zoom;
    const worldY = (my - pan.y) / zoom;
    setZoom(nextZoom);
    setPan({ x: mx - worldX * nextZoom, y: my - worldY * nextZoom });
  };

  const finishDraftPiece = () => {
    if (draftPts.length < 3) {
      setDraftPts([]);
      return;
    }
    const minX = Math.min(...draftPts.map((p) => p.x));
    const minY = Math.min(...draftPts.map((p) => p.y));
    const localPts = draftPts.map((p) => ({ x: round2(p.x - minX), y: round2(p.y - minY) }));
    const isBezier = tool === 'bezier';

    const nodes: VectorNode[] = localPts.map((pt, i) => {
      const node: VectorNode = {
        id: uid('nd'),
        x: pt.x,
        y: pt.y,
        type: isBezier ? 'smooth' : 'corner',
      };
      if (isBezier) {
        const prev = localPts[(i - 1 + localPts.length) % localPts.length];
        const next = localPts[(i + 1) % localPts.length];
        const tx = (next.x - prev.x) * 0.2;
        const ty = (next.y - prev.y) * 0.2;
        node.handleIn = { x: round2(pt.x - tx), y: round2(pt.y - ty) };
        node.handleOut = { x: round2(pt.x + tx), y: round2(pt.y + ty) };
      }
      return node;
    });

    const newPiece: PatternPiece = {
      id: uid('pc'),
      name: `Molde Manual ${pieces.length + 1}`,
      category: 'base_geral',
      sizeLabel: 'M',
      cutQuantity: 1,
      onFold: false,
      grainAngleDeg: 0,
      fabric: { type: 'Algodão / Microfibra', elasticity: 'none', stretchPercent: 0, notes: '' },
      nodes,
      closed: true,
      x: round2(minX),
      y: round2(minY),
      rotationDeg: 0,
      flipX: false,
      flipY: false,
      defaultSeamMm: 0,
      customEdgeSeams: {},
      notches: [],
      internalLines: [],
      color: '#143326',
      visible: true,
      locked: false,
    };
    onPiecesChange([...pieces, newPiece], true);
    setSelectedPieceId(newPiece.id);
    setDraftPts([]);
    setTool('node');
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const mm = screenToMm(e.clientX, e.clientY);
    if (tool === 'pan' || e.button === 1) {
      dragRef.current = {
        mode: 'pan',
        startScreen: { x: e.clientX, y: e.clientY },
        startPan: { ...pan },
        startPiecePos: { x: 0, y: 0 },
      };
      return;
    }

    if (tool === 'line' || tool === 'bezier') {
      if (draftPts.length >= 3 && Math.hypot(mm.x - draftPts[0].x, mm.y - draftPts[0].y) < 10 / zoom * 1.4) {
        finishDraftPiece();
        return;
      }
      setDraftPts((prev) => [...prev, mm]);
      return;
    }

    if (tool === 'notch' && selectedPiece) {
      const lp = worldToLocal(selectedPiece, mm);
      let bestEdge = 0;
      let bestDist = Infinity;
      let bestT = 0.5;
      const n = selectedPiece.nodes.length;
      for (let i = 0; i < n; i++) {
        const a = selectedPiece.nodes[i];
        const b = selectedPiece.nodes[(i + 1) % n];
        const abx = b.x - a.x;
        const aby = b.y - a.y;
        const lenSq = abx * abx + aby * aby || 1;
        const t = clamp(((lp.x - a.x) * abx + (lp.y - a.y) * aby) / lenSq, 0.05, 0.95);
        const px = a.x + abx * t;
        const py = a.y + aby * t;
        const dist = Math.hypot(lp.x - px, lp.y - py);
        if (dist < bestDist) {
          bestDist = dist;
          bestEdge = i;
          bestT = t;
        }
      }
      if (bestDist < 30) {
        updatePiece(selectedPiece.id, (p) => ({
          ...p,
          notches: [
            ...p.notches,
            {
              id: uid('nt'),
              edgeIndex: bestEdge,
              t: round2(bestT),
              kind: 'v',
              depthMm: 5,
              label: `P${p.notches.length + 1}`,
            },
          ],
        }));
      }
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const mm = screenToMm(e.clientX, e.clientY);
    setCursorMm(mm);
    const drag = dragRef.current;
    if (drag.mode === 'none') return;

    if (drag.mode === 'pan') {
      setPan({
        x: drag.startPan.x + (e.clientX - drag.startScreen.x),
        y: drag.startPan.y + (e.clientY - drag.startScreen.y),
      });
      return;
    }

    if (drag.mode === 'move-piece' && drag.pieceId) {
      const dx = (e.clientX - drag.startScreen.x) / zoom;
      const dy = (e.clientY - drag.startScreen.y) / zoom;
      drag.hasMoved = true;
      updatePiece(
        drag.pieceId,
        (p) => ({
          ...p,
          x: round2(snapToGrid ? Math.round((drag.startPiecePos.x + dx) / 5) * 5 : drag.startPiecePos.x + dx),
          y: round2(snapToGrid ? Math.round((drag.startPiecePos.y + dy) / 5) * 5 : drag.startPiecePos.y + dy),
        }),
        false
      );
      return;
    }

    if (
      (drag.mode === 'move-node' || drag.mode === 'move-handleIn' || drag.mode === 'move-handleOut') &&
      drag.pieceId &&
      drag.nodeId
    ) {
      const targetPiece = pieces.find((p) => p.id === drag.pieceId);
      if (!targetPiece) return;
      const lp = worldToLocal(targetPiece, mm);
      drag.hasMoved = true;
      updatePiece(
        drag.pieceId,
        (p) => ({
          ...p,
          nodes: p.nodes.map((n) => {
            if (n.id !== drag.nodeId) return n;
            if (drag.mode === 'move-node') {
              const ddx = lp.x - n.x;
              const ddy = lp.y - n.y;
              return {
                ...n,
                x: round2(lp.x),
                y: round2(lp.y),
                handleIn: n.handleIn ? { x: round2(n.handleIn.x + ddx), y: round2(n.handleIn.y + ddy) } : undefined,
                handleOut: n.handleOut ? { x: round2(n.handleOut.x + ddx), y: round2(n.handleOut.y + ddy) } : undefined,
              };
            }
            if (drag.mode === 'move-handleIn') {
              return {
                ...n,
                handleIn: { x: round2(lp.x), y: round2(lp.y) },
                handleOut:
                  n.type === 'symmetric'
                    ? { x: round2(2 * n.x - lp.x), y: round2(2 * n.y - lp.y) }
                    : n.handleOut,
              };
            }
            return {
              ...n,
              handleOut: { x: round2(lp.x), y: round2(lp.y) },
              handleIn:
                n.type === 'symmetric'
                  ? { x: round2(2 * n.x - lp.x), y: round2(2 * n.y - lp.y) }
                  : n.handleIn,
            };
          }),
        }),
        false
      );
    }
  };

  const handleCanvasPointerUp = () => {
    if (dragRef.current.hasMoved) {
      onPiecesChange([...pieces], true);
    }
    dragRef.current.mode = 'none';
    dragRef.current.hasMoved = false;
  };

  const applyExactDimensions = () => {
    if (!selectedPiece) return;
    const wMm = parseFloat(widthCmInput.replace(',', '.')) * 10;
    const hMm = parseFloat(heightCmInput.replace(',', '.')) * 10;
    if (!Number.isFinite(wMm) || !Number.isFinite(hMm) || wMm <= 5 || hMm <= 5) return;
    updatePiece(selectedPiece.id, (p) => scalePieceNodes(p, wMm, hMm, false));
  };

  const toggleNodeType = () => {
    if (!selectedPiece || !selectedNode) return;
    updatePiece(selectedPiece.id, (p) => ({
      ...p,
      nodes: p.nodes.map((n, i) => {
        if (n.id !== selectedNode.id) return n;
        if (n.type === 'corner') {
          const prev = p.nodes[(i - 1 + p.nodes.length) % p.nodes.length];
          const next = p.nodes[(i + 1) % p.nodes.length];
          const tx = (next.x - prev.x) * 0.18;
          const ty = (next.y - prev.y) * 0.18;
          return {
            ...n,
            type: 'symmetric',
            handleIn: { x: round2(n.x - tx), y: round2(n.y - ty) },
            handleOut: { x: round2(n.x + tx), y: round2(n.y + ty) },
          };
        }
        return { ...n, type: 'corner', handleIn: undefined, handleOut: undefined };
      }),
    }));
  };

  const insertMidpointAfterSelected = () => {
    if (!selectedPiece || !selectedNode) return;
    const idx = selectedPiece.nodes.findIndex((n) => n.id === selectedNode.id);
    if (idx < 0) return;
    const a = selectedPiece.nodes[idx];
    const b = selectedPiece.nodes[(idx + 1) % selectedPiece.nodes.length];
    const mid: VectorNode = {
      id: uid('nd'),
      x: round2((a.x + b.x) / 2),
      y: round2((a.y + b.y) / 2),
      type: 'corner',
    };
    const nextNodes = [...selectedPiece.nodes];
    nextNodes.splice(idx + 1, 0, mid);
    updatePiece(selectedPiece.id, (p) => ({ ...p, nodes: nextNodes }));
    setSelectedNodeId(mid.id);
  };

  const deleteSelectedPiece = () => {
    if (!selectedPiece) return;
    const next = pieces.filter((p) => p.id !== selectedPiece.id);
    onPiecesChange(next, true);
    setSelectedPieceId(next[0]?.id ?? null);
  };

  const handleDuplicateSelected = () => {
    if (!selectedPiece) return;
    const copy = duplicatePiece(selectedPiece);
    onPiecesChange([...pieces, copy], true);
    setSelectedPieceId(copy.id);
  };

  const addCustomGradeSize = () => {
    const label = customSizeInput.trim().toUpperCase().slice(0, 8);
    if (!label || gradingSizes.includes(label)) return;
    onGradingSizesChange([...gradingSizes, label]);
    setEditGradeSize(label);
    setCustomSizeInput('');
  };

  // Ruler tick calculations
  const rulerOffset = showRulers ? 28 : 0;
  const cmStep = zoom >= 1.4 ? 1 : zoom >= 0.7 ? 2 : 5;
  const mmStep = cmStep * 10;

  const hTicks = useMemo(() => {
    const out: { px: number; label: string }[] = [];
    const startMm = Math.floor((-pan.x / zoom) / mmStep) * mmStep;
    const endMm = Math.ceil(((canvasSize.w - rulerOffset - pan.x) / zoom) / mmStep) * mmStep;
    for (let m = startMm; m <= endMm; m += mmStep) {
      out.push({ px: pan.x + m * zoom, label: `${m / 10}` });
    }
    return out;
  }, [pan.x, zoom, canvasSize.w, mmStep, rulerOffset]);

  const vTicks = useMemo(() => {
    const out: { px: number; label: string }[] = [];
    const startMm = Math.floor((-pan.y / zoom) / mmStep) * mmStep;
    const endMm = Math.ceil(((canvasSize.h - rulerOffset - pan.y) / zoom) / mmStep) * mmStep;
    for (let m = startMm; m <= endMm; m += mmStep) {
      out.push({ px: pan.y + m * zoom, label: `${m / 10}` });
    }
    return out;
  }, [pan.y, zoom, canvasSize.h, mmStep, rulerOffset]);

  const selectedBounds = selectedPiece ? getNodesBounds(selectedPiece.nodes) : null;

  return (
    <div className="flex flex-col h-[calc(100vh-57px)] bg-[#F0F4F1] overflow-hidden">
      {/* Top CAD Action Toolbar */}
      <div className="bg-white border-b border-[#DCE7E0] px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <input
            value={projectName}
            onChange={(e) => onProjectNameChange(e.target.value)}
            aria-label="Nome do projeto"
            className="text-sm font-semibold text-[#143326] bg-transparent border border-transparent hover:border-[#DCE7E0] focus:border-[#B89246] focus:bg-white rounded-lg px-2 py-1 outline-none max-w-[200px] sm:max-w-[260px]"
          />
          {saveStatus && <span className="text-[11px] text-[#3F5A4C] hidden md:inline">{saveStatus}</span>}
        </div>

        {/* Center Undo/Redo + Transform */}
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            title="Desfazer (Ctrl+Z)"
            className="p-2 rounded-lg text-[#143326] hover:bg-[#EBF2EE] disabled:opacity-30 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title="Refazer (Ctrl+Shift+Z)"
            className="p-2 rounded-lg text-[#143326] hover:bg-[#EBF2EE] disabled:opacity-30 cursor-pointer"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className="w-px h-5 bg-[#DCE7E0] mx-1" />

          <button
            disabled={!selectedPiece}
            onClick={() =>
              selectedPiece &&
              updatePiece(selectedPiece.id, (p) => ({ ...p, rotationDeg: (p.rotationDeg + 15) % 360 }))
            }
            title="Girar +15°"
            className="p-2 rounded-lg text-[#143326] hover:bg-[#EBF2EE] disabled:opacity-30 cursor-pointer"
          >
            <RotateCw className="w-4 h-4" />
          </button>
          <button
            disabled={!selectedPiece}
            onClick={() =>
              selectedPiece && updatePiece(selectedPiece.id, (p) => ({ ...p, flipX: !p.flipX }))
            }
            title="Espelhar horizontal"
            className="p-2 rounded-lg text-[#143326] hover:bg-[#EBF2EE] disabled:opacity-30 cursor-pointer"
          >
            <FlipHorizontal2 className="w-4 h-4" />
          </button>
          <button
            disabled={!selectedPiece}
            onClick={() =>
              selectedPiece && updatePiece(selectedPiece.id, (p) => ({ ...p, flipY: !p.flipY }))
            }
            title="Espelhar vertical"
            className="p-2 rounded-lg text-[#143326] hover:bg-[#EBF2EE] disabled:opacity-30 cursor-pointer"
          >
            <FlipVertical2 className="w-4 h-4" />
          </button>
          <button
            disabled={!selectedPiece}
            onClick={handleDuplicateSelected}
            title="Duplicar peça"
            className="p-2 rounded-lg text-[#143326] hover:bg-[#EBF2EE] disabled:opacity-30 cursor-pointer"
          >
            <Copy className="w-4 h-4" />
          </button>
          <button
            disabled={!selectedPiece}
            onClick={deleteSelectedPiece}
            title="Excluir peça"
            className="p-2 rounded-lg text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-30 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <div className="w-px h-5 bg-[#DCE7E0] mx-1" />

          <button
            onClick={() => setShowGrid((v) => !v)}
            title="Grade em cm"
            className={`p-2 rounded-lg cursor-pointer ${
              showGrid ? 'bg-[#EBF2EE] text-[#143326]' : 'text-[#668374] hover:bg-[#F4F7F5]'
            }`}
          >
            <Grid3x3 className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowRulers((v) => !v)}
            title="Réguas em cm"
            className={`p-2 rounded-lg cursor-pointer ${
              showRulers ? 'bg-[#EBF2EE] text-[#143326]' : 'text-[#668374] hover:bg-[#F4F7F5]'
            }`}
          >
            <Ruler className="w-4 h-4" />
          </button>
          <button
            onClick={() => setZoom((z) => clamp(z * 1.2, 0.25, 14))}
            title="Aumentar zoom"
            className="p-2 rounded-lg text-[#143326] hover:bg-[#EBF2EE] cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <span className="text-[11px] font-mono tabular-nums text-[#3F5A4C] w-11 text-center">
            {Math.round(zoom * 26.4)}%
          </span>
          <button
            onClick={() => setZoom((z) => clamp(z * 0.83, 0.25, 14))}
            title="Reduzir zoom"
            className="p-2 rounded-lg text-[#143326] hover:bg-[#EBF2EE] cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            onClick={fitView}
            title="Ajustar moldes à tela"
            className="p-2 rounded-lg text-[#143326] hover:bg-[#EBF2EE] cursor-pointer"
          >
            <Maximize className="w-4 h-4" />
          </button>
        </div>

        {/* Save & Export */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#143326] text-white text-xs font-semibold hover:bg-[#1B4332] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Salvando...' : 'Salvar'}
          </button>
          <button
            onClick={onGoExport}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#B89246] text-[#0D2219] text-xs font-semibold hover:bg-[#C9A45C] cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar
          </button>
        </div>
      </div>

      {/* Editor Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Vertical Corel-style Tool Dock */}
        <aside className="w-12 bg-white border-r border-[#DCE7E0] py-3 flex flex-col items-center gap-1.5 shrink-0">
          {(
            [
              ['select', MousePointer2, 'Selecionar / Mover (V)'],
              ['node', Spline, 'Editar nós e curvas Bézier (A)'],
              ['line', Minus, 'Desenhar linhas retas (L)'],
              ['bezier', PenTool, 'Desenhar curva Bézier (B)'],
              ['notch', Scissors, 'Adicionar pique na borda'],
              ['pan', Hand, 'Mover área de trabalho (H)'],
            ] as [EditorTool, React.FC<{ className?: string }>, string][]
          ).map(([id, Icon, title]) => (
            <button
              key={id}
              title={title}
              onClick={() => {
                setTool(id);
                if (id !== 'line' && id !== 'bezier') setDraftPts([]);
              }}
              className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                tool === id
                  ? 'bg-[#143326] text-[#DFC382]'
                  : 'text-[#3F5A4C] hover:bg-[#EBF2EE]'
              }`}
            >
              <Icon className="w-4 h-4" />
            </button>
          ))}

          <div className="w-6 h-px bg-[#DCE7E0] my-1" />

          <button
            title="Encaixar na grade (0,5 cm)"
            onClick={() => setSnapToGrid((v) => !v)}
            className={`w-9 h-9 rounded-lg flex items-center justify-center text-[10px] font-mono font-bold cursor-pointer ${
              snapToGrid ? 'bg-[#F6EED9] text-[#9A7630] border border-[#DFC382]' : 'text-[#668374] hover:bg-[#EBF2EE]'
            }`}
          >
            0.5
          </button>

          {referenceImageUrl && (
            <button
              title="Mostrar/ocultar foto de referência"
              onClick={() => setShowRefBg((v) => !v)}
              className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                showRefBg ? 'bg-[#F6EED9] text-[#9A7630]' : 'text-[#668374] hover:bg-[#EBF2EE]'
              }`}
            >
              <ImageIcon className="w-4 h-4" />
            </button>
          )}
        </aside>

        {/* Central Interactive CAD Canvas with Rulers */}
        <div
          ref={containerRef}
          onWheel={handleWheel}
          className="flex-1 relative bg-[#F7F9F7] overflow-hidden select-none"
        >
          {/* Corner Box */}
          {showRulers && (
            <div className="absolute top-0 left-0 w-7 h-7 bg-[#EBF2EE] border-r border-b border-[#C3D5CA] z-20 flex items-center justify-center text-[9px] font-mono text-[#3F5A4C]">
              cm
            </div>
          )}

          {/* Horizontal Ruler */}
          {showRulers && (
            <div className="absolute top-0 left-7 right-0 h-7 bg-[#EBF2EE] border-b border-[#C3D5CA] z-10 overflow-hidden">
              {hTicks.map((t, i) => (
                <div
                  key={i}
                  style={{ transform: `translateX(${t.px}px)` }}
                  className="absolute top-0 bottom-0 border-l border-[#8EA99A] pl-1 text-[9px] font-mono tabular-nums text-[#3F5A4C] pt-0.5"
                >
                  {t.label}
                </div>
              ))}
              <div
                style={{ transform: `translateX(${pan.x + cursorMm.x * zoom}px)` }}
                className="absolute top-0 bottom-0 w-px bg-[#B89246]"
              />
            </div>
          )}

          {/* Vertical Ruler */}
          {showRulers && (
            <div className="absolute top-7 left-0 bottom-0 w-7 bg-[#EBF2EE] border-r border-[#C3D5CA] z-10 overflow-hidden">
              {vTicks.map((t, i) => (
                <div
                  key={i}
                  style={{ transform: `translateY(${t.px}px)` }}
                  className="absolute left-0 right-0 border-t border-[#8EA99A] pt-0.5 text-[8px] font-mono tabular-nums text-[#3F5A4C] text-center"
                >
                  {t.label}
                </div>
              ))}
              <div
                style={{ transform: `translateY(${pan.y + cursorMm.y * zoom}px)` }}
                className="absolute left-0 right-0 h-px bg-[#B89246]"
              />
            </div>
          )}

          {/* Drawing draft helper bar */}
          {(tool === 'line' || tool === 'bezier') && (
            <div className="absolute top-10 left-1/2 -translate-x-1/2 z-20 bg-[#143326] text-white px-4 py-2 rounded-xl text-xs flex items-center gap-3 shadow-md">
              <span>
                Clique para adicionar pontos ({draftPts.length}) ·{' '}
                {tool === 'bezier' ? 'Curva Bézier' : 'Linha reta'}
              </span>
              {draftPts.length >= 3 && (
                <button
                  onClick={finishDraftPiece}
                  className="px-2.5 py-1 rounded-lg bg-[#B89246] text-[#0D2219] font-semibold cursor-pointer"
                >
                  Fechar molde
                </button>
              )}
              {draftPts.length > 0 && (
                <button
                  onClick={() => setDraftPts([])}
                  className="text-[#DCE7E0] hover:text-white cursor-pointer"
                >
                  Limpar
                </button>
              )}
            </div>
          )}

          {/* Main SVG Vector Stage */}
          <svg
            style={{
              position: 'absolute',
              top: rulerOffset,
              left: rulerOffset,
              width: `calc(100% - ${rulerOffset}px)`,
              height: `calc(100% - ${rulerOffset}px)`,
            }}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerLeave={handleCanvasPointerUp}
            className={
              tool === 'pan'
                ? 'cursor-grab active:cursor-grabbing'
                : tool === 'line' || tool === 'bezier' || tool === 'notch'
                ? 'cursor-crosshair'
                : 'cursor-default'
            }
          >
            <defs>
              {showGrid && (
                <>
                  <pattern
                    id="grid-minor"
                    width={10 * zoom}
                    height={10 * zoom}
                    patternUnits="userSpaceOnUse"
                    x={pan.x}
                    y={pan.y}
                  >
                    <path
                      d={`M ${10 * zoom} 0 L 0 0 0 ${10 * zoom}`}
                      fill="none"
                      stroke="#E2EAE5"
                      strokeWidth="1"
                    />
                  </pattern>
                  <pattern
                    id="grid-major"
                    width={50 * zoom}
                    height={50 * zoom}
                    patternUnits="userSpaceOnUse"
                    x={pan.x}
                    y={pan.y}
                  >
                    <rect width={50 * zoom} height={50 * zoom} fill="url(#grid-minor)" />
                    <path
                      d={`M ${50 * zoom} 0 L 0 0 0 ${50 * zoom}`}
                      fill="none"
                      stroke="#CBD8D0"
                      strokeWidth="1.2"
                    />
                  </pattern>
                </>
              )}
            </defs>

            {showGrid && <rect width="100%" height="100%" fill="url(#grid-major)" />}

            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Optional reference photo overlay */}
              {referenceImageUrl && showRefBg && (
                <image
                  href={referenceImageUrl}
                  x="0"
                  y="0"
                  width="380"
                  opacity={refOpacity}
                  preserveAspectRatio="xMinYMin meet"
                />
              )}

              {/* Render Pattern Pieces */}
              {pieces.map((piece) => {
                if (!piece.visible || piece.nodes.length < 2) return null;
                const isSelected = piece.id === selectedPiece?.id;
                const b = getNodesBounds(piece.nodes);
                const cx = (b.minX + b.maxX) / 2;
                const cy = (b.minY + b.maxY) / 2;

                const transformStr = `translate(${piece.x + cx}, ${piece.y + cy}) rotate(${piece.rotationDeg}) scale(${
                  piece.flipX ? -1 : 1
                }, ${piece.flipY ? -1 : 1}) translate(${-cx}, ${-cy})`;

                const stitchPath = nodesToSvgPath(piece.nodes, piece.closed);
                const seamPts = computeSeamAllowancePolygon(
                  piece.nodes,
                  piece.closed,
                  piece.defaultSeamMm,
                  piece.customEdgeSeams
                );
                const cutPath = seamPts.length > 2 ? polygonToSvgPath(seamPts, true) : '';

                const strokeUnit = 1.6 / zoom;

                return (
                  <g
                    key={piece.id}
                    transform={transformStr}
                    onPointerDown={(e) => {
                      if (tool === 'select' && !piece.locked) {
                        e.stopPropagation();
                        setSelectedPieceId(piece.id);
                        dragRef.current = {
                          mode: 'move-piece',
                          pieceId: piece.id,
                          startScreen: { x: e.clientX, y: e.clientY },
                          startPan: { ...pan },
                          startPiecePos: { x: piece.x, y: piece.y },
                        };
                      } else if (tool === 'node') {
                        setSelectedPieceId(piece.id);
                      }
                    }}
                    className={tool === 'select' ? 'cursor-move' : undefined}
                  >
                    {/* Grading Overlay */}
                    {showGradingOverlay &&
                      gradingSizes.map((sz) => {
                        if (sz === piece.sizeLabel) return null;
                        const gNodes = getGradedNodes(piece, sz);
                        return (
                          <path
                            key={sz}
                            d={nodesToSvgPath(gNodes, piece.closed)}
                            fill="none"
                            stroke={SIZE_COLORS[sz] || '#668374'}
                            strokeWidth={1.25 / zoom}
                            strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                          />
                        );
                      })}

                    {/* Outer Cut Line (with seam allowance) */}
                    {cutPath && (
                      <path
                        d={cutPath}
                        fill="rgba(235, 242, 238, 0.45)"
                        stroke="#143326"
                        strokeWidth={strokeUnit * 1.15}
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Stitch Line (or main contour if seam=0) */}
                    <path
                      d={stitchPath}
                      fill={cutPath ? 'none' : isSelected ? 'rgba(220, 231, 224, 0.55)' : 'rgba(235, 242, 238, 0.4)'}
                      stroke={cutPath ? '#B89246' : isSelected ? '#143326' : '#3F5A4C'}
                      strokeWidth={cutPath ? strokeUnit : strokeUnit * 1.2}
                      strokeDasharray={cutPath ? `${5 / zoom} ${3.5 / zoom}` : undefined}
                      strokeLinejoin="round"
                    />

                    {/* Edge index markers in Seam Tab */}
                    {isSelected &&
                      inspectorTab === 'seam' &&
                      piece.nodes.map((a, idx) => {
                        const nxt = piece.nodes[(idx + 1) % piece.nodes.length];
                        const mx = (a.x + nxt.x) / 2;
                        const my = (a.y + nxt.y) / 2;
                        return (
                          <g key={`edge_${idx}`}>
                            <circle cx={mx} cy={my} r={8 / zoom} fill="#143326" />
                            <text
                              x={mx}
                              y={my + 3 / zoom}
                              textAnchor="middle"
                              fill="#FFFFFF"
                              fontSize={8 / zoom}
                              fontFamily="JetBrains Mono"
                            >
                              {idx + 1}
                            </text>
                          </g>
                        );
                      })}

                    {/* Internal Lines (grainline, fold, dart, elastic) */}
                    {piece.internalLines.map((ln) => (
                      <g key={ln.id}>
                        <line
                          x1={ln.x1}
                          y1={ln.y1}
                          x2={ln.x2}
                          y2={ln.y2}
                          stroke={ln.kind === 'fold' ? '#B89246' : '#3F5A4C'}
                          strokeWidth={1.2 / zoom}
                          strokeDasharray={
                            ln.kind === 'dart' || ln.kind === 'elastic'
                              ? `${3 / zoom} ${2.5 / zoom}`
                              : undefined
                          }
                        />
                        {ln.label && (
                          <text
                            x={(ln.x1 + ln.x2) / 2 + 4 / zoom}
                            y={(ln.y1 + ln.y2) / 2}
                            fill="#3F5A4C"
                            fontSize={9 / zoom}
                            fontFamily="Plus Jakarta Sans"
                          >
                            {ln.label}
                          </text>
                        )}
                      </g>
                    ))}

                    {/* Notches */}
                    {piece.notches.map((nt) => {
                      const geom = computeNotchGeometry(piece.nodes, piece.closed, nt);
                      if (!geom) return null;
                      return nt.kind === 'v' ? (
                        <polyline
                          key={nt.id}
                          points={`${geom.left.x},${geom.left.y} ${geom.tip.x},${geom.tip.y} ${geom.right.x},${geom.right.y}`}
                          fill="none"
                          stroke="#B42A2A"
                          strokeWidth={1.4 / zoom}
                        />
                      ) : (
                        <line
                          key={nt.id}
                          x1={geom.base.x}
                          y1={geom.base.y}
                          x2={geom.tip.x}
                          y2={geom.tip.y}
                          stroke="#B42A2A"
                          strokeWidth={1.4 / zoom}
                        />
                      );
                    })}

                    {/* Piece label */}
                    <text
                      x={cx}
                      y={cy}
                      textAnchor="middle"
                      fill="#143326"
                      fontSize={11 / zoom}
                      fontWeight="600"
                      className="pointer-events-none"
                    >
                      {piece.name}
                    </text>
                    <text
                      x={cx}
                      y={cy + 14 / zoom}
                      textAnchor="middle"
                      fill="#668374"
                      fontSize={9 / zoom}
                      fontFamily="JetBrains Mono"
                      className="pointer-events-none"
                    >
                      {piece.sizeLabel} · {(b.width / 10).toFixed(1)}×{(b.height / 10).toFixed(1)} cm
                    </text>

                    {/* Selection dashed bbox */}
                    {isSelected && tool === 'select' && (
                      <rect
                        x={b.minX - 6 / zoom}
                        y={b.minY - 6 / zoom}
                        width={b.width + 12 / zoom}
                        height={b.height + 12 / zoom}
                        fill="none"
                        stroke="#B89246"
                        strokeWidth={1 / zoom}
                        strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                        className="pointer-events-none"
                      />
                    )}

                    {/* Node & Bézier Control Handles */}
                    {isSelected && tool === 'node' && (
                      <g>
                        {piece.nodes.map((n, idx) => {
                          const active = n.id === selectedNodeId;
                          return (
                            <g key={n.id}>
                              {n.handleIn && (
                                <>
                                  <line
                                    x1={n.x}
                                    y1={n.y}
                                    x2={n.handleIn.x}
                                    y2={n.handleIn.y}
                                    stroke="#B89246"
                                    strokeWidth={1 / zoom}
                                  />
                                  <circle
                                    cx={n.handleIn.x}
                                    cy={n.handleIn.y}
                                    r={4 / zoom}
                                    fill="#FFFFFF"
                                    stroke="#B89246"
                                    strokeWidth={1.3 / zoom}
                                    className="cursor-move"
                                    onPointerDown={(e) => {
                                      e.stopPropagation();
                                      setSelectedNodeId(n.id);
                                      dragRef.current = {
                                        mode: 'move-handleIn',
                                        pieceId: piece.id,
                                        nodeId: n.id,
                                        startScreen: { x: e.clientX, y: e.clientY },
                                        startPan: { ...pan },
                                        startPiecePos: { x: piece.x, y: piece.y },
                                      };
                                    }}
                                  />
                                </>
                              )}
                              {n.handleOut && (
                                <>
                                  <line
                                    x1={n.x}
                                    y1={n.y}
                                    x2={n.handleOut.x}
                                    y2={n.handleOut.y}
                                    stroke="#B89246"
                                    strokeWidth={1 / zoom}
                                  />
                                  <circle
                                    cx={n.handleOut.x}
                                    cy={n.handleOut.y}
                                    r={4 / zoom}
                                    fill="#FFFFFF"
                                    stroke="#B89246"
                                    strokeWidth={1.3 / zoom}
                                    className="cursor-move"
                                    onPointerDown={(e) => {
                                      e.stopPropagation();
                                      setSelectedNodeId(n.id);
                                      dragRef.current = {
                                        mode: 'move-handleOut',
                                        pieceId: piece.id,
                                        nodeId: n.id,
                                        startScreen: { x: e.clientX, y: e.clientY },
                                        startPan: { ...pan },
                                        startPiecePos: { x: piece.x, y: piece.y },
                                      };
                                    }}
                                  />
                                </>
                              )}
                              <rect
                                x={n.x - 4.5 / zoom}
                                y={n.y - 4.5 / zoom}
                                width={9 / zoom}
                                height={9 / zoom}
                                rx={n.type === 'corner' ? 0 : 4.5 / zoom}
                                fill={active ? '#B89246' : '#FFFFFF'}
                                stroke="#143326"
                                strokeWidth={1.5 / zoom}
                                className="cursor-move"
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  setSelectedNodeId(n.id);
                                  dragRef.current = {
                                    mode: 'move-node',
                                    pieceId: piece.id,
                                    nodeId: n.id,
                                    startScreen: { x: e.clientX, y: e.clientY },
                                    startPan: { ...pan },
                                    startPiecePos: { x: piece.x, y: piece.y },
                                  };
                                }}
                              />
                              {inspectorTab === 'grading' && (
                                <text
                                  x={n.x + 7 / zoom}
                                  y={n.y - 5 / zoom}
                                  fill="#143326"
                                  fontSize={8 / zoom}
                                  fontFamily="JetBrains Mono"
                                >
                                  #{idx + 1}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Draft Manual Path */}
              {draftPts.length > 0 && (
                <g>
                  <polyline
                    points={draftPts.map((p) => `${p.x},${p.y}`).join(' ')}
                    fill="none"
                    stroke="#B89246"
                    strokeWidth={1.8 / zoom}
                    strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                  />
                  {draftPts.map((pt, i) => (
                    <circle
                      key={i}
                      cx={pt.x}
                      cy={pt.y}
                      r={(i === 0 ? 6 : 4) / zoom}
                      fill={i === 0 ? '#B89246' : '#143326'}
                      stroke="#FFFFFF"
                      strokeWidth={1.2 / zoom}
                    />
                  ))}
                </g>
              )}
            </g>
          </svg>

          {/* Subtle bottom-left coordinate readout */}
          <div className="absolute bottom-3 left-10 bg-white/90 border border-[#DCE7E0] rounded-lg px-2.5 py-1 text-[11px] font-mono tabular-nums text-[#3F5A4C] pointer-events-none">
            X: {(cursorMm.x / 10).toFixed(1)} cm · Y: {(cursorMm.y / 10).toFixed(1)} cm
          </div>
        </div>

        {/* Right Properties / Inspector Panel */}
        <aside className="w-80 bg-white border-l border-[#DCE7E0] flex flex-col shrink-0 overflow-hidden hidden lg:flex">
          {/* Inspector Tabs */}
          <div className="grid grid-cols-4 border-b border-[#DCE7E0] bg-[#F8FAF8] shrink-0">
            {(
              [
                ['piece', 'Peça'],
                ['seam', 'Margem'],
                ['grading', 'Gradação'],
                ['fabric', 'Tecido'],
              ] as [InspectorTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setInspectorTab(id)}
                className={`py-2.5 text-xs font-semibold border-b-2 cursor-pointer ${
                  inspectorTab === id
                    ? 'border-[#143326] text-[#143326] bg-white'
                    : 'border-transparent text-[#668374] hover:text-[#143326]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            {/* Pieces List */}
            <div className="space-y-1.5 border-b border-[#EBF2EE] pb-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#143326]">Peças ({pieces.length})</span>
                <button
                  onClick={() => setTool('line')}
                  className="text-[11px] font-medium text-[#9A7630] hover:text-[#143326] flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Desenhar
                </button>
              </div>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {pieces.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => setSelectedPieceId(p.id)}
                    className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg cursor-pointer ${
                      p.id === selectedPiece?.id
                        ? 'bg-[#EBF2EE] text-[#143326] font-semibold'
                        : 'hover:bg-[#F4F7F5] text-[#3F5A4C]'
                    }`}
                  >
                    <span className="truncate">{p.name}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        updatePiece(p.id, (pc) => ({ ...pc, visible: !pc.visible }), false);
                      }}
                      className="p-0.5 text-[#668374] hover:text-[#143326] cursor-pointer"
                    >
                      {p.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {!selectedPiece ? (
              <p className="text-[#668374] py-6 text-center">
                Use a ferramenta de linha ou curva Bézier para desenhar um molde manual.
              </p>
            ) : (
              <>
                {/* TAB: PIECE */}
                {inspectorTab === 'piece' && (
                  <div className="space-y-3.5">
                    <label className="block space-y-1">
                      <span className="text-[#3F5A4C] font-medium">Nome da peça</span>
                      <input
                        value={selectedPiece.name}
                        onChange={(e) =>
                          updatePiece(selectedPiece.id, (p) => ({ ...p, name: e.target.value }), false)
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE7E0] text-[#143326]"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block space-y-1">
                        <span className="text-[#3F5A4C] font-medium">Categoria</span>
                        <select
                          value={selectedPiece.category}
                          onChange={(e) =>
                            updatePiece(selectedPiece.id, (p) => ({
                              ...p,
                              category: e.target.value as PatternCategory,
                            }))
                          }
                          className="w-full px-2 py-1.5 rounded-lg border border-[#DCE7E0] text-[#143326] bg-white"
                        >
                          {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[#3F5A4C] font-medium">Tamanho base</span>
                        <select
                          value={selectedPiece.sizeLabel}
                          onChange={(e) =>
                            updatePiece(selectedPiece.id, (p) => ({
                              ...p,
                              sizeLabel: e.target.value,
                            }))
                          }
                          className="w-full px-2 py-1.5 rounded-lg border border-[#DCE7E0] text-[#143326] bg-white"
                        >
                          {Array.from(new Set([...STANDARD_SIZES, ...gradingSizes])).map((sz) => (
                            <option key={sz} value={sz}>
                              {sz}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {/* Exact Real Dimensions */}
                    <div className="space-y-2 pt-2 border-t border-[#EBF2EE]">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#143326]">Medidas reais (cm)</span>
                        <label className="flex items-center gap-1 text-[11px] text-[#668374] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={lockAspect}
                            onChange={(e) => setLockAspect(e.target.checked)}
                            className="accent-[#143326]"
                          />
                          Proporcional
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block space-y-1">
                          <span className="text-[#668374]">Largura</span>
                          <input
                            type="number"
                            step="0.1"
                            value={widthCmInput}
                            onChange={(e) => {
                              setWidthCmInput(e.target.value);
                              if (lockAspect && selectedBounds && selectedBounds.width > 0) {
                                const w = parseFloat(e.target.value);
                                if (Number.isFinite(w) && w > 0) {
                                  setHeightCmInput(
                                    ((w * selectedBounds.height) / selectedBounds.width).toFixed(1)
                                  );
                                }
                              }
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE7E0] font-mono tabular-nums"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[#668374]">Altura</span>
                          <input
                            type="number"
                            step="0.1"
                            value={heightCmInput}
                            onChange={(e) => {
                              setHeightCmInput(e.target.value);
                              if (lockAspect && selectedBounds && selectedBounds.height > 0) {
                                const h = parseFloat(e.target.value);
                                if (Number.isFinite(h) && h > 0) {
                                  setWidthCmInput(
                                    ((h * selectedBounds.width) / selectedBounds.height).toFixed(1)
                                  );
                                }
                              }
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE7E0] font-mono tabular-nums"
                          />
                        </label>
                      </div>
                      <button
                        onClick={applyExactDimensions}
                        className="w-full py-1.5 rounded-lg bg-[#EBF2EE] text-[#143326] font-semibold hover:bg-[#DCE7E0] cursor-pointer"
                      >
                        Aplicar dimensões exatas
                      </button>
                    </div>

                    {/* Quantity, Fold, Metrics */}
                    <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#EBF2EE]">
                      <label className="block space-y-1">
                        <span className="text-[#668374]">Qtd. a cortar</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={selectedPiece.cutQuantity}
                          onChange={(e) =>
                            updatePiece(selectedPiece.id, (p) => ({
                              ...p,
                              cutQuantity: Math.max(1, Number(e.target.value) || 1),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE7E0] font-mono tabular-nums"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[#668374]">Rotação (°)</span>
                        <input
                          type="number"
                          value={selectedPiece.rotationDeg}
                          onChange={(e) =>
                            updatePiece(selectedPiece.id, (p) => ({
                              ...p,
                              rotationDeg: Number(e.target.value) || 0,
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE7E0] font-mono tabular-nums"
                        />
                      </label>
                    </div>

                    <label className="flex items-center gap-2 text-[#143326] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedPiece.onFold}
                        onChange={(e) =>
                          updatePiece(selectedPiece.id, (p) => ({ ...p, onFold: e.target.checked }))
                        }
                        className="accent-[#143326]"
                      />
                      Cortar na dobra do tecido
                    </label>

                    <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-[#F4F7F5] font-mono tabular-nums text-[11px] text-[#3F5A4C]">
                      <div>Perím.: {(computePiecePerimeterMm(selectedPiece) / 10).toFixed(1)} cm</div>
                      <div>Área: {computePieceAreaCm2(selectedPiece).toFixed(1)} cm²</div>
                    </div>

                    {/* Selected Node Quick Editor */}
                    {selectedNode && tool === 'node' && (
                      <div className="pt-2 border-t border-[#EBF2EE] space-y-2">
                        <p className="font-semibold text-[#143326]">Nó selecionado</p>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[#668374]">X (mm)</span>
                            <input
                              type="number"
                              step="0.5"
                              value={selectedNode.x}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                updatePiece(selectedPiece.id, (p) => ({
                                  ...p,
                                  nodes: p.nodes.map((n) =>
                                    n.id === selectedNode.id ? { ...n, x: val } : n
                                  ),
                                }));
                              }}
                              className="w-full px-2 py-1 rounded border border-[#DCE7E0] font-mono tabular-nums"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[#668374]">Y (mm)</span>
                            <input
                              type="number"
                              step="0.5"
                              value={selectedNode.y}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                updatePiece(selectedPiece.id, (p) => ({
                                  ...p,
                                  nodes: p.nodes.map((n) =>
                                    n.id === selectedNode.id ? { ...n, y: val } : n
                                  ),
                                }));
                              }}
                              className="w-full px-2 py-1 rounded border border-[#DCE7E0] font-mono tabular-nums"
                            />
                          </label>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            onClick={toggleNodeType}
                            className="flex-1 py-1.5 rounded-lg bg-[#EBF2EE] text-[#143326] font-medium cursor-pointer"
                          >
                            {selectedNode.type === 'corner' ? 'Tornar curva' : 'Tornar canto'}
                          </button>
                          <button
                            onClick={insertMidpointAfterSelected}
                            className="flex-1 py-1.5 rounded-lg border border-[#DCE7E0] text-[#143326] font-medium cursor-pointer"
                          >
                            + Ponto médio
                          </button>
                        </div>
                      </div>
                    )}

                    {referenceImageUrl && showRefBg && (
                      <div className="pt-2 border-t border-[#EBF2EE] space-y-1">
                        <div className="flex justify-between text-[#3F5A4C]">
                          <span>Opacidade da foto</span>
                          <span className="font-mono tabular-nums">{Math.round(refOpacity * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0.1}
                          max={0.85}
                          step={0.05}
                          value={refOpacity}
                          onChange={(e) => setRefOpacity(Number(e.target.value))}
                          className="w-full accent-[#B89246]"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* TAB: SEAM ALLOWANCE */}
                {inspectorTab === 'seam' && (
                  <div className="space-y-4">
                    {!planAllowsSeam && (
                      <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]">
                        Recurso completo no plano <strong>Profissional</strong>. Teste livremente nesta visualização.
                      </div>
                    )}

                    <div className="space-y-2">
                      <p className="font-semibold text-[#143326]">Margem padrão (toda a peça)</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[0, 5, 7, 10, 15, 20].map((mm) => (
                          <button
                            key={mm}
                            onClick={() =>
                              updatePiece(selectedPiece.id, (p) => ({
                                ...p,
                                defaultSeamMm: mm,
                              }))
                            }
                            className={`py-2 rounded-lg font-mono tabular-nums font-semibold cursor-pointer border ${
                              selectedPiece.defaultSeamMm === mm
                                ? 'bg-[#143326] text-white border-[#143326]'
                                : 'bg-white border-[#DCE7E0] text-[#143326] hover:bg-[#F4F7F5]'
                            }`}
                          >
                            {mm === 0 ? 'Sem' : `${(mm / 10).toString().replace('.', ',')} cm`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="5"
                        value={customSeamCm}
                        onChange={(e) => setCustomSeamCm(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#DCE7E0] font-mono tabular-nums"
                      />
                      <button
                        onClick={() => {
                          const mm = round2(Math.max(0, Math.min(50, (parseFloat(customSeamCm) || 0) * 10)));
                          updatePiece(selectedPiece.id, (p) => ({ ...p, defaultSeamMm: mm }));
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#EBF2EE] text-[#143326] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Aplicar cm
                      </button>
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#F4F7F5] space-y-1 text-[11px] text-[#3F5A4C]">
                      <div className="flex items-center gap-2">
                        <span className="w-4 h-0.5 bg-[#143326] inline-block" />
                        Linha de corte (externa)
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-4 h-0.5 border-t-2 border-dashed border-[#B89246] inline-block" />
                        Linha de costura (tracejada dourada)
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-[#EBF2EE]">
                      <p className="font-semibold text-[#143326]">Margem por borda (cm)</p>
                      <p className="text-[11px] text-[#668374]">
                        Os números aparecem sobre as arestas do molde no canvas.
                      </p>
                      <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                        {selectedPiece.nodes.map((_, idx) => {
                          const valMm = selectedPiece.customEdgeSeams[idx] ?? selectedPiece.defaultSeamMm;
                          return (
                            <div key={idx} className="flex items-center justify-between gap-2">
                              <span className="text-[#3F5A4C] font-mono tabular-nums">
                                Borda #{idx + 1}
                              </span>
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                max="5"
                                value={(valMm / 10).toFixed(1)}
                                onChange={(e) => {
                                  const nextMm = Math.max(0, Math.min(50, (parseFloat(e.target.value) || 0) * 10));
                                  updatePiece(selectedPiece.id, (p) => ({
                                    ...p,
                                    customEdgeSeams: { ...p.customEdgeSeams, [idx]: round2(nextMm) },
                                  }));
                                }}
                                className="w-20 px-2 py-1 rounded border border-[#DCE7E0] font-mono tabular-nums text-right"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB: GRADING */}
                {inspectorTab === 'grading' && (
                  <div className="space-y-4">
                    {!planAllowsGrading && (
                      <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]">
                        Gradação completa incluída nos planos <strong>Profissional</strong> e <strong>Empresarial</strong>.
                      </div>
                    )}

                    <label className="flex items-center justify-between font-semibold text-[#143326] cursor-pointer">
                      <span>Sobrepor tamanhos</span>
                      <input
                        type="checkbox"
                        checked={showGradingOverlay}
                        onChange={(e) => setShowGradingOverlay(e.target.checked)}
                        className="accent-[#143326] w-4 h-4"
                      />
                    </label>

                    <div className="grid grid-cols-3 gap-1.5">
                      {Array.from(new Set([...STANDARD_SIZES, ...gradingSizes])).map((sz) => {
                        const active = gradingSizes.includes(sz);
                        const color = SIZE_COLORS[sz] || '#668374';
                        return (
                          <button
                            key={sz}
                            onClick={() => {
                              setShowGradingOverlay(true);
                              if (active) {
                                onGradingSizesChange(gradingSizes.filter((s) => s !== sz));
                              } else {
                                onGradingSizesChange([...gradingSizes, sz]);
                              }
                            }}
                            className={`py-1.5 px-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                              active ? 'bg-white text-[#143326]' : 'bg-[#F8FAF8] text-[#668374] border-[#EBF2EE]'
                            }`}
                            style={{ borderColor: active ? color : undefined }}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-sm shrink-0"
                              style={{ backgroundColor: active ? color : '#CBD5E1' }}
                            />
                            {sz}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex gap-1.5">
                      <input
                        placeholder="Novo tam. (ex: EXG)"
                        value={customSizeInput}
                        onChange={(e) => setCustomSizeInput(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#DCE7E0]"
                      />
                      <button
                        onClick={addCustomGradeSize}
                        className="px-3 py-1.5 rounded-lg bg-[#EBF2EE] text-[#143326] font-semibold cursor-pointer"
                      >
                        Incluir
                      </button>
                    </div>

                    <div className="pt-2 border-t border-[#EBF2EE] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#143326]">Regras por ponto (mm)</span>
                        <select
                          value={editGradeSize}
                          onChange={(e) => {
                            setEditGradeSize(e.target.value);
                            setShowGradingOverlay(true);
                          }}
                          className="px-2 py-1 rounded border border-[#DCE7E0] bg-white"
                        >
                          {gradingSizes
                            .filter((sz) => sz !== selectedPiece.sizeLabel)
                            .map((sz) => (
                              <option key={sz} value={sz}>
                                Tam. {sz}
                              </option>
                            ))}
                        </select>
                      </div>
                      <p className="text-[11px] text-[#668374]">
                        Ajuste ΔX e ΔY independentemente em cada região do molde.
                      </p>

                      <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                        {selectedPiece.nodes.map((node, idx) => {
                          const rule = node.gradeRules?.[editGradeSize] ?? { x: 0, y: 0 };
                          return (
                            <div
                              key={node.id}
                              className="grid grid-cols-12 gap-1.5 items-center"
                            >
                              <span className="col-span-3 font-mono text-[#3F5A4C]">#{idx + 1}</span>
                              <input
                                type="number"
                                step="0.5"
                                value={rule.x}
                                title="ΔX em mm"
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 0;
                                  updatePiece(selectedPiece.id, (p) => ({
                                    ...p,
                                    nodes: p.nodes.map((n) =>
                                      n.id === node.id
                                        ? {
                                            ...n,
                                            gradeRules: {
                                              ...(n.gradeRules || {}),
                                              [editGradeSize]: { x: val, y: rule.y },
                                            },
                                          }
                                        : n
                                    ),
                                  }));
                                }}
                                className="col-span-4 px-1.5 py-1 rounded border border-[#DCE7E0] font-mono tabular-nums text-right"
                              />
                              <input
                                type="number"
                                step="0.5"
                                value={rule.y}
                                title="ΔY em mm"
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 0;
                                  updatePiece(selectedPiece.id, (p) => ({
                                    ...p,
                                    nodes: p.nodes.map((n) =>
                                      n.id === node.id
                                        ? {
                                            ...n,
                                            gradeRules: {
                                              ...(n.gradeRules || {}),
                                              [editGradeSize]: { x: rule.x, y: val },
                                            },
                                          }
                                        : n
                                    ),
                                  }));
                                }}
                                className="col-span-5 px-1.5 py-1 rounded border border-[#DCE7E0] font-mono tabular-nums text-right"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB: FABRIC & ELASTICITY */}
                {inspectorTab === 'fabric' && (
                  <div className="space-y-3.5">
                    <label className="block space-y-1">
                      <span className="text-[#3F5A4C] font-medium">Tipo de tecido</span>
                      <input
                        value={selectedPiece.fabric.type}
                        onChange={(e) =>
                          updatePiece(
                            selectedPiece.id,
                            (p) => ({ ...p, fabric: { ...p.fabric, type: e.target.value } }),
                            false
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE7E0]"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[#3F5A4C] font-medium">Elasticidade do tecido</span>
                      <select
                        value={selectedPiece.fabric.elasticity}
                        onChange={(e) =>
                          updatePiece(selectedPiece.id, (p) => ({
                            ...p,
                            fabric: { ...p.fabric, elasticity: e.target.value as ElasticityMode },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE7E0] bg-white"
                      >
                        <option value="none">Sem elasticidade (plano)</option>
                        <option value="horizontal">Horizontal (largura)</option>
                        <option value="vertical">Vertical (altura)</option>
                        <option value="four_way">4 vias (bi-elástico)</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-[#3F5A4C]">
                        <span>Percentual de elasticidade</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {selectedPiece.fabric.stretchPercent}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={60}
                        step={1}
                        value={selectedPiece.fabric.stretchPercent}
                        onChange={(e) =>
                          updatePiece(
                            selectedPiece.id,
                            (p) => ({
                              ...p,
                              fabric: { ...p.fabric, stretchPercent: Number(e.target.value) },
                            }),
                            false
                          )
                        }
                        className="w-full accent-[#143326]"
                      />
                    </label>

                    <button
                      disabled={
                        selectedPiece.fabric.elasticity === 'none' ||
                        selectedPiece.fabric.stretchPercent <= 0
                      }
                      onClick={() =>
                        updatePiece(selectedPiece.id, (p) =>
                          applyElasticityReduction(
                            p,
                            p.fabric.elasticity,
                            p.fabric.stretchPercent
                          )
                        )
                      }
                      className="w-full py-2 px-3 rounded-lg bg-[#143326] text-white font-semibold hover:bg-[#1B4332] disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Aplicar redução por elasticidade
                    </button>
                    <p className="text-[11px] text-[#668374] leading-relaxed">
                      Calcula automaticamente o fator de vestibilidade negativa a partir do percentual informado
                      e preserva o histórico para desfazer.
                    </p>

                    <label className="block space-y-1 pt-2 border-t border-[#EBF2EE]">
                      <span className="text-[#3F5A4C] font-medium">Observações de corte e costura</span>
                      <textarea
                        rows={4}
                        value={selectedPiece.fabric.notes}
                        onChange={(e) =>
                          updatePiece(
                            selectedPiece.id,
                            (p) => ({ ...p, fabric: { ...p.fabric, notes: e.target.value } }),
                            false
                          )
                        }
                        className="w-full px-2.5 py-2 rounded-lg border border-[#DCE7E0] resize-none"
                        placeholder="Ex.: aplicar viés elástico com tensão média..."
                      />
                    </label>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
