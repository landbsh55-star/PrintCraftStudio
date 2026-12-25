import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Circle,
  Copy,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Hand,
  Image as ImageIcon,
  Maximize2,
  MousePointer2,
  PencilRuler,
  Plus,
  Redo2,
  Ruler,
  Spline,
  Square,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  FIT_CLEARANCE_MM,
  type Point2D,
  type SceneObject,
  type ShapeParams,
  type Sketch3DMode,
  type SketchDataV2,
  type SketchHole,
  type SketchHoleKind,
  type SketchNode,
} from '../../types/scene';
import { SCREW_SPECS } from '../../engine/shapeCatalog';
import {
  SKETCH_PRESETS,
  buildHolePolygon,
  buildSketchOuterPolygon,
  computePointsBounds,
  extractRightHalfForMirror,
  finalizeSketchForScene,
  getEdgeCurvePoints,
  polygonToSvgPath,
  resolveSketchNodes,
  sketchDataFromLegacyPolygons,
  validateSketch,
} from '../../engine/sketchGeometry';

interface SketchModalProps {
  onClose: () => void;
  onCreate: (obj: SceneObject) => void;
  /** When set, opens in Edit mode for an existing sketch object */
  initialObject?: SceneObject | null;
  onUpdate?: (id: string, name: string, paramsPatch: Partial<ShapeParams>) => void;
  printerBed?: { x: number; y: number };
}

type StudioTab = 'outline' | 'holes' | 'photo';
type CanvasTool = 'draw' | 'insert' | 'pan' | 'movePhoto';
type ScrewKey = NonNullable<SketchHole['screwSize']>;

interface TracePhotoState {
  dataUrl: string;
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  widthMm: number;
  offsetX: number;
  offsetY: number;
  rotationDeg: number;
  opacity: number;
  visible: boolean;
  calibrated: boolean;
}

type DragState =
  | { kind: 'vertex'; index: number; moved: boolean }
  | { kind: 'curve'; index: number; moved: boolean }
  | { kind: 'hole'; holeId: string; startMm: Point2D; origHole: SketchHole; moved: boolean }
  | { kind: 'pan'; startClient: Point2D; origCenter: Point2D; moved: boolean }
  | { kind: 'photo'; startMm: Point2D; origOffset: Point2D; moved: boolean };

const SVG_SIZE = 600;
const SCREW_SIZES: ScrewKey[] = ['M2', 'M2.5', 'M3', 'M4', 'M5', 'M6', 'M8'];

function cloneSketch(d: SketchDataV2): SketchDataV2 {
  return JSON.parse(JSON.stringify(d));
}

