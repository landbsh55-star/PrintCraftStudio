export type ShapeKind =
  | 'box'
  | 'roundedBox'
  | 'chamferBox'
  | 'filletBlock'
  | 'cylinder'
  | 'halfCylinder'
  | 'tube'
  | 'cone'
  | 'pyramid'
  | 'sphere'
  | 'diamond'
  | 'torus'
  | 'wedge'
  | 'polygon'
  | 'cradle'
  | 'curvedElbow'
  | 'slot'
  | 'arch'
  | 'curvedHandle'
  | 'curvedWall'
  | 'taperAdapter'
  | 'ribBrace'
  | 'lStrip'
  | 'uChannel'
  | 'cableComb'
  | 'jHook'
  | 'displayStand'
  | 'openBin'
  | 'roundCup'
  | 'screwHole'
  | 'keyholeSlot'
  | 'hexNut'
  | 'washer'
  | 'mountingTab'
  | 'tSlotRail'
  | 'gear'
  | 'knurledKnob'
  | 'hingeLeaf'
  | 'dovetail'
  | 'snapClip'
  | 'pin'
  | 'text'
  | 'star'
  | 'heart'
  | 'arrow'
  | 'cross'
  | 'hexGrid'
  | 'sketch'
  | 'customMesh';

export type FitTolerance = 'tight' | 'snug' | 'loose';

export const FIT_CLEARANCE_MM: Record<FitTolerance, number> = {
  tight: 0.15,
  snug: 0.25,
  loose: 0.4,
};

export type StrengthMode = 'fast' | 'balanced' | 'durable';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface SketchNode {
  x: number;
  y: number;
  /** Perpendicular bulge in mm at midpoint of edge i -> (i+1)%N; 0 or omitted = straight edge */
  curveBulge?: number;
}

export type SketchHoleKind = 'circle' | 'slot' | 'rect' | 'polygon';

export interface SketchHole {
  id: string;
  kind: SketchHoleKind;
  x: number;
  y: number;
  diameter?: number;
  screwSize?: 'M2' | 'M2.5' | 'M3' | 'M4' | 'M5' | 'M6' | 'M8';
  width?: number;
  height?: number;
  rotationDeg?: number;
  cornerRadius?: number;
  points?: Point2D[];
}

export type Sketch3DMode = 'solid' | 'wall' | 'revolve';

export interface SketchDataV2 {
  nodes: SketchNode[];
  holes: SketchHole[];
  mirrorX?: boolean;
  /** 3D conversion mode: Solid Extrude (default), Hollow Wall Extrude, or Spin 360° Revolve */
  mode?: Sketch3DMode;
  /** Wall thickness (mm) when mode === 'wall' */
  wallThickness?: number;
}

export interface GeneratorMeta {
  kind: 'boxLid' | 'organizer' | 'holder' | 'electronics';
  groupId: string;
  role: 'primary' | 'lid';
  config: Record<string, any>;
}

export interface CustomMeshData {
  /** Flat Float32 vertices [x0,y0,z0, ...] stored as plain number[] for JSON serialization */
  vertProperties: number[];
  /** Flat triangle indices [i0,i1,i2, ...] */
  triVerts: number[];
}

export interface ShapeParams {
  // Common dimensions (mm)
  width?: number;
  depth?: number;
  height?: number;
  radius?: number;
  diameter?: number;
  innerDiameter?: number;
  topDiameter?: number;
  bottomDiameter?: number;
  wallThickness?: number;
  cornerRadius?: number;
  bevel?: number;
  segments?: number;
  sides?: number;
  halfDome?: boolean;

  // Curved & contoured params
  arcAngle?: number;
  bendRadius?: number;
  hollow?: boolean;

  // Mechanical parts
  screwSize?: 'M2' | 'M2.5' | 'M3' | 'M4' | 'M5' | 'M6' | 'M8';
  headStyle?: 'straight' | 'countersunk' | 'counterbore';
  tolerance?: FitTolerance;
  teeth?: number;
  moduleSize?: number;
  boreDiameter?: number;
  holeDiameter?: number;
  slotLength?: number;
  neckRatio?: number;
  lipSize?: number;
  chamferTip?: boolean;

