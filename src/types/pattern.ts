export type PlanTier = 'free' | 'pro' | 'enterprise';

export type PatternCategory =
  | 'calcinha_tradicional'
  | 'calcinha_fio_dental'
  | 'calcinha_cintura_alta'
  | 'calcinha_calecon'
  | 'calcinha_infantil'
  | 'sutia'
  | 'top'
  | 'bralette'
  | 'body'
  | 'corset'
  | 'short_doll'
  | 'pijama'
  | 'base_geral';

export const CATEGORY_LABELS: Record<PatternCategory, string> = {
  calcinha_tradicional: 'Calcinha tradicional',
  calcinha_fio_dental: 'Calcinha fio dental',
  calcinha_cintura_alta: 'Calcinha cintura alta',
  calcinha_calecon: 'Calcinha caleçon',
  calcinha_infantil: 'Calcinha infantil',
  sutia: 'Sutiã',
  top: 'Top',
  bralette: 'Bralette',
  body: 'Body',
  corset: 'Corset',
  short_doll: 'Short doll',
  pijama: 'Pijama',
  base_geral: 'Base / Geral',
};

export type SizeCode = 'PP' | 'P' | 'M' | 'G' | 'GG' | 'XG' | string;

export const STANDARD_SIZES: SizeCode[] = ['PP', 'P', 'M', 'G', 'GG', 'XG'];

export const SIZE_COLORS: Record<string, string> = {
  PP: '#2563EB',
  P: '#0D9488',
  M: '#143326',
  G: '#B89246',
  GG: '#C2410C',
  XG: '#9F1239',
};

export interface Point2D {
  x: number;
  y: number;
}

export interface VectorNode {
  id: string;
  x: number; // mm relative to piece origin
  y: number; // mm relative to piece origin
  handleIn?: Point2D; // absolute relative to piece origin
  handleOut?: Point2D; // absolute relative to piece origin
  type: 'corner' | 'smooth' | 'symmetric';
  gradeRules?: Record<string, Point2D>; // dx, dy in mm per size
}

export interface PatternNotch {
  id: string;
  edgeIndex: number; // segment index from node[edgeIndex] -> node[(edgeIndex+1)%n]
  t: number; // 0..1 along segment
  kind: 'v' | 'slit' | 'double';
  depthMm: number;
  label?: string;
}

export interface InternalLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'grainline' | 'fold' | 'dart' | 'elastic' | 'stitch';
  label?: string;
}

export type ElasticityMode = 'none' | 'horizontal' | 'vertical' | 'four_way';

export interface FabricMetadata {
  type: string;
  elasticity: ElasticityMode;
  stretchPercent: number; // 0..100
  notes: string;
}

export interface PatternPiece {
  id: string;
  name: string;
  category: PatternCategory;
  sizeLabel: SizeCode;
  cutQuantity: number;
  onFold: boolean;
  grainAngleDeg: number;
  fabric: FabricMetadata;
  nodes: VectorNode[];
  closed: boolean;
  x: number; // mm offset on workspace
  y: number; // mm offset on workspace
  rotationDeg: number;
  flipX: boolean;
  flipY: boolean;
  defaultSeamMm: number;
  customEdgeSeams: Record<number, number>; // edgeIndex -> mm
  notches: PatternNotch[];
  internalLines: InternalLine[];
  color: string;
  visible: boolean;
  locked: boolean;
}

export interface PatternProjectRecord {
  id: string;
  ownerId: string;
  name: string;
  category: PatternCategory;
  sizeLabel: SizeCode;
  notes: string;
  pieceCount: number;
  versionNumber: number;
  thumbnailSvg: string;
  pieces: PatternPiece[];
  gradingSizes: SizeCode[];
  createdAt?: string;
  updatedAt?: string;
}

export interface PatternVersionRecord {
  id: string;
  projectId: string;
  ownerId: string;
  versionNumber: number;
  label: string;
  pieces: PatternPiece[];
  createdAt?: string;
}

export interface MeasurementRow {
  size: SizeCode;
  busto: number;
  torax: number;
  cintura: number;
  quadril: number;
  gancho: number;
  alturaCorpo: number;
}

export interface MeasurementTableRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  unit: 'cm' | 'mm';
  rows: MeasurementRow[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ImageQualityReport {
  width: number;
  height: number;
  sharpnessScore: number; // Laplacian variance
  contrastRange: number; // 0..255
  brightnessMean: number; // 0..255
  glareRatio: number; // 0..1
  shadowRatio: number; // 0..1
  isReliable: boolean;
  warnings: string[];
}

export interface AIAnalysisResult {
  summary: string;
  detectedPieces: {
    suggestedName: string;
    suggestedCategory: PatternCategory;
    description: string;
    confidence: 'alta' | 'media' | 'baixa';
  }[];
  curves: {
    region: string;
    observation: string;
  }[];
  markingsAndNotches: {
    type: string;
    location: string;
    suggestion: string;
  }[];
  internalLines: string[];
  contourFlaws: {
    issue: string;
    severity: 'leve' | 'moderada' | 'alta';
    correctionSuggestion: string;
  }[];
  hasVisibleReference: boolean;
  measurementsWarning: string;
}

export type AppView =
  | 'home'
  | 'scan'
  | 'editor'
  | 'library'
  | 'lingerie'
  | 'measurements'
  | 'export'
  | 'plans';

export type EditorTool =
  | 'select'
  | 'pan'
  | 'node'
  | 'line'
  | 'bezier'
  | 'notch';