function makeHoleId(): string {
  return `hole_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function snapCoord(v: number, step: number): number {
  if (step <= 0) return Number(v.toFixed(2));
  return Number((Math.round(v / step) * step).toFixed(2));
}

function applyOrthoLock(pt: Point2D, anchor: Point2D, step: number): Point2D {
  const dx = pt.x - anchor.x;
  const dy = pt.y - anchor.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.1) return pt;
  const angle = Math.atan2(dy, dx);
  const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  const nx = anchor.x + Math.cos(snappedAngle) * len;
  const ny = anchor.y + Math.sin(snappedAngle) * len;
  return { x: snapCoord(nx, step), y: snapCoord(ny, step) };
}

function initialStateFromProps(initialObject?: SceneObject | null): {
  sketch: SketchDataV2;
  name: string;
  height: number;
  roundness: number;
} {
  if (initialObject) {
    const p = initialObject.params;
    const sketch = p.sketchData
      ? cloneSketch(p.sketchData)
      : sketchDataFromLegacyPolygons(p.polygons);
    return {
      sketch,
      name: initialObject.name || 'Custom Sketch',
      height: p.height ?? 14,
      roundness: p.sketchRoundness ?? 0,
    };
  }
  const preset = SKETCH_PRESETS['Drill Saddle'];
  return {
    sketch: cloneSketch(preset.data),
    name: preset.label,
    height: preset.height,
    roundness: preset.roundness,
  };
}

export const SketchModal: React.FC<SketchModalProps> = ({
  onClose,
  onCreate,
  initialObject,
  onUpdate,
  printerBed = { x: 180, y: 180 },
}) => {
  const isEditing = Boolean(initialObject);
  const init = useMemo(() => initialStateFromProps(initialObject), [initialObject]);

  // Core sketch state + local undo/redo
  const [sketch, setSketch] = useState<SketchDataV2>(init.sketch);
  const [undoPast, setUndoPast] = useState<SketchDataV2[]>([]);
  const [undoFuture, setUndoFuture] = useState<SketchDataV2[]>([]);

  const [name, setName] = useState(init.name);
  const [height, setHeight] = useState(init.height);
  const [roundness, setRoundness] = useState(init.roundness);

  // UI & tools state
  const [tab, setTab] = useState<StudioTab>('outline');
  const [tool, setTool] = useState<CanvasTool>('draw');
  const [snapStep, setSnapStep] = useState<number>(2);
  const [showDimensions, setShowDimensions] = useState<boolean>(true);
  const [shiftDown, setShiftDown] = useState<boolean>(false);
  const [spaceDown, setSpaceDown] = useState<boolean>(false);

  // Selection state
  const [selectedVertexIdx, setSelectedVertexIdx] = useState<number | null>(null);
  const [selectedHoleId, setSelectedHoleId] = useState<string | null>(null);

  // Hole placement state
  const [newHoleKind, setNewHoleKind] = useState<SketchHoleKind>('circle');
  const [newHoleScrew, setNewHoleScrew] = useState<ScrewKey | 'custom'>('M4');
  const [newHoleDiameter, setNewHoleDiameter] = useState<number>(
    Number((SCREW_SPECS.M4.shaftD + FIT_CLEARANCE_MM.snug).toFixed(2))
  );
  const [newHoleWidth, setNewHoleWidth] = useState<number>(18);
  const [newHoleHeight, setNewHoleHeight] = useState<number>(6);
  const [newHoleCornerR, setNewHoleCornerR] = useState<number>(1.5);
  const [newHoleRotation, setNewHoleRotation] = useState<number>(0);
  const [draftPolyHole, setDraftPolyHole] = useState<Point2D[]>([]);

  // Photo trace & calibration state
  const [photo, setPhoto] = useState<TracePhotoState | null>(null);
  const [calibrating, setCalibrating] = useState<boolean>(false);
  const [calPoints, setCalPoints] = useState<Point2D[]>([]);
  const [calKnownMm, setCalKnownMm] = useState<number>(50);

  // Viewport zoom & pan
  const [viewCenter, setViewCenter] = useState<Point2D>({ x: 0, y: 0 });
  const [viewSpanMm, setViewSpanMm] = useState<number>(130);
  const [hoverMm, setHoverMm] = useState<Point2D | null>(null);
  const [hoverEdgeIdx, setHoverEdgeIdx] = useState<number | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef<boolean>(false);
  const preDragSnapshotRef = useRef<SketchDataV2 | null>(null);

  // Commit helper with undo history
  const commitSketch = useCallback((updater: (prev: SketchDataV2) => SketchDataV2) => {
    setSketch((prev) => {
      const next = updater(prev);
      setUndoPast((p) => [...p.slice(-49), cloneSketch(prev)]);
      setUndoFuture([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setUndoFuture((fut) => [cloneSketch(sketch), ...fut.slice(0, 49)]);
      setSketch(previous);
      setSelectedVertexIdx(null);
      return past.slice(0, -1);
    });
  }, [sketch]);

  const handleRedo = useCallback(() => {
    setUndoFuture((fut) => {
      if (fut.length === 0) return fut;
      const next = fut[0];
      setUndoPast((past) => [...past.slice(-49), cloneSketch(sketch)]);
      setSketch(next);
      setSelectedVertexIdx(null);
      return fut.slice(1);
    });
  }, [sketch]);

  // Fit view to current sketch on initial edit open
  const fitViewToSketch = useCallback(
    (targetSketch: SketchDataV2 = sketch) => {
      const outer = buildSketchOuterPolygon(targetSketch, roundness);
      const pts: Point2D[] =
        outer.length >= 3 ? outer : targetSketch.nodes.map((n) => ({ x: n.x, y: n.y }));
      if (pts.length === 0) {
        setViewCenter({ x: 0, y: 0 });
        setViewSpanMm(130);
        return;
      }
      const b = computePointsBounds(pts);
      const span = Math.max(40, Math.min(360, Math.max(b.width, b.height) * 1.45 + 16));
      setViewCenter({
        x: Number(((b.minX + b.maxX) / 2).toFixed(1)),
        y: Number(((b.minY + b.maxY) / 2).toFixed(1)),
      });
      setViewSpanMm(Math.round(span));
    },
    [sketch, roundness]
  );

  useEffect(() => {
    fitViewToSketch(init.sketch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coordinate converters using SVG's exact CTM
  const mmToSvg = useCallback(
    (pt: Point2D): { sx: number; sy: number } => ({
      sx: ((pt.x - viewCenter.x) / viewSpanMm + 0.5) * SVG_SIZE,
      sy: (0.5 - (pt.y - viewCenter.y) / viewSpanMm) * SVG_SIZE,
    }),
    [viewCenter, viewSpanMm]
  );

  const clientToRawMm = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const svg = svgRef.current;
      if (!svg) return { x: 0, y: 0 };
      const ctm = svg.getScreenCTM();
      if (!ctm) return { x: 0, y: 0 };
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      const x = viewCenter.x + (svgPt.x / SVG_SIZE - 0.5) * viewSpanMm;
      const y = viewCenter.y + (0.5 - svgPt.y / SVG_SIZE) * viewSpanMm;
      return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
    },
    [viewCenter, viewSpanMm]
  );

  const clientToSnappedMm = useCallback(
    (clientX: number, clientY: number, orthoAnchor?: Point2D | null, clampMirror = false): Point2D => {
      const raw = clientToRawMm(clientX, clientY);
      let pt: Point2D = { x: snapCoord(raw.x, snapStep), y: snapCoord(raw.y, snapStep) };
      if (shiftDown && orthoAnchor) {
        pt = applyOrthoLock(raw, orthoAnchor, snapStep);
      }
      if (clampMirror && (sketch.mirrorX || sketch.mode === 'revolve')) {
        pt = { x: Math.max(0, pt.x), y: pt.y };
      }
      return pt;
    },
    [clientToRawMm, snapStep, shiftDown, sketch.mirrorX]
  );

  // Non-passive wheel zoom toward cursor
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const before = clientToRawMm(e.clientX, e.clientY);
      const factor = e.deltaY > 0 ? 1.15 : 1 / 1.15;
      const nextSpan = Math.max(20, Math.min(420, viewSpanMm * factor));
      const ratio = nextSpan / viewSpanMm;
      setViewSpanMm(Number(nextSpan.toFixed(1)));
      setViewCenter({
        x: Number((before.x - (before.x - viewCenter.x) * ratio).toFixed(2)),
        y: Number((before.y - (before.y - viewCenter.y) * ratio).toFixed(2)),
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [clientToRawMm, viewCenter, viewSpanMm]);

  // Modal keyboard shortcuts (capture phase so App.tsx shortcuts never bleed through)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftDown(true);
      if (e.code === 'Space') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          setSpaceDown(true);
        }
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        handleUndo();
      } else if ((ctrl && e.key.toLowerCase() === 'y') || (ctrl && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        e.stopPropagation();
        handleRedo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        if (selectedHoleId) {
          const targetId = selectedHoleId;
          commitSketch((prev) => ({ ...prev, holes: prev.holes.filter((h) => h.id !== targetId) }));
          setSelectedHoleId(null);
        } else if (selectedVertexIdx !== null && sketch.nodes[selectedVertexIdx]) {
          const idx = selectedVertexIdx;
          commitSketch((prev) => ({ ...prev, nodes: prev.nodes.filter((_, i) => i !== idx) }));
          setSelectedVertexIdx(null);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (calibrating) {
          setCalibrating(false);
          setCalPoints([]);
        } else if (draftPolyHole.length > 0) {
          setDraftPolyHole([]);
        } else if (selectedVertexIdx !== null || selectedHoleId !== null) {
          setSelectedVertexIdx(null);
          setSelectedHoleId(null);
        } else {
          onClose();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftDown(false);
      if (e.code === 'Space') setSpaceDown(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [
    handleUndo,
    handleRedo,
    selectedHoleId,
    selectedVertexIdx,
    sketch.nodes,
    commitSketch,
    calibrating,
    draftPolyHole.length,
    onClose,
  ]);

  // Derived geometry for live preview
  const resolvedLoop = useMemo(
    () => resolveSketchNodes(sketch.nodes, sketch.mirrorX),
    [sketch.nodes, sketch.mirrorX]
  );

  const outerPolygon = useMemo(
    () => buildSketchOuterPolygon(sketch, roundness),
    [sketch, roundness]
  );

  const validation = useMemo(() => validateSketch(sketch, roundness), [sketch, roundness]);

  const holePolys = useMemo(
    () => sketch.holes.map((h) => ({ hole: h, pts: buildHolePolygon(h) })),
    [sketch.holes]
  );

  const outerSvgPath = useMemo(
    () => (outerPolygon.length >= 3 ? polygonToSvgPath(outerPolygon, mmToSvg) : ''),
    [outerPolygon, mmToSvg]
  );

  const holeSvgPaths = useMemo(
    () =>
      holePolys
        .filter((x) => x.pts.length >= 3)
        .map((x) => polygonToSvgPath(x.pts, mmToSvg)),
    [holePolys, mmToSvg]
  );

  // Editable edges (when mirrorX is ON, user edits the open chain 0..n-2; when OFF, closed loop 0..n-1)
  const editableEdgeCount = sketch.mirrorX
    ? Math.max(0, sketch.nodes.length - 1)
    : sketch.nodes.length >= 3
      ? sketch.nodes.length
      : Math.max(0, sketch.nodes.length - 1);

  const editableEdges = useMemo(() => {
    const out: {
      index: number;
      a: SketchNode;
      b: SketchNode;
      bulge: number;
      mid: Point2D;
      handle: Point2D;
      control: Point2D;
      len: number;
    }[] = [];
    const n = sketch.nodes.length;
    for (let i = 0; i < editableEdgeCount; i++) {
      const a = sketch.nodes[i];
      const b = sketch.nodes[(i + 1) % n];
      const bulge = a.curveBulge ?? 0;
      const geo = getEdgeCurvePoints(a, b, bulge);
      out.push({ index: i, a, b, bulge, ...geo });
    }
    return out;
  }, [sketch.nodes, editableEdgeCount]);

  // Adaptive grid spacing
  const gridStepMm = viewSpanMm <= 45 ? 5 : viewSpanMm <= 160 ? 10 : 20;
  const gridLines = useMemo(() => {
    const minX = Math.floor((viewCenter.x - viewSpanMm / 2) / gridStepMm) * gridStepMm;
    const maxX = Math.ceil((viewCenter.x + viewSpanMm / 2) / gridStepMm) * gridStepMm;
    const minY = Math.floor((viewCenter.y - viewSpanMm / 2) / gridStepMm) * gridStepMm;
    const maxY = Math.ceil((viewCenter.y + viewSpanMm / 2) / gridStepMm) * gridStepMm;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let x = minX; x <= maxX; x += gridStepMm) xs.push(x);
    for (let y = minY; y <= maxY; y += gridStepMm) ys.push(y);
    return { xs, ys };
  }, [viewCenter, viewSpanMm, gridStepMm]);

  const sketchMode: Sketch3DMode = sketch.mode ?? 'solid';
  const isRightSideOnly = Boolean(sketch.mirrorX || sketchMode === 'revolve');

  const handleSet3DMode = (nextMode: Sketch3DMode) => {
    commitSketch((prev) => {
      if (nextMode === 'revolve') {
        const rightNodes = prev.nodes.every((n) => n.x >= -0.05)
          ? prev.nodes.map((n) => ({ ...n, x: Math.max(0, n.x) }))
          : extractRightHalfForMirror(prev.nodes);
        return {
          ...prev,
          nodes: rightNodes,
          mirrorX: false,
          mode: 'revolve',
        };
      }
      return {
        ...prev,
        mode: nextMode,
        ...(nextMode === 'wall' && !prev.wallThickness ? { wallThickness: 3 } : {}),
      };
    });
    setSelectedVertexIdx(null);
  };

  // Helper to toggle Mirror X smoothly without losing geometry
  const handleToggleMirrorX = () => {
    if (sketchMode === 'revolve') return;
    commitSketch((prev) => {
      if (prev.mirrorX) {
        // Turn OFF: bake full mirrored outline into independent editable nodes
        const baked = resolveSketchNodes(prev.nodes, true);
        return { ...prev, nodes: baked, mirrorX: false };
      } else {
        // Turn ON: cleanly extract right half (X >= 0)
        const half = extractRightHalfForMirror(prev.nodes);
        return { ...prev, nodes: half, mirrorX: true };
      }
    });
    setSelectedVertexIdx(null);
  };

  // Insert a vertex on edge `edgeIndex` at point `pt`
  const insertVertexOnEdge = (edgeIndex: number, pt?: Point2D) => {
    const n = sketch.nodes.length;
    if (edgeIndex < 0 || edgeIndex >= n) return;
    const a = sketch.nodes[edgeIndex];
    const b = sketch.nodes[(edgeIndex + 1) % n];
    const insertPt = pt ?? {
      x: Number(((a.x + b.x) / 2).toFixed(2)),
      y: Number(((a.y + b.y) / 2).toFixed(2)),
    };
    const safePt: SketchNode = {
      x: sketch.mirrorX ? Math.max(0, insertPt.x) : insertPt.x,
      y: insertPt.y,
    };
    commitSketch((prev) => {
      const nextNodes = [...prev.nodes];
      // Clear bulge on the split parent edge so split stays clean
      nextNodes[edgeIndex] = { x: nextNodes[edgeIndex].x, y: nextNodes[edgeIndex].y };
      nextNodes.splice(edgeIndex + 1, 0, safePt);
      return { ...prev, nodes: nextNodes };
    });
    setSelectedVertexIdx(edgeIndex + 1);
  };

  // Create a new SketchHole at (x, y)
  const createHoleAt = (x: number, y: number) => {
    const id = makeHoleId();
    let hole: SketchHole;
    if (newHoleKind === 'circle') {
      hole = {
        id,
        kind: 'circle',
        x,
        y,
        diameter: Math.max(0.8, newHoleDiameter),
        ...(newHoleScrew !== 'custom' ? { screwSize: newHoleScrew } : {}),
      };
    } else if (newHoleKind === 'slot') {
      hole = {
        id,
        kind: 'slot',
        x,
        y,
        width: Math.max(2, newHoleWidth),
        height: Math.max(1, newHoleHeight),
        rotationDeg: newHoleRotation,
      };
    } else {
      hole = {
        id,
        kind: 'rect',
        x,
        y,
        width: Math.max(2, newHoleWidth),
        height: Math.max(2, newHoleHeight),
        cornerRadius: Math.max(0, newHoleCornerR),
        rotationDeg: newHoleRotation,
      };
    }
    commitSketch((prev) => ({ ...prev, holes: [...prev.holes, hole] }));
    setSelectedHoleId(id);
    setSelectedVertexIdx(null);
  };

  const finishDraftPolyHole = () => {
    if (draftPolyHole.length < 3) return;
    const b = computePointsBounds(draftPolyHole);
    const id = makeHoleId();
    const hole: SketchHole = {
      id,
      kind: 'polygon',
      x: Number(((b.minX + b.maxX) / 2).toFixed(2)),
      y: Number(((b.minY + b.maxY) / 2).toFixed(2)),
      points: draftPolyHole.map((p) => ({ x: p.x, y: p.y })),
    };
    commitSketch((prev) => ({ ...prev, holes: [...prev.holes, hole] }));
    setDraftPolyHole([]);
    setSelectedHoleId(id);
  };

  // Photo upload handler
  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const img = new Image();
      img.onload = () => {
        setPhoto({
          dataUrl,
          name: file.name,
          naturalWidth: img.naturalWidth || 1000,
          naturalHeight: img.naturalHeight || 1000,
          widthMm: 100,
          offsetX: 0,
          offsetY: 0,
          rotationDeg: 0,
          opacity: 0.48,
          visible: true,
          calibrated: false,
        });
        setCalibrating(false);
        setCalPoints([]);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Apply 2-click ruler calibration
  const calMeasuredMm =
    calPoints.length === 2
      ? Math.hypot(calPoints[1].x - calPoints[0].x, calPoints[1].y - calPoints[0].y)
      : 0;

  const applyPhotoCalibration = () => {
    if (!photo || calPoints.length !== 2 || calMeasuredMm < 0.2 || calKnownMm <= 0) return;
    const factor = calKnownMm / calMeasuredMm;
    const midX = (calPoints[0].x + calPoints[1].x) / 2;
    const midY = (calPoints[0].y + calPoints[1].y) / 2;
    setPhoto((prev) =>
      prev
        ? {
            ...prev,
            widthMm: Number(Math.max(5, Math.min(800, prev.widthMm * factor)).toFixed(2)),
            offsetX: Number((midX + (prev.offsetX - midX) * factor).toFixed(2)),
            offsetY: Number((midY + (prev.offsetY - midY) * factor).toFixed(2)),
            calibrated: true,
          }
        : null
    );
    setCalibrating(false);
    setCalPoints([]);
  };

  // Pointer handlers on SVG canvas
  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // Middle-click OR Space+drag OR Pan tool -> pan canvas
    if (e.button === 1 || spaceDown || tool === 'pan') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        kind: 'pan',
        startClient: { x: e.clientX, y: e.clientY },
        origCenter: { ...viewCenter },
        moved: false,
      };
      return;
    }

    if (e.button === 0 && tool === 'movePhoto' && photo) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        kind: 'photo',
        startMm: clientToRawMm(e.clientX, e.clientY),
        origOffset: { x: photo.offsetX, y: photo.offsetY },
        moved: false,
      };
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const anchor =
      tab === 'outline' && sketch.nodes.length > 0
        ? sketch.nodes[sketch.nodes.length - 1]
        : tab === 'holes' && newHoleKind === 'polygon' && draftPolyHole.length > 0
          ? draftPolyHole[draftPolyHole.length - 1]
          : null;

    const snapped = calibrating
      ? clientToRawMm(e.clientX, e.clientY)
      : clientToSnappedMm(e.clientX, e.clientY, anchor, tab === 'outline' && tool === 'draw');
    setHoverMm(snapped);

    const drag = dragRef.current;
    if (!drag) return;

    if (drag.kind === 'pan') {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const dxPx = e.clientX - drag.startClient.x;
      const dyPx = e.clientY - drag.startClient.y;
      if (Math.hypot(dxPx, dyPx) > 2) drag.moved = true;
      const mmPerPx = viewSpanMm / Math.max(1, rect.width);
      setViewCenter({
        x: Number((drag.origCenter.x - dxPx * mmPerPx).toFixed(2)),
        y: Number((drag.origCenter.y + dyPx * mmPerPx).toFixed(2)),
      });
      return;
    }

    if (drag.kind === 'photo' && photo) {
      const cur = clientToRawMm(e.clientX, e.clientY);
      const dx = cur.x - drag.startMm.x;
      const dy = cur.y - drag.startMm.y;
      if (Math.hypot(dx, dy) > 0.2) drag.moved = true;
      setPhoto((prev) =>
        prev
          ? {
              ...prev,
              offsetX: Number((drag.origOffset.x + dx).toFixed(2)),
              offsetY: Number((drag.origOffset.y + dy).toFixed(2)),
            }
          : null
      );
      return;
    }

    if (drag.kind === 'vertex') {
      const prevNeighbor =
        drag.index > 0 ? sketch.nodes[drag.index - 1] : sketch.nodes[sketch.nodes.length - 1];
      const pt = clientToSnappedMm(e.clientX, e.clientY, prevNeighbor, true);
      drag.moved = true;
      setSketch((prev) => {
        const nextNodes = [...prev.nodes];
        if (!nextNodes[drag.index]) return prev;
        nextNodes[drag.index] = { ...nextNodes[drag.index], x: pt.x, y: pt.y };
        return { ...prev, nodes: nextNodes };
      });
      return;
    }

    if (drag.kind === 'curve') {
      const n = sketch.nodes.length;
      const a = sketch.nodes[drag.index];
      const b = sketch.nodes[(drag.index + 1) % n];
      if (!a || !b) return;
      const cur = clientToRawMm(e.clientX, e.clientY);
      const { mid, nx, ny, len } = getEdgeCurvePoints(a, b, 0);
      if (len < 0.2) return;
      let bulge = (cur.x - mid.x) * nx + (cur.y - mid.y) * ny;
      bulge = Math.max(-len * 1.2, Math.min(len * 1.2, bulge));
      // Magnetic snap to straight edge near 0
      bulge = Math.abs(bulge) < 0.8 ? 0 : Number((Math.round(bulge * 2) / 2).toFixed(1));
      drag.moved = true;
      setSketch((prev) => {
        const nextNodes = [...prev.nodes];
        if (!nextNodes[drag.index]) return prev;
        nextNodes[drag.index] = {
          ...nextNodes[drag.index],
          curveBulge: bulge === 0 ? undefined : bulge,
        };
        return { ...prev, nodes: nextNodes };
      });
      return;
    }

    if (drag.kind === 'hole') {
      const cur = clientToRawMm(e.clientX, e.clientY);
      const dx = cur.x - drag.startMm.x;
      const dy = cur.y - drag.startMm.y;
      if (Math.hypot(dx, dy) > 0.15) drag.moved = true;
      const nx = snapCoord(drag.origHole.x + dx, snapStep);
      const ny = snapCoord(drag.origHole.y + dy, snapStep);
      const actualDx = nx - drag.origHole.x;
      const actualDy = ny - drag.origHole.y;
      setSketch((prev) => ({
        ...prev,
        holes: prev.holes.map((h) => {
          if (h.id !== drag.holeId) return h;
          return {
            ...h,
            x: nx,
            y: ny,
            ...(drag.origHole.points
              ? {
                  points: drag.origHole.points.map((p) => ({
                    x: Number((p.x + actualDx).toFixed(2)),
                    y: Number((p.y + actualDy).toFixed(2)),
                  })),
                }
              : {}),
          };
        }),
      }));
    }
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.moved) {
      suppressClickRef.current = true;
      if (
        (drag.kind === 'vertex' || drag.kind === 'curve' || drag.kind === 'hole') &&
        preDragSnapshotRef.current
      ) {
        const snap = preDragSnapshotRef.current;
        setUndoPast((p) => [...p.slice(-49), snap]);
        setUndoFuture([]);
      }
    }
    preDragSnapshotRef.current = null;
    dragRef.current = null;
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (spaceDown || tool === 'pan' || tool === 'movePhoto') return;

    // 2-Click Photo Ruler Calibration
    if (calibrating && photo) {
      const rawPt = clientToRawMm(e.clientX, e.clientY);
      setCalPoints((prev) => (prev.length >= 2 ? [rawPt] : [...prev, rawPt]));
      return;
    }

    // Holes tab: place hole or append polygon hole vertex
    if (tab === 'holes') {
      const anchor = newHoleKind === 'polygon' && draftPolyHole.length > 0 ? draftPolyHole[draftPolyHole.length - 1] : null;
      const pt = clientToSnappedMm(e.clientX, e.clientY, anchor, false);
      if (newHoleKind === 'polygon') {
        setDraftPolyHole((prev) => [...prev, pt]);
      } else {
        createHoleAt(pt.x, pt.y);
      }
      return;
    }

    // Outline tab: append vertex in Draw mode
    if (tab === 'outline' && tool === 'draw') {
      const anchor = sketch.nodes.length > 0 ? sketch.nodes[sketch.nodes.length - 1] : null;
      const pt = clientToSnappedMm(e.clientX, e.clientY, anchor, true);
      // Avoid accidental double-click duplicate
      if (anchor && Math.hypot(pt.x - anchor.x, pt.y - anchor.y) < 0.1) return;
      commitSketch((prev) => ({
        ...prev,
        nodes: [...prev.nodes, { x: pt.x, y: pt.y }],
      }));
      setSelectedVertexIdx(sketch.nodes.length);
      setSelectedHoleId(null);
    }
  };

  // Start dragging a vertex
  const startVertexDrag = (e: React.PointerEvent, index: number) => {
    e.stopPropagation();
    if (e.button === 2) return;
    if (spaceDown || tool === 'pan' || tool === 'movePhoto' || calibrating) return;
    setSelectedVertexIdx(index);
    setSelectedHoleId(null);
    setTab('outline');
    preDragSnapshotRef.current = cloneSketch(sketch);
    dragRef.current = { kind: 'vertex', index, moved: false };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  // Start dragging a curve bulge handle
  const startCurveDrag = (e: React.PointerEvent, index: number) => {
    e.stopPropagation();
    if (spaceDown || tool === 'pan' || tool === 'movePhoto' || calibrating) return;
    setSelectedVertexIdx(index);
    setSelectedHoleId(null);
    preDragSnapshotRef.current = cloneSketch(sketch);
    dragRef.current = { kind: 'curve', index, moved: false };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  // Start dragging a hole center handle
  const startHoleDrag = (e: React.PointerEvent, hole: SketchHole) => {
    e.stopPropagation();
    if (spaceDown || tool === 'pan' || tool === 'movePhoto' || calibrating) return;
    setSelectedHoleId(hole.id);
    setSelectedVertexIdx(null);
    setTab('holes');
    preDragSnapshotRef.current = cloneSketch(sketch);
    dragRef.current = {
      kind: 'hole',
      holeId: hole.id,
      startMm: clientToRawMm(e.clientX, e.clientY),
      origHole: JSON.parse(JSON.stringify(hole)),
      moved: false,
    };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  // Update selected hole helper
  const updateSelectedHole = (patch: Partial<SketchHole>) => {
    if (!selectedHoleId) return;
    commitSketch((prev) => ({
      ...prev,
      holes: prev.holes.map((h) => (h.id === selectedHoleId ? { ...h, ...patch } : h)),
    }));
  };

  const mirrorSelectedHoleAcrossX = () => {
    if (!selectedHoleId) return;
    const orig = sketch.holes.find((h) => h.id === selectedHoleId);
    if (!orig) return;
    if (Math.abs(orig.x) < 0.05 && orig.kind !== 'polygon') return;
    const copy: SketchHole = {
      ...JSON.parse(JSON.stringify(orig)),
      id: makeHoleId(),
      x: Number((-orig.x).toFixed(2)),
      rotationDeg: orig.rotationDeg ? -orig.rotationDeg : 0,
      ...(orig.points ? { points: orig.points.map((p) => ({ x: Number((-p.x).toFixed(2)), y: p.y })) } : {}),
    };
    commitSketch((prev) => ({ ...prev, holes: [...prev.holes, copy] }));
    setSelectedHoleId(copy.id);
  };

  // Save / Build 3D part
  const handleBuild = () => {
    if (!validation.valid) return;
    const { sketchData, polygons } = finalizeSketchForScene(sketch, roundness);
    const cleanName = name.trim() || 'Custom Sketch';

    if (isEditing && initialObject && onUpdate) {
      onUpdate(initialObject.id, cleanName, {
        height,
        sketchRoundness: roundness,
        polygons,
        sketchData,
      });
      onClose();
      return;
    }

    const obj: SceneObject = {
      id: `sketch_${Date.now().toString(36)}`,
      name: cleanName,
      kind: 'sketch',
      isHole: false,
      color: '#38bdf8',
      visible: true,
      locked: false,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: {
        height,
        sketchRoundness: roundness,
        polygons,
        sketchData,
      },
    };
    onCreate(obj);
    onClose();
  };

  const selectedVertex = selectedVertexIdx !== null ? sketch.nodes[selectedVertexIdx] ?? null : null;
  const selectedHole = selectedHoleId ? sketch.holes.find((h) => h.id === selectedHoleId) ?? null : null;

  // Bed rectangle in SVG coordinates
  const bedTopLeft = mmToSvg({ x: -printerBed.x / 2, y: printerBed.y / 2 });
  const bedBotRight = mmToSvg({ x: printerBed.x / 2, y: -printerBed.y / 2 });

  // Cursor active anchor for live drawing guide line
  const liveDrawAnchor =
    tab === 'outline' && tool === 'draw' && !calibrating && sketch.nodes.length > 0
      ? sketch.nodes[sketch.nodes.length - 1]
      : tab === 'holes' && newHoleKind === 'polygon' && !calibrating && draftPolyHole.length > 0
        ? draftPolyHole[draftPolyHole.length - 1]
        : null;

  const liveGuideInfo = useMemo(() => {
    if (!liveDrawAnchor || !hoverMm) return null;
    const dx = hoverMm.x - liveDrawAnchor.x;
    const dy = hoverMm.y - liveDrawAnchor.y;
    const dist = Math.hypot(dx, dy);
    const ang = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    return { dist, ang };
  }, [liveDrawAnchor, hoverMm]);

  const photoRender = useMemo(() => {
    if (!photo || !photo.visible) return null;
    const aspect = photo.naturalHeight / Math.max(1, photo.naturalWidth);
    const heightMm = photo.widthMm * aspect;
    const tl = mmToSvg({ x: photo.offsetX - photo.widthMm / 2, y: photo.offsetY + heightMm / 2 });
    const br = mmToSvg({ x: photo.offsetX + photo.widthMm / 2, y: photo.offsetY - heightMm / 2 });
    const center = mmToSvg({ x: photo.offsetX, y: photo.offsetY });
    return {
      x: tl.sx,
      y: tl.sy,
      w: Math.max(1, br.sx - tl.sx),
      h: Math.max(1, br.sy - tl.sy),
      cx: center.sx,
      cy: center.sy,
    };
  }, [photo, mmToSvg]);

  const cursorClass =
    spaceDown || tool === 'pan' || tool === 'movePhoto'
      ? 'cursor-grab'
      : calibrating
        ? 'cursor-crosshair'
        : tool === 'insert'
          ? 'cursor-cell'
          : 'cursor-crosshair';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm">
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* Top Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3">
          <div className="flex items-center gap-2.5">
            <PencilRuler className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-white">
                {isEditing ? `Edit 2D Sketch — ${initialObject?.name}` : '2D Sketch Studio → 3D Part'}
              </h2>
              <p className="text-[11px] text-slate-400">
                Draw & drag vertices, bend edges into curves, mirror symmetrically, punch screw holes, or trace over a photo.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={handleUndo}
              disabled={undoPast.length === 0}
              title="Undo (Ctrl+Z)"
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span>Undo</span>
            </button>
            <button
              onClick={handleRedo}
              disabled={undoFuture.length === 0}
              title="Redo (Ctrl+Y)"
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" />
              <span>Redo</span>
            </button>
            <button
              onClick={onClose}
              className="ml-1 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Body: Interactive Canvas + Side Controls */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden p-4 lg:grid-cols-[1fr_360px]">
          {/* LEFT: Canvas Column */}
          <div className="flex min-h-0 flex-col gap-2">
            {/* Compact Canvas Toolstrip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/90 px-2.5 py-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  onClick={() => {
                    setTool('draw');
                    setCalibrating(false);
                  }}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    tool === 'draw' && !calibrating
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <MousePointer2 className="h-3.5 w-3.5" />
                  <span>Draw / Edit</span>
                </button>
                <button
                  onClick={() => {
                    setTab('outline');
                    setTool('insert');
                    setCalibrating(false);
                  }}
                  title="Click any edge to insert a new vertex"
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    tool === 'insert' && !calibrating
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Insert Point</span>
                </button>
                <button
                  onClick={() => {
                    setTool('pan');
                    setCalibrating(false);
                  }}
                  title="Drag canvas to pan (or hold Space / middle-mouse anytime)"
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    tool === 'pan' && !calibrating
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Hand className="h-3.5 w-3.5" />
                  <span>Pan</span>
                </button>

                <div className="mx-1 h-4 w-px bg-slate-800" />

                <button
                  onClick={handleToggleMirrorX}
                  disabled={sketchMode === 'revolve'}
                  title={
                    sketchMode === 'revolve'
                      ? 'Spin 360° already revolves your right-side profile all the way around X = 0'
                      : 'Mirror outline symmetrically across X = 0'
                  }
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    sketchMode === 'revolve'
                      ? 'cursor-not-allowed bg-slate-900 text-slate-600'
                      : sketch.mirrorX
                        ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-400/70'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                  <span>Mirror L/R {sketch.mirrorX ? 'ON' : 'OFF'}</span>
                </button>

                <button
                  onClick={() => setShowDimensions((v) => !v)}
                  title="Show/hide millimeter edge lengths"
                  className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition ${
                    showDimensions
                      ? 'bg-slate-700 text-sky-300'
                      : 'bg-slate-800/70 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Ruler className="h-3.5 w-3.5" />
                  <span>Dims</span>
                </button>
              </div>

              {/* Zoom controls */}
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setViewSpanMm((s) => Math.max(20, Math.round(s / 1.25)))}
                  title="Zoom In"
                  className="rounded-md bg-slate-800 p-1 text-slate-300 hover:bg-slate-700 hover:text-white"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setViewSpanMm((s) => Math.min(420, Math.round(s * 1.25)))}
                  title="Zoom Out"
                  className="rounded-md bg-slate-800 p-1 text-slate-300 hover:bg-slate-700 hover:text-white"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => fitViewToSketch()}
                  title="Fit Sketch in View"
                  className="rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700 hover:text-white"
                >
                  Fit
                </button>
                <button
                  onClick={() => {
                    setViewCenter({ x: 0, y: 0 });
                    setViewSpanMm(Math.max(printerBed.x, printerBed.y) + 24);
                  }}
                  title={`Show Full Bed (${printerBed.x}×${printerBed.y} mm)`}
                  className="flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700 hover:text-white"
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>Bed</span>
                </button>
              </div>
            </div>

            {/* Interactive SVG Viewport */}
            <div className="relative flex min-h-[380px] flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-700 bg-slate-950">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
                className={`h-full max-h-[600px] w-full max-w-[600px] select-none touch-none ${cursorClass}`}
                onPointerDown={handleSvgPointerDown}
                onPointerMove={handleSvgPointerMove}
                onPointerUp={handleSvgPointerUp}
                onPointerCancel={handleSvgPointerUp}
                onClick={handleSvgClick}
                onMouseLeave={() => setHoverMm(null)}
                onContextMenu={(e) => e.preventDefault()}
              >
                {/* Reference Photo Trace Layer */}
                {photo && photoRender && (
                  <g
                    opacity={photo.opacity}
                    transform={
                      photo.rotationDeg
                        ? `rotate(${photo.rotationDeg} ${photoRender.cx} ${photoRender.cy})`
                        : undefined
                    }
                  >
                    <image
                      href={photo.dataUrl}
                      x={photoRender.x}
                      y={photoRender.y}
                      width={photoRender.w}
                      height={photoRender.h}
                      preserveAspectRatio="none"
                      pointerEvents="none"
                    />
                  </g>
                )}

                {/* Adaptive Metric Grid */}
                {gridLines.xs.map((x) => {
                  const { sx } = mmToSvg({ x, y: 0 });
                  const isAxis = Math.abs(x) < 0.01;
                  return (
                    <g key={`gx_${x}`}>
                      <line
                        x1={sx}
                        y1={0}
                        x2={sx}
                        y2={SVG_SIZE}
                        stroke={isAxis ? (sketch.mirrorX ? '#22d3ee' : '#38bdf8') : '#1e293b'}
                        strokeOpacity={isAxis ? (sketch.mirrorX ? 0.85 : 0.45) : 0.9}
                        strokeWidth={isAxis ? (sketch.mirrorX ? 2 : 1.3) : 1}
                        strokeDasharray={isAxis && sketch.mirrorX ? '6 4' : undefined}
                      />
                      {x !== 0 && x % (gridStepMm * 2) === 0 && (
                        <text
                          x={sx + 2}
                          y={SVG_SIZE - 4}
                          fontSize={9}
                          fill="#475569"
                          className="pointer-events-none font-mono"
                        >
                          {x}
                        </text>
                      )}
                    </g>
                  );
                })}
                {gridLines.ys.map((y) => {
                  const { sy } = mmToSvg({ x: 0, y });
                  const isAxis = Math.abs(y) < 0.01;
                  return (
                    <g key={`gy_${y}`}>
                      <line
                        x1={0}
                        y1={sy}
                        x2={SVG_SIZE}
                        y2={sy}
                        stroke={isAxis ? '#38bdf8' : '#1e293b'}
                        strokeOpacity={isAxis ? 0.45 : 0.9}
                        strokeWidth={isAxis ? 1.3 : 1}
                      />
                      {y !== 0 && y % (gridStepMm * 2) === 0 && (
                        <text
                          x={4}
                          y={sy - 2}
                          fontSize={9}
                          fill="#475569"
                          className="pointer-events-none font-mono"
                        >
                          {y}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Printer Bed Boundary Reference */}
                <rect
                  x={bedTopLeft.sx}
                  y={bedTopLeft.sy}
                  width={Math.max(0, bedBotRight.sx - bedTopLeft.sx)}
                  height={Math.max(0, bedBotRight.sy - bedTopLeft.sy)}
                  fill="none"
                  stroke="#64748b"
                  strokeOpacity={0.35}
                  strokeWidth={1.2}
                  strokeDasharray="6 4"
                  pointerEvents="none"
                />

                {/* Shaded Left Guide when Mirror L/R or Spin 360° is ON */}
                {isRightSideOnly && (() => {
                  const axis = mmToSvg({ x: 0, y: 0 });
                  return (
                    <g pointerEvents="none">
                      <rect
                        x={0}
                        y={0}
                        width={Math.max(0, axis.sx)}
                        height={SVG_SIZE}
                        fill={
                          sketchMode === 'revolve'
                            ? 'rgba(168, 85, 247, 0.06)'
                            : 'rgba(34, 211, 238, 0.04)'
                        }
                      />
                      {sketchMode === 'revolve' && axis.sx > 30 && (
                        <text
                          x={axis.sx - 8}
                          y={24}
                          textAnchor="end"
                          fontSize={10}
                          fill="#c084fc"
                          className="font-semibold"
                        >
                          Spins 360° around X = 0 →
                        </text>
                      )}
                    </g>
                  );
                })()}

                {/* Live Exact Rounded + Curved Filled Preview with True Boolean Cutout Mask */}
                {outerSvgPath && (
                  <defs>
                    <mask id="sketch-cutout-mask">
                      <rect x={0} y={0} width={SVG_SIZE} height={SVG_SIZE} fill="black" />
                      <path d={outerSvgPath} fill="white" />
                      {holeSvgPaths.map((hd, idx) => (
                        <path key={`hm_${idx}`} d={hd} fill="black" />
                      ))}
                    </mask>
                  </defs>
                )}
                {outerSvgPath && (
                  <g pointerEvents="none">
                    <path
                      d={outerSvgPath}
                      mask="url(#sketch-cutout-mask)"
                      fill={
                        validation.selfIntersecting
                          ? 'rgba(245, 158, 11, 0.28)'
                          : 'rgba(56, 189, 248, 0.30)'
                      }
                    />
                    <path
                      d={outerSvgPath}
                      fill="none"
                      stroke={validation.selfIntersecting ? '#f59e0b' : '#38bdf8'}
                      strokeWidth={2.2}
                      strokeLinejoin="round"
                    />
                  </g>
                )}

                {/* Open polyline preview when < 3 resolved points */}
                {!outerSvgPath && resolvedLoop.length >= 2 && (
                  <polyline
                    points={resolvedLoop
                      .map((p) => {
                        const { sx, sy } = mmToSvg(p);
                        return `${sx},${sy}`;
                      })
                      .join(' ')}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    pointerEvents="none"
                  />
                )}

                {/* Subtle Sharp Control Cage (so user sees exact editable edges under roundness) */}
                {editableEdges.map((edge) => {
                  const sA = mmToSvg(edge.a);
                  const sB = mmToSvg(edge.b);
                  const sC = mmToSvg(edge.control);
                  const isCurved = Math.abs(edge.bulge) >= 0.05;
                  const edgeD = isCurved
                    ? `M${sA.sx},${sA.sy} Q${sC.sx},${sC.sy} ${sB.sx},${sB.sy}`
                    : `M${sA.sx},${sA.sy} L${sB.sx},${sB.sy}`;
                  const isHovered = hoverEdgeIdx === edge.index;
                  const sHandle = mmToSvg(edge.handle);

                  return (
                    <g key={`edge_${edge.index}`}>
                      {/* Invisible wider hit target for Insert Point & hover */}
                      <path
                        d={edgeD}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={14}
                        className={tool === 'insert' ? 'cursor-cell' : undefined}
                        onMouseEnter={() => setHoverEdgeIdx(edge.index)}
                        onMouseLeave={() => setHoverEdgeIdx((cur) => (cur === edge.index ? null : cur))}
                        onClick={(ev) => {
                          if (tool === 'insert' || ev.altKey) {
                            ev.stopPropagation();
                            const clickPt = clientToSnappedMm(ev.clientX, ev.clientY, null, true);
                            insertVertexOnEdge(edge.index, clickPt);
                          }
                        }}
                      />

                      {/* Highlighted cage edge */}
                      {(roundness > 0.1 || isHovered || tool === 'insert') && (
                        <path
                          d={edgeD}
                          fill="none"
                          stroke={
                            isHovered && tool === 'insert'
                              ? '#22c55e'
                              : isHovered
                                ? '#7dd3fc'
                                : '#94a3b8'
                          }
                          strokeOpacity={isHovered ? 0.9 : 0.35}
                          strokeWidth={isHovered ? 2 : 1}
                          strokeDasharray={isHovered ? undefined : '3 3'}
                          pointerEvents="none"
                        />
                      )}

                      {/* Draggable Curve Bulge Handle (diamond at curve midpoint) */}
                      {tab === 'outline' && tool === 'draw' && !calibrating && edge.len >= 3 && (
                        <g
                          transform={`translate(${sHandle.sx}, ${sHandle.sy})`}
                          className="cursor-move"
                          onPointerDown={(ev) => startCurveDrag(ev, edge.index)}
                          onDoubleClick={(ev) => {
                            ev.stopPropagation();
                            commitSketch((prev) => {
                              const nextNodes = [...prev.nodes];
                              if (nextNodes[edge.index]) {
                                nextNodes[edge.index] = {
                                  x: nextNodes[edge.index].x,
                                  y: nextNodes[edge.index].y,
                                };
                              }
                              return { ...prev, nodes: nextNodes };
                            });
                          }}
                        >
                          <title>Drag to curve this edge (double-click to straighten)</title>
                          <rect
                            x={-4.5}
                            y={-4.5}
                            width={9}
                            height={9}
                            rx={1.5}
                            transform="rotate(45)"
                            fill={isCurved ? '#a855f7' : '#0f172a'}
                            stroke={isCurved ? '#e9d5ff' : '#38bdf8'}
                            strokeWidth={1.5}
                            opacity={isCurved || isHovered ? 1 : 0.72}
                          />
                        </g>
                      )}

                      {/* Live Edge Length Label (mm) */}
                      {showDimensions && edge.len >= 3 && (
                        <g pointerEvents="none">
                          <rect
                            x={sHandle.sx - 18}
                            y={sHandle.sy - 20}
                            width={36}
                            height={14}
                            rx={4}
                            fill="rgba(15, 23, 42, 0.85)"
                            stroke="rgba(51, 65, 85, 0.7)"
                            strokeWidth={0.75}
                          />
                          <text
                            x={sHandle.sx}
                            y={sHandle.sy - 10}
                            textAnchor="middle"
                            fontSize={9}
                            fill={isCurved ? '#d8b4fe' : '#bae6fd'}
                            className="font-mono"
                          >
                            {edge.len.toFixed(1)}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Cutout Holes Rendering & Draggable Centers */}
                {holePolys.map(({ hole, pts }) => {
                  const isSel = selectedHoleId === hole.id;
                  const holeD = polygonToSvgPath(pts, mmToSvg);
                  const c = mmToSvg({ x: hole.x, y: hole.y });
                  return (
                    <g key={hole.id}>
                      <path
                        d={holeD}
                        fill={isSel ? 'rgba(244, 63, 94, 0.22)' : 'rgba(244, 63, 94, 0.10)'}
                        stroke={isSel ? '#fb7185' : '#f43f5e'}
                        strokeWidth={isSel ? 2.2 : 1.5}
                        strokeDasharray={isSel ? undefined : '4 2'}
                        className="cursor-move"
                        onPointerDown={(ev) => startHoleDrag(ev, hole)}
                      />
                      <circle
                        cx={c.sx}
                        cy={c.sy}
                        r={isSel ? 5 : 3.8}
                        fill={isSel ? '#fb7185' : '#f43f5e'}
                        stroke="#0f172a"
                        strokeWidth={1.5}
                        className="cursor-move"
                        onPointerDown={(ev) => startHoleDrag(ev, hole)}
                      >
                        <title>Drag to move hole (click to edit size)</title>
                      </circle>
                      {showDimensions && (
                        <text
                          x={c.sx}
                          y={c.sy - 8}
                          textAnchor="middle"
                          fontSize={9}
                          fill="#fda4af"
                          className="pointer-events-none font-mono"
                        >
                          {hole.kind === 'circle'
                            ? hole.screwSize
                              ? `${hole.screwSize} (Ø${(hole.diameter ?? 4.25).toFixed(1)})`
                              : `Ø${(hole.diameter ?? 4.25).toFixed(1)}`
                            : hole.kind === 'slot'
                              ? `${hole.width}×${hole.height}`
                              : hole.kind === 'rect'
                                ? `${hole.width}×${hole.height}`
                                : 'Hole'}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Draft Custom Polygon Hole Preview */}
                {draftPolyHole.length > 0 && (
                  <g pointerEvents="none">
                    <polyline
                      points={draftPolyHole
                        .map((p) => {
                          const s = mmToSvg(p);
                          return `${s.sx},${s.sy}`;
                        })
                        .join(' ')}
                      fill="rgba(244, 63, 94, 0.15)"
                      stroke="#fb7185"
                      strokeWidth={1.8}
                      strokeDasharray="4 3"
                    />
                    {draftPolyHole.map((p, idx) => {
                      const s = mmToSvg(p);
                      return (
                        <circle
                          key={`dh_${idx}`}
                          cx={s.sx}
                          cy={s.sy}
                          r={4}
                          fill="#fb7185"
                          stroke="#0f172a"
                          strokeWidth={1.2}
                        />
                      );
                    })}
                  </g>
                )}

                {/* Editable Outline Vertices */}
                {sketch.nodes.map((pt, idx) => {
                  const { sx, sy } = mmToSvg(pt);
                  const isSel = selectedVertexIdx === idx;
                  return (
                    <g
                      key={`v_${idx}`}
                      className="cursor-move"
                      onPointerDown={(ev) => startVertexDrag(ev, idx)}
                      onContextMenu={(ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                        commitSketch((prev) => ({
                          ...prev,
                          nodes: prev.nodes.filter((_, i) => i !== idx),
                        }));
                        setSelectedVertexIdx(null);
                      }}
                    >
                      <title>{`Point #${idx + 1} (${pt.x}, ${pt.y} mm) — drag to move, right-click to delete`}</title>
                      <circle
                        cx={sx}
                        cy={sy}
                        r={isSel ? 7 : 5.2}
                        fill={isSel ? '#f59e0b' : idx === 0 ? '#22c55e' : '#38bdf8'}
                        stroke="#0f172a"
                        strokeWidth={2}
                      />
                    </g>
                  );
                })}

                {/* Live Drawing Guide Line from Last Point to Cursor */}
                {liveDrawAnchor && hoverMm && (() => {
                  const s1 = mmToSvg(liveDrawAnchor);
                  const s2 = mmToSvg(hoverMm);
                  return (
                    <line
                      x1={s1.sx}
                      y1={s1.sy}
                      x2={s2.sx}
                      y2={s2.sy}
                      stroke={tab === 'holes' ? '#fb7185' : '#f59e0b'}
                      strokeOpacity={0.65}
                      strokeWidth={1.3}
                      strokeDasharray="4 4"
                      pointerEvents="none"
                    />
                  );
                })()}

                {/* 2-Click Photo Calibration Ruler Line */}
                {calibrating && calPoints.length > 0 && (() => {
                  const p1 = mmToSvg(calPoints[0]);
                  const p2 = calPoints.length === 2 ? mmToSvg(calPoints[1]) : hoverMm ? mmToSvg(hoverMm) : null;
                  return (
                    <g pointerEvents="none">
                      {p2 && (
                        <line
                          x1={p1.sx}
                          y1={p1.sy}
                          x2={p2.sx}
                          y2={p2.sy}
                          stroke="#f59e0b"
                          strokeWidth={2.5}
                          strokeDasharray="6 3"
                        />
                      )}
                      <circle cx={p1.sx} cy={p1.sy} r={6} fill="#f59e0b" stroke="#0f172a" strokeWidth={2} />
                      {calPoints.length === 2 && p2 && (
                        <circle cx={p2.sx} cy={p2.sy} r={6} fill="#22c55e" stroke="#0f172a" strokeWidth={2} />
                      )}
                    </g>
                  );
                })()}

                {/* Cursor Snap Reticle */}
                {hoverMm && !dragRef.current && tool !== 'pan' && tool !== 'movePhoto' && (() => {
                  const { sx, sy } = mmToSvg(hoverMm);
                  return (
                    <circle
                      cx={sx}
                      cy={sy}
                      r={4.5}
                      fill="none"
                      stroke={calibrating ? '#f59e0b' : tab === 'holes' ? '#fb7185' : '#f59e0b'}
                      strokeWidth={1.6}
                      pointerEvents="none"
                    />
                  );
                })()}
              </svg>

              {/* Top-left Mode Hint Banner */}
              <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-wrap items-center gap-1.5">
                {calibrating ? (
                  <span className="rounded-md bg-amber-500/95 px-2.5 py-1 text-[11px] font-semibold text-slate-950 shadow">
                    {calPoints.length === 0
                      ? 'Ruler Calibration: Click Point 1 on the photo'
                      : calPoints.length === 1
                        ? 'Ruler Calibration: Click Point 2 on the photo'
                        : 'Enter real-world mm on the right and click Apply Scale'}
                  </span>
                ) : tool === 'insert' ? (
                  <span className="rounded-md bg-emerald-500/90 px-2.5 py-1 text-[11px] font-semibold text-slate-950 shadow">
                    Click any edge to insert a new point
                  </span>
                ) : tool === 'movePhoto' ? (
                  <span className="rounded-md bg-purple-500/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow">
                    Drag to reposition photo on grid
                  </span>
                ) : tab === 'holes' ? (
                  <span className="rounded-md bg-rose-500/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow">
                    {newHoleKind === 'polygon'
                      ? 'Click points to trace custom cutout hole, then click Finish Hole'
                      : `Click anywhere on the grid to place a ${newHoleKind} cutout`}
                  </span>
                ) : null}

                {validation.selfIntersecting && (
                  <span className="flex items-center gap-1 rounded-md bg-amber-950/90 px-2 py-1 text-[11px] font-semibold text-amber-300 ring-1 ring-amber-500/50">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Lines cross — drag a point to untangle
                  </span>
                )}
              </div>

              {/* Bottom HUD: Live Coords + Bounding Box + Ortho */}
              <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                <div className="rounded-md bg-slate-900/90 px-2.5 py-1 text-sky-300 ring-1 ring-slate-800">
                  {hoverMm
                    ? `X: ${hoverMm.x.toFixed(1)} mm  Y: ${hoverMm.y.toFixed(1)} mm${
                        liveGuideInfo ? `  |  L: ${liveGuideInfo.dist.toFixed(1)} mm  ∠${liveGuideInfo.ang.toFixed(0)}°` : ''
                      }`
                    : 'Scroll to zoom • Space+Drag to pan • Right-click point to delete'}
                </div>
                <div className="flex items-center gap-1.5">
                  {shiftDown && (
                    <span className="rounded-md bg-amber-500/20 px-2 py-1 text-amber-300 ring-1 ring-amber-500/40">
                      45°/90° Lock
                    </span>
                  )}
                  <span className="rounded-md bg-slate-900/90 px-2.5 py-1 text-emerald-300 ring-1 ring-slate-800">
                    Size: {validation.bounds.width.toFixed(1)} × {validation.bounds.height.toFixed(1)} mm
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: Tabbed Controls Sidebar */}
          <div className="flex min-h-0 flex-col justify-between gap-3 overflow-hidden">
            {/* Mode Tabs */}
            <div className="grid shrink-0 grid-cols-3 gap-1 rounded-xl bg-slate-950 p-1">
              {(
                [
                  ['outline', 'Outline', Spline],
                  ['holes', `Holes (${sketch.holes.length})`, Circle],
                  ['photo', 'Photo Trace', ImageIcon],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  onClick={() => {
                    setTab(id);
                    if (id !== 'photo' && tool === 'movePhoto') setTool('draw');
                    if (id !== 'photo') setCalibrating(false);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                    tab === id
                      ? 'bg-sky-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Scrollable Tab Body */}
            <div className="flex-1 space-y-3.5 overflow-y-auto pr-1">
              {/* TAB 1: OUTLINE */}
              {tab === 'outline' && (
                <>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-300">Part Name</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white outline-none focus:border-sky-400"
                    />
                  </label>

                  {/* Selected Vertex / Edge Precision Editor */}
                  {selectedVertex && selectedVertexIdx !== null && (
                    <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-amber-200">
                          Point #{selectedVertexIdx + 1} Selected
                        </span>
                        <button
                          onClick={() => {
                            const idx = selectedVertexIdx;
                            commitSketch((prev) => ({
                              ...prev,
                              nodes: prev.nodes.filter((_, i) => i !== idx),
                            }));
                            setSelectedVertexIdx(null);
                          }}
                          className="flex items-center gap-1 rounded-md bg-rose-500/20 px-2 py-0.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/30"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400">X (mm)</span>
                          <input
                            type="number"
                            step={0.5}
                            value={selectedVertex.x}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (Number.isNaN(v)) return;
                              const idx = selectedVertexIdx;
                              commitSketch((prev) => ({
                                ...prev,
                                nodes: prev.nodes.map((n, i) =>
                                  i === idx ? { ...n, x: prev.mirrorX ? Math.max(0, v) : v } : n
                                ),
                              }));
                            }}
                            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-mono text-white outline-none focus:border-amber-400"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400">Y (mm)</span>
                          <input
                            type="number"
                            step={0.5}
                            value={selectedVertex.y}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (Number.isNaN(v)) return;
                              const idx = selectedVertexIdx;
                              commitSketch((prev) => ({
                                ...prev,
                                nodes: prev.nodes.map((n, i) => (i === idx ? { ...n, y: v } : n)),
                              }));
                            }}
                            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-mono text-white outline-none focus:border-amber-400"
                          />
                        </label>
                      </div>

                      {selectedVertexIdx < editableEdgeCount && (
                        <div className="space-y-1 pt-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-300">Edge Curve Bulge</span>
                            <span className="font-mono text-purple-300">
                              {(selectedVertex.curveBulge ?? 0).toFixed(1)} mm
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-30}
                            max={30}
                            step={0.5}
                            value={selectedVertex.curveBulge ?? 0}
                            onPointerDown={() => {
                              setUndoPast((p) => [...p.slice(-49), cloneSketch(sketch)]);
                              setUndoFuture([]);
                            }}
                            onChange={(e) => {
                              const b = parseFloat(e.target.value);
                              const idx = selectedVertexIdx;
                              setSketch((prev) => ({
                                ...prev,
                                nodes: prev.nodes.map((n, i) =>
                                  i === idx ? { ...n, curveBulge: Math.abs(b) < 0.05 ? undefined : b } : n
                                ),
                              }));
                            }}
                            className="w-full accent-purple-400"
                          />
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => insertVertexOnEdge(selectedVertexIdx)}
                              className="flex-1 rounded-md bg-slate-800 py-1 text-[11px] font-medium text-emerald-300 hover:bg-slate-700"
                            >
                              + Split Next Edge
                            </button>
                            {Math.abs(selectedVertex.curveBulge ?? 0) >= 0.05 && (
                              <button
                                onClick={() => {
                                  const idx = selectedVertexIdx;
                                  commitSketch((prev) => ({
                                    ...prev,
                                    nodes: prev.nodes.map((n, i) =>
                                      i === idx ? { x: n.x, y: n.y } : n
                                    ),
                                  }));
                                }}
                                className="rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700"
                              >
                                Straighten
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Starter Outlines */}
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-300">Starter Templates</span>
                      <button
                        onClick={() => {
                          commitSketch(() => ({ nodes: [], holes: [], mirrorX: false }));
                          setSelectedVertexIdx(null);
                          setSelectedHoleId(null);
                          setName('Custom Sketch');
                        }}
                        className="text-[11px] text-rose-300 hover:text-rose-200"
                      >
                        Blank Canvas
                      </button>
                    </div>
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                      {Object.values(SKETCH_PRESETS).map((preset) => (
                        <button
                          key={preset.label}
                          onClick={() => {
                            const cloned = cloneSketch(preset.data);
                            commitSketch(() => cloned);
                            setName(preset.label);
                            setHeight(preset.height);
                            setRoundness(preset.roundness);
                            setSelectedVertexIdx(null);
                            setSelectedHoleId(null);
                            fitViewToSketch(cloned);
                          }}
                          className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-left text-xs text-slate-200 hover:border-sky-500/60 hover:text-white"
                        >
                          <div className="font-medium">{preset.label}</div>
                          <div className="text-[10px] text-slate-400">
                            {preset.data.mirrorX ? 'Mirrored' : 'Freeform'}
                            {preset.data.holes.length > 0 ? ` • ${preset.data.holes.length} hole(s)` : ''}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Grid Snap */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300">Grid Snap</span>
                      <span className="font-mono text-sky-300">
                        {snapStep === 0 ? 'Free (0.01 mm)' : `${snapStep} mm`}
                      </span>
                    </div>
                    <div className="grid grid-cols-6 gap-1">
                      {[0, 0.5, 1, 2, 5, 10].map((st) => (
                        <button
                          key={st}
                          onClick={() => setSnapStep(st)}
                          className={`rounded-md py-1 text-[11px] font-medium ${
                            snapStep === st
                              ? 'bg-sky-500 text-slate-950'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {st === 0 ? 'Free' : st}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Simple 3D Mode Picker: Solid / Hollow Wall / Spin 360° */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-300">How to Make it 3D</span>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-1">
                      {(
                        [
                          ['solid', 'Solid'],
                          ['wall', 'Hollow Wall'],
                          ['revolve', 'Spin 360°'],
                        ] as const
                      ).map(([m, lbl]) => (
                        <button
                          key={m}
                          onClick={() => handleSet3DMode(m)}
                          className={`rounded-md py-1.5 text-[11px] font-semibold transition ${
                            sketchMode === m
                              ? m === 'revolve'
                                ? 'bg-purple-500 text-white'
                                : 'bg-sky-500 text-slate-950'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    {sketchMode === 'revolve' && (
                      <p className="text-[10px] leading-snug text-purple-300/90">
                        Draw the right half-profile (X ≥ 0) to spin into a round knob, cup, funnel, or pulley.
                      </p>
                    )}
                  </div>

                  {/* Wall Thickness when Hollow Wall mode is active */}
                  {sketchMode === 'wall' && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-300">Wall Thickness</span>
                        <span className="font-mono text-sky-300">
                          {(sketch.wallThickness ?? 3).toFixed(1)} mm
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1.0}
                        max={12}
                        step={0.2}
                        value={sketch.wallThickness ?? 3}
                        onPointerDown={() => {
                          setUndoPast((p) => [...p.slice(-49), cloneSketch(sketch)]);
                          setUndoFuture([]);
                        }}
                        onChange={(e) => {
                          const wt = parseFloat(e.target.value);
                          setSketch((prev) => ({ ...prev, wallThickness: wt }));
                        }}
                        className="w-full"
                      />
                    </div>
                  )}

                  {/* 3D Extrude Height (hidden for Spin 360° since profile Y determines height) */}
                  {sketchMode !== 'revolve' && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-300">3D Extrude Height</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0.8}
                            max={250}
                            step={0.5}
                            value={height}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (!Number.isNaN(v)) setHeight(Math.max(0.8, v));
                            }}
                            className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono text-xs text-sky-300 outline-none focus:border-sky-400"
                          />
                          <span className="text-[10px] text-slate-500">mm</span>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={120}
                        step={0.5}
                        value={Math.min(120, height)}
                        onChange={(e) => setHeight(Number(e.target.value))}
                        className="w-full"
                      />
                    </div>
                  )}

                  {/* Smooth Corner Roundness (Live Preview!) */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">Corner Roundness (Live)</span>
                      <span className="font-mono text-emerald-300">{roundness.toFixed(1)} mm</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={15}
                      step={0.5}
                      value={roundness}
                      onChange={(e) => setRoundness(Number(e.target.value))}
                      className="w-full accent-emerald-400"
                    />
                  </div>

                  {/* Quick Tips Box */}
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-[11px] leading-relaxed text-slate-400">
                    <div>
                      Points: <strong className="text-white">{sketch.nodes.length}</strong>
                      {sketch.mirrorX && (
                        <span>
                          {' '}
                          (mirrored → <strong className="text-cyan-300">{resolvedLoop.length}</strong>)
                        </span>
                      )}
                      {' • '}
                      Holes: <strong className="text-rose-300">{sketch.holes.length}</strong>
                    </div>
                    <div className="mt-1 text-[10px] text-slate-500">
                      Tip: Drag any <span className="text-sky-300">blue dot</span> to move, drag any{' '}
                      <span className="text-purple-300">diamond handle</span> to bend an edge into a curve, or hold{' '}
                      <span className="text-amber-300">Shift</span> for 45°/90° lines.
                    </div>
                  </div>
                </>
              )}

              {/* TAB 2: CUTOUT HOLES */}
              {tab === 'holes' && (
                <>
                  <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-xs font-semibold text-rose-300">Add 2D Cutout Hole</div>
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          ['circle', 'Circle', Circle],
                          ['slot', 'Slot', Spline],
                          ['rect', 'Rect', Square],
                          ['polygon', 'Custom', PencilRuler],
                        ] as const
                      ).map(([k, lbl, Icon]) => (
                        <button
                          key={k}
                          onClick={() => {
                            setNewHoleKind(k);
                            setDraftPolyHole([]);
                          }}
                          className={`flex flex-col items-center gap-1 rounded-lg py-1.5 text-[11px] font-medium ${
                            newHoleKind === k
                              ? 'bg-rose-500 text-white'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{lbl}</span>
                        </button>
                      ))}
                    </div>

                    {/* Circle / Screw Size Controls */}
                    {newHoleKind === 'circle' && (
                      <div className="space-y-2 pt-1">
                        <div>
                          <span className="text-[10px] text-slate-400">
                            Quick Screw Clearance Presets (Snug +0.25 mm)
                          </span>
                          <div className="mt-1 grid grid-cols-4 gap-1">
                            {SCREW_SIZES.map((sz) => {
                              const d = Number((SCREW_SPECS[sz].shaftD + FIT_CLEARANCE_MM.snug).toFixed(2));
                              return (
                                <button
                                  key={sz}
                                  onClick={() => {
                                    setNewHoleScrew(sz);
                                    setNewHoleDiameter(d);
                                  }}
                                  className={`rounded-md py-1 text-[11px] font-semibold ${
                                    newHoleScrew === sz
                                      ? 'bg-sky-500 text-slate-950'
                                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                  }`}
                                >
                                  {sz}
                                </button>
                              );
                            })}
                            <button
                              onClick={() => setNewHoleScrew('custom')}
                              className={`rounded-md py-1 text-[11px] font-semibold ${
                                newHoleScrew === 'custom'
                                  ? 'bg-sky-500 text-slate-950'
                                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              }`}
                            >
                              Custom
                            </button>
                          </div>
                        </div>
                        <label className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-300">Hole Diameter (mm)</span>
                          <input
                            type="number"
                            min={1}
                            max={150}
                            step={0.1}
                            value={newHoleDiameter}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (!Number.isNaN(v)) {
                                setNewHoleDiameter(Math.max(0.8, v));
                                setNewHoleScrew('custom');
                              }
                            }}
                            className="w-20 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-right font-mono text-xs text-white outline-none focus:border-rose-400"
                          />
                        </label>
                      </div>
                    )}

                    {/* Slot / Rect Controls */}
                    {(newHoleKind === 'slot' || newHoleKind === 'rect') && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400">
                            {newHoleKind === 'slot' ? 'Slot Length (mm)' : 'Width (mm)'}
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={180}
                            step={0.5}
                            value={newHoleWidth}
                            onChange={(e) => setNewHoleWidth(Math.max(1, parseFloat(e.target.value) || 1))}
                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white outline-none"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400">
                            {newHoleKind === 'slot' ? 'Slot Width (mm)' : 'Height (mm)'}
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={180}
                            step={0.5}
                            value={newHoleHeight}
                            onChange={(e) => setNewHoleHeight(Math.max(1, parseFloat(e.target.value) || 1))}
                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white outline-none"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400">Rotation (°)</span>
                          <input
                            type="number"
                            step={15}
                            value={newHoleRotation}
                            onChange={(e) => setNewHoleRotation(parseFloat(e.target.value) || 0)}
                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white outline-none"
                          />
                        </label>
                        {newHoleKind === 'rect' && (
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-slate-400">Corner Radius (mm)</span>
                            <input
                              type="number"
                              min={0}
                              max={30}
                              step={0.5}
                              value={newHoleCornerR}
                              onChange={(e) => setNewHoleCornerR(Math.max(0, parseFloat(e.target.value) || 0))}
                              className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white outline-none"
                            />
                          </label>
                        )}
                      </div>
                    )}

                    {/* Custom Polygon Hole Controls */}
                    {newHoleKind === 'polygon' ? (
                      <div className="space-y-2 pt-1">
                        <p className="text-[11px] text-slate-400">
                          Click 3+ points on the canvas to trace any custom cutout shape ({draftPolyHole.length} pts placed).
                        </p>
                        <div className="flex gap-1.5">
                          <button
                            onClick={finishDraftPolyHole}
                            disabled={draftPolyHole.length < 3}
                            className="flex-1 rounded-lg bg-rose-500 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-40"
                          >
                            Finish Polygon Hole
                          </button>
                          <button
                            onClick={() => setDraftPolyHole([])}
                            disabled={draftPolyHole.length === 0}
                            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                          >
                            Clear
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[10px] text-slate-400">Click canvas to place, or:</span>
                        <button
                          onClick={() => createHoleAt(0, 0)}
                          className="rounded-lg bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-200 ring-1 ring-rose-500/40 hover:bg-rose-500/30"
                        >
                          + Place at (0, 0)
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Selected Hole Precision Editor */}
                  {selectedHole && (
                    <div className="space-y-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold capitalize text-rose-200">
                          Selected {selectedHole.kind} Hole
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={mirrorSelectedHoleAcrossX}
                            title="Create a symmetric twin hole on the opposite side of X = 0"
                            className="rounded-md bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/30"
                          >
                            Mirror X
                          </button>
                          <button
                            onClick={() => {
                              const copy: SketchHole = {
                                ...JSON.parse(JSON.stringify(selectedHole)),
                                id: makeHoleId(),
                                x: Number((selectedHole.x + 10).toFixed(2)),
                              };
                              commitSketch((prev) => ({ ...prev, holes: [...prev.holes, copy] }));
                              setSelectedHoleId(copy.id);
                            }}
                            title="Duplicate hole"
                            className="rounded-md bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => {
                              const id = selectedHole.id;
                              commitSketch((prev) => ({
                                ...prev,
                                holes: prev.holes.filter((h) => h.id !== id),
                              }));
                              setSelectedHoleId(null);
                            }}
                            title="Delete hole"
                            className="rounded-md bg-rose-500/25 p-1 text-rose-200 hover:bg-rose-500/40"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400">Center X (mm)</span>
                          <input
                            type="number"
                            step={0.5}
                            value={selectedHole.x}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (Number.isNaN(v)) return;
                              const dx = v - selectedHole.x;
                              updateSelectedHole({
                                x: v,
                                ...(selectedHole.points
                                  ? {
                                      points: selectedHole.points.map((p) => ({
                                        x: Number((p.x + dx).toFixed(2)),
                                        y: p.y,
                                      })),
                                    }
                                  : {}),
                              });
                            }}
                            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white outline-none"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400">Center Y (mm)</span>
                          <input
                            type="number"
                            step={0.5}
                            value={selectedHole.y}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (Number.isNaN(v)) return;
                              const dy = v - selectedHole.y;
                              updateSelectedHole({
                                y: v,
                                ...(selectedHole.points
                                  ? {
                                      points: selectedHole.points.map((p) => ({
                                        x: p.x,
                                        y: Number((p.y + dy).toFixed(2)),
                                      })),
                                    }
                                  : {}),
                              });
                            }}
                            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white outline-none"
                          />
                        </label>

                        {selectedHole.kind === 'circle' && (
                          <label className="col-span-2 space-y-0.5">
                            <span className="text-[10px] text-slate-400">Diameter (mm)</span>
                            <input
                              type="number"
                              min={0.8}
                              max={150}
                              step={0.1}
                              value={selectedHole.diameter ?? 4.25}
                              onChange={(e) => {
                                const v = parseFloat(e.target.value);
                                if (!Number.isNaN(v)) {
                                  updateSelectedHole({ diameter: Math.max(0.8, v), screwSize: undefined });
                                }
                              }}
                              className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white outline-none"
                            />
                          </label>
                        )}

                        {(selectedHole.kind === 'slot' || selectedHole.kind === 'rect') && (
                          <>
                            <label className="space-y-0.5">
                              <span className="text-[10px] text-slate-400">Width / Length (mm)</span>
                              <input
                                type="number"
                                min={1}
                                step={0.5}
                                value={selectedHole.width ?? 16}
                                onChange={(e) =>
                                  updateSelectedHole({ width: Math.max(1, parseFloat(e.target.value) || 1) })
                                }
                                className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white outline-none"
                              />
                            </label>
                            <label className="space-y-0.5">
                              <span className="text-[10px] text-slate-400">Height / Width (mm)</span>
                              <input
                                type="number"
                                min={1}
                                step={0.5}
                                value={selectedHole.height ?? 6}
                                onChange={(e) =>
                                  updateSelectedHole({ height: Math.max(1, parseFloat(e.target.value) || 1) })
                                }
                                className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white outline-none"
                              />
                            </label>
                            <label className="space-y-0.5">
                              <span className="text-[10px] text-slate-400">Rotation (°)</span>
                              <input
                                type="number"
                                step={15}
                                value={selectedHole.rotationDeg ?? 0}
                                onChange={(e) =>
                                  updateSelectedHole({ rotationDeg: parseFloat(e.target.value) || 0 })
                                }
                                className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white outline-none"
                              />
                            </label>
                            {selectedHole.kind === 'rect' && (
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400">Corner Radius (mm)</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={0.5}
                                  value={selectedHole.cornerRadius ?? 0}
                                  onChange={(e) =>
                                    updateSelectedHole({
                                      cornerRadius: Math.max(0, parseFloat(e.target.value) || 0),
                                    })
                                  }
                                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white outline-none"
                                />
                              </label>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Placed Holes List */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Placed Cutouts ({sketch.holes.length})
                      </span>
                      {sketch.holes.length > 0 && (
                        <button
                          onClick={() => {
                            commitSketch((prev) => ({ ...prev, holes: [] }));
                            setSelectedHoleId(null);
                          }}
                          className="text-[11px] text-rose-300 hover:text-rose-200"
                        >
                          Clear All
                        </button>
                      )}
                    </div>
                    {sketch.holes.length === 0 ? (
                      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-[11px] text-slate-400">
                        No cutouts yet. Pick a hole type above and click anywhere on the grid to place one.
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {sketch.holes.map((h, i) => (
                          <button
                            key={h.id}
                            onClick={() => {
                              setSelectedHoleId(h.id);
                              setSelectedVertexIdx(null);
                            }}
                            className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                              selectedHoleId === h.id
                                ? 'border-rose-400 bg-rose-500/20 text-white'
                                : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <span>
                              #{i + 1}{' '}
                              {h.kind === 'circle'
                                ? h.screwSize
                                  ? `${h.screwSize} Screw (Ø${h.diameter}mm)`
                                  : `Circle Ø${h.diameter}mm`
                                : h.kind === 'slot'
                                  ? `Slot ${h.width}×${h.height}mm`
                                  : h.kind === 'rect'
                                    ? `Rect ${h.width}×${h.height}mm`
                                    : `Polygon (${h.points?.length ?? 0} pts)`}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              ({h.x}, {h.y})
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* TAB 3: PHOTO TRACE + RULER CALIBRATION */}
              {tab === 'photo' && (
                <div className="space-y-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />

                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-[11px] leading-relaxed text-slate-300">
                    <strong className="text-sky-300">How Photo Trace Works:</strong>
                    <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-slate-400">
                      <li>Upload a top-down photo of your object next to a ruler (or with a known width).</li>
                      <li>Click <strong>Calibrate with Ruler</strong>, click 2 points on the photo, and enter the real mm distance.</li>
                      <li>Switch back to <strong>Outline</strong> and trace right over the scaled photo!</li>
                    </ol>
                  </div>

                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-sky-500/50 bg-sky-500/10 py-3 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
                  >
                    <Upload className="h-4 w-4" />
                    <span>{photo ? 'Replace Reference Photo' : 'Upload Reference Photo (PNG / JPG)'}</span>
                  </button>

                  {photo && (
                    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-white">{photo.name}</div>
                          <div className="text-[10px] text-slate-400">
                            {photo.widthMm.toFixed(1)} mm wide
                            {photo.calibrated && (
                              <span className="ml-1.5 font-semibold text-emerald-400">✓ Calibrated</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setPhoto((p) => (p ? { ...p, visible: !p.visible } : null))}
                            title={photo.visible ? 'Hide photo' : 'Show photo'}
                            className="rounded-md bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                          >
                            {photo.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            onClick={() => {
                              setPhoto(null);
                              setCalibrating(false);
                              setCalPoints([]);
                              if (tool === 'movePhoto') setTool('draw');
                            }}
                            title="Remove photo"
                            className="rounded-md bg-rose-500/20 p-1.5 text-rose-300 hover:bg-rose-500/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* 2-Click Ruler Calibration */}
                      <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5">
                        <button
                          onClick={() => {
                            setCalibrating((c) => !c);
                            setCalPoints([]);
                            setTool('draw');
                          }}
                          className={`flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                            calibrating
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-800 text-amber-200 hover:bg-slate-700'
                          }`}
                        >
                          <Ruler className="h-3.5 w-3.5" />
                          <span>{calibrating ? 'Cancel Calibration' : 'Calibrate Scale with Ruler (2 Clicks)'}</span>
                        </button>

                        {calibrating && (
                          <div className="space-y-2 text-[11px]">
                            <div className="text-amber-200">
                              {calPoints.length === 0 && 'Step 1: Click first reference point on photo.'}
                              {calPoints.length === 1 && 'Step 2: Click second reference point on photo.'}
                              {calPoints.length === 2 &&
                                `Measured on grid: ${calMeasuredMm.toFixed(2)} mm — enter real length:`}
                            </div>
                            {calPoints.length === 2 && (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={500}
                                  step={0.5}
                                  value={calKnownMm}
                                  onChange={(e) => setCalKnownMm(Math.max(0.5, parseFloat(e.target.value) || 1))}
                                  className="w-24 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white outline-none focus:border-amber-400"
                                />
                                <span className="text-slate-400">mm</span>
                                <button
                                  onClick={applyPhotoCalibration}
                                  className="ml-auto rounded-md bg-emerald-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                                >
                                  Apply Scale
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Opacity & Position */}
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-300">Photo Opacity</span>
                          <span className="font-mono text-sky-300">{Math.round(photo.opacity * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0.1}
                          max={0.95}
                          step={0.05}
                          value={photo.opacity}
                          onChange={(e) =>
                            setPhoto((p) => (p ? { ...p, opacity: parseFloat(e.target.value) } : null))
                          }
                          className="w-full"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400">Photo Width (mm)</span>
                          <input
                            type="number"
                            min={10}
                            max={600}
                            step={1}
                            value={photo.widthMm}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (!Number.isNaN(v)) {
                                setPhoto((p) => (p ? { ...p, widthMm: Math.max(5, v) } : null));
                              }
                            }}
                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white outline-none"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400">Rotation (°)</span>
                          <input
                            type="number"
                            step={1}
                            value={photo.rotationDeg}
                            onChange={(e) =>
                              setPhoto((p) =>
                                p ? { ...p, rotationDeg: parseFloat(e.target.value) || 0 } : null
                              )
                            }
                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white outline-none"
                          />
                        </label>
                      </div>

                      <button
                        onClick={() => setTool((t) => (t === 'movePhoto' ? 'draw' : 'movePhoto'))}
                        className={`flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                          tool === 'movePhoto'
                            ? 'bg-purple-500 text-white'
                            : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        <Hand className="h-3.5 w-3.5" />
                        <span>{tool === 'movePhoto' ? 'Done Moving Photo' : 'Drag Photo on Grid'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer Action Buttons */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-800 pt-3">
              <div className="text-[11px] text-slate-400">
                {validation.valid ? (
                  <span className="text-emerald-300">
                    Area: {(validation.areaMm2 / 100).toFixed(1)} cm²
                  </span>
                ) : (
                  <span className="text-amber-300">Need 3+ outline points</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={onClose}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  onClick={handleBuild}
                  disabled={!validation.valid}
                  className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isEditing ? 'Update 3D Part' : 'Create 3D Part'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