  // Star / knob / comb / grid
  points?: number;
  slotCount?: number;
  slotWidth?: number;
  tiltAngle?: number;
  cellSize?: number;

  // Text
  text?: string;
  fontSize?: number;
  bold?: boolean;

  // 2D Sketch / SVG polygons (array of closed contours)
  polygons?: Point2D[][];
  sketchRoundness?: number;
  sketchData?: SketchDataV2;

  // Baked boolean / imported STL / hollow / split mesh
  meshData?: CustomMeshData;

  // Optional metadata allowing Quick-Start Builder parts to be re-edited later
  generatorMeta?: GeneratorMeta;
}

export interface SceneObject {
  id: string;
  name: string;
  kind: ShapeKind;
  isHole: boolean;
  color: string;
  visible: boolean;
  locked: boolean;
  /** Position in mm (center X, center Y, bottom Z = 0 sits flat on print bed) */
  position: Vec3;
  /** Euler rotation in degrees */
  rotation: Vec3;
  /** Non-uniform scale multiplier (1 = 100%) */
  scale: Vec3;
  params: ShapeParams;
}

export interface PrinterPreset {
  id: string;
  name: string;
  bedX: number;
  bedY: number;
  bedZ: number;
  note: string;
}

export const PRINTER_PRESETS: PrinterPreset[] = [
  {
    id: 'bambu-a1-mini',
    name: 'Bambu Lab A1 Mini',
    bedX: 180,
    bedY: 180,
    bedZ: 180,
    note: '180 × 180 × 180 mm',
  },
  {
    id: 'bambu-a1-p1-x1',
    name: 'Bambu Lab A1 / P1S / X1C',
    bedX: 256,
    bedY: 256,
    bedZ: 256,
    note: '256 × 256 × 256 mm',
  },
  {
    id: 'ender3',
    name: 'Creality Ender 3 / V3',
    bedX: 220,
    bedY: 220,
    bedZ: 250,
    note: '220 × 220 × 250 mm',
  },
  {
    id: 'prusa-mk4',
    name: 'Prusa MK4 / Core One',
    bedX: 250,
    bedY: 210,
    bedZ: 220,
    note: '250 × 210 × 220 mm',
  },
  {
    id: 'custom',
    name: 'Custom Printer',
    bedX: 200,
    bedY: 200,
    bedZ: 200,
    note: 'Custom size',
  },
];

export interface ObjectMetrics {
  id: string;
  min: Vec3;
  max: Vec3;
  size: Vec3;
  volumeMm3: number;
  surfaceAreaMm2: number;
  triangleCount: number;
  isManifold: boolean;
  /** Percentage (0..100) of total surface area with steep unsupported overhang (>50° above bed) */
  overhangAreaPct?: number;
}

export interface PrintabilityIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  title: string;
  detail: string;
  objectId?: string;
  fixAction?: 'dropToBed' | 'centerOnBed' | 'splitObject';
}

export interface PrintabilityReport {
  fitsBed: boolean;
  allOnBed: boolean;
  totalVolumeCm3: number;
  estimatedGrams: number;
  estimatedMinutes: number;
  boundingSize: Vec3;
  issues: PrintabilityIssue[];
}

export interface ProjectFileV1 {
  format: 'printcraft-project';
  version: 1;
  name: string;
  printerId: string;
  customBed?: Vec3;
  strengthMode: StrengthMode;
  objects: SceneObject[];
}

export const OBJECT_COLORS = [
  '#38bdf8', // Sky Blue
  '#22c55e', // Emerald
  '#f59e0b', // Amber
  '#a855f7', // Purple
  '#ec4899', // Pink
  '#14b8a6', // Teal
  '#f97316', // Orange
  '#64748b', // Slate
  '#e2e8f0', // Light Gray
  '#ef4444', // Red
];
