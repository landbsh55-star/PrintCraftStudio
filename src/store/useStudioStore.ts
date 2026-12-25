import { create } from 'zustand';
import {
  OBJECT_COLORS,
  PRINTER_PRESETS,
  type ObjectMetrics,
  type PrinterPreset,
  type ProjectFileV1,
  type SceneObject,
  type ShapeKind,
  type ShapeParams,
  type StrengthMode,
  type Vec3,
} from '../types/scene';
import { SHAPE_CATALOG } from '../engine/shapeCatalog';
import {
  computeObjectMetrics,
  performBooleanCombine,
  performBooleanIntersect,
  performBooleanSubtract,
  performConvexHull,
  performCreateMountingFlange,
  performDecomposeLooseParts,
  performHollowShell,
  performMirrorObject,
  performResizeByDeltaOrTarget,
  performSmoothSolid,
  performSplitForPrinter,
  type FlangeOptions,
  type SplitOptions,
} from '../engine/manifoldEngine';

export type TransformMode = 'translate' | 'rotate' | 'scale';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  actionLabel?: string;
  actionPath?: string;
}

export interface SplitPreviewState {
  objectId: string;
  axis: 'x' | 'y' | 'z';
  offsetMm: number;
}

interface StudioState {
  engineReady: boolean;
  engineError: string | null;

  projectName: string;
  projectPath: string | null;
  dirty: boolean;

  objects: SceneObject[];
  selectedIds: string[];
  metricsMap: Record<string, ObjectMetrics>;

  historyPast: SceneObject[][];
  historyFuture: SceneObject[][];

  transformMode: TransformMode;
  snapMm: number; // 0 = free
  xrayMode: boolean;
  overhangMode: boolean;
  sectionCut: { enabled: boolean; axis: 'x' | 'y' | 'z'; positionMm: number };
  splitPreview: SplitPreviewState | null;
  cameraRequest: { type: 'iso' | 'top' | 'front' | 'right' | 'fit'; nonce: number } | null;

  printerId: string;
  customBed: Vec3;
  strengthMode: StrengthMode;

  toast: ToastMessage | null;

  // Actions
  setEngineReady: (ready: boolean, error?: string | null) => void;
  showToast: (
    text: string,
    tone?: ToastMessage['tone'],
    action?: { label: string; path: string }
  ) => void;
  clearToast: () => void;

  setTransformMode: (mode: TransformMode) => void;
  setSnapMm: (snap: number) => void;
  toggleXrayMode: () => void;
  toggleOverhangMode: () => void;
  setSectionCut: (patch: Partial<{ enabled: boolean; axis: 'x' | 'y' | 'z'; positionMm: number }>) => void;
  setSplitPreview: (preview: SplitPreviewState | null) => void;
  requestCamera: (type: 'iso' | 'top' | 'front' | 'right' | 'fit') => void;

  setPrinterId: (id: string) => void;
  setCustomBed: (bed: Vec3) => void;
  setStrengthMode: (mode: StrengthMode) => void;
  getActivePrinter: () => PrinterPreset;

  selectOnly: (id: string | null) => void;
  toggleSelect: (id: string) => void;
  selectAll: () => void;

  addShapeFromCatalog: (kind: ShapeKind) => void;
  addCustomObjects: (objs: SceneObject[], selectNew?: boolean, toastText?: string) => void;
  replaceGeneratorGroup: (groupId: string, newObjs: SceneObject[], toastText?: string) => void;
  updateObject: (id: string, patch: Partial<SceneObject>, recordUndo?: boolean) => void;
  updateObjectParams: (id: string, paramsPatch: Partial<ShapeParams>, recordUndo?: boolean) => void;
  pushUndoSnapshot: () => void;

  deleteSelected: () => void;
  duplicateSelected: () => void;
  toggleHoleSelected: () => void;
  dropSelectedToBed: () => void;
  dropAllToBed: () => void;
  centerSelectedOnBed: () => void;
  mirrorSelected: (axis: 'x' | 'y' | 'z') => void;
  rotateSelectedBy90: (axis: 'x' | 'y' | 'z') => void;
  autoArrangeOnBed: (gapMm?: number) => void;
  alignSelected: (
    mode: 'minX' | 'centerX' | 'maxX' | 'minY' | 'centerY' | 'maxY' | 'minZ' | 'centerZ' | 'maxZ' | 'stackZ'
  ) => void;

  combineSelected: () => void;
  subtractSelected: () => void;
  intersectSelected: () => void;
  hullSelected: () => void;
  smoothSelected: (smoothness: number, subdivisions: number) => void;
  separateSelectedLooseParts: () => void;
  resizeSelectedFit: (
    opts: { mode: 'delta'; deltaMm: number } | { mode: 'target'; targetAxis: 'x' | 'y' | 'z'; targetMm: number; uniform: boolean }
  ) => void;
  addFlangeToSelected: (opts: FlangeOptions, mergeWithPart: boolean) => void;
  hollowSelected: (wallThickness: number, openTop: boolean) => void;
  splitSelected: (opts: SplitOptions) => void;
  arraySelectedLinear: (countX: number, countY: number, spacingX: number, spacingY: number) => void;
  arraySelectedCircular: (count: number, radius: number) => void;

  undo: () => void;
  redo: () => void;

  newProject: () => void;
  serializeProject: () => ProjectFileV1;
  loadProject: (data: ProjectFileV1, filePath?: string | null) => void;
  markSaved: (name?: string, filePath?: string | null) => void;
  recomputeMetricsForIds: (ids?: string[]) => void;
}

/** Fast structural-sharing clone: keeps immutable heavy meshData arrays shared across Undo snapshots */
function cloneObjectLight(o: SceneObject): SceneObject {
  const { meshData, ...restParams } = o.params;
  return {
    ...o,
    position: { ...o.position },
    rotation: { ...o.rotation },
    scale: { ...o.scale },
    params: {
      ...JSON.parse(JSON.stringify(restParams)),
      ...(meshData ? { meshData } : {}),
    },
  };
}

function cloneObjects(objs: SceneObject[]): SceneObject[] {
  return objs.map(cloneObjectLight);
}

const AUTOSAVE_KEY = 'printcraft_autosave_draft_v1';

export function saveAutosaveDraft(project: ProjectFileV1): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const json = JSON.stringify({ savedAt: Date.now(), project });
    // Skip autosaving huge >3.5MB STL scenes so localStorage never stalls the UI
    if (json.length > 3_500_000) return;
    window.localStorage.setItem(AUTOSAVE_KEY, json);
  } catch {
    // ignore quota errors
  }
}

export function loadAutosaveDraft(): { savedAt: number; project: ProjectFileV1 } | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed?.project?.format === 'printcraft-project' &&
      Array.isArray(parsed.project.objects) &&
      parsed.project.objects.length > 0
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearAutosaveDraft(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(AUTOSAVE_KEY);
  } catch {
    // ignore
  }
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

let colorCursor = 0;
function nextColor(): string {
  const c = OBJECT_COLORS[colorCursor % OBJECT_COLORS.length];
  colorCursor++;
  return c;
}

function computeAllMetrics(objs: SceneObject[], engineReady: boolean): Record<string, ObjectMetrics> {
  if (!engineReady) return {};
  const map: Record<string, ObjectMetrics> = {};
  for (const o of objs) {
    try {
      map[o.id] = computeObjectMetrics(o);
    } catch {
      // ignore invalid transient state
    }
  }
  return map;
}

let toastSeq = 0;

export const useStudioStore = create<StudioState>((set, get) => ({
  engineReady: false,
  engineError: null,

  projectName: 'Untitled Project',
  projectPath: null,
  dirty: false,

  objects: [],
  selectedIds: [],
  metricsMap: {},

  historyPast: [],
  historyFuture: [],

  transformMode: 'translate',
  snapMm: 1,
  xrayMode: false,
  overhangMode: false,
  sectionCut: { enabled: false, axis: 'z', positionMm: 25 },
  splitPreview: null,
  cameraRequest: null,

  printerId: 'bambu-a1-mini',
  customBed: { x: 200, y: 200, z: 200 },
  strengthMode: 'balanced',

  toast: null,

  setEngineReady: (ready, error = null) => {
    set({ engineReady: ready, engineError: error });
    if (ready) {
      get().recomputeMetricsForIds();
    }
  },

  showToast: (text, tone = 'info', action) => {
    toastSeq += 1;
    set({
      toast: {
        id: toastSeq,
        text,
        tone,
        ...(action ? { actionLabel: action.label, actionPath: action.path } : {}),
      },
    });
  },

  clearToast: () => set({ toast: null }),

  setTransformMode: (mode) => set({ transformMode: mode }),
  setSnapMm: (snap) => set({ snapMm: snap }),
  toggleXrayMode: () => set((s) => ({ xrayMode: !s.xrayMode })),
  toggleOverhangMode: () => set((s) => ({ overhangMode: !s.overhangMode })),
  setSectionCut: (patch) => set((s) => ({ sectionCut: { ...s.sectionCut, ...patch } })),
  setSplitPreview: (preview) => set({ splitPreview: preview }),
  requestCamera: (type) => set({ cameraRequest: { type, nonce: Date.now() + Math.random() } }),

  setPrinterId: (id) => set({ printerId: id, dirty: true }),
  setCustomBed: (bed) =>
    set({
      customBed: {
        x: Math.max(50, Math.min(600, bed.x)),
        y: Math.max(50, Math.min(600, bed.y)),
        z: Math.max(50, Math.min(600, bed.z)),
      },
      dirty: true,
    }),
  setStrengthMode: (mode) => set({ strengthMode: mode, dirty: true }),

  getActivePrinter: () => {
    const s = get();
    if (s.printerId === 'custom') {
      return {
        id: 'custom',
        name: 'Custom Printer',
        bedX: s.customBed.x,
        bedY: s.customBed.y,
        bedZ: s.customBed.z,
        note: `${s.customBed.x} × ${s.customBed.y} × ${s.customBed.z} mm`,
      };
    }
    return PRINTER_PRESETS.find((p) => p.id === s.printerId) ?? PRINTER_PRESETS[0];
  },

  selectOnly: (id) => set({ selectedIds: id ? [id] : [] }),

  toggleSelect: (id) =>
    set((s) => {
      if (s.selectedIds.includes(id)) {
        return { selectedIds: s.selectedIds.filter((x) => x !== id) };
      }
      return { selectedIds: [...s.selectedIds, id] };
    }),

  selectAll: () => set((s) => ({ selectedIds: s.objects.filter((o) => !o.locked && o.visible).map((o) => o.id) })),

  pushUndoSnapshot: () => {
    set((s) => ({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
    }));
  },

  recomputeMetricsForIds: (ids) => {
    const s = get();
    if (!s.engineReady) return;
    const nextMap = { ...s.metricsMap };
    const targetIds = ids ? new Set(ids) : null;
    // Remove stale entries
    const liveIds = new Set(s.objects.map((o) => o.id));
    for (const key of Object.keys(nextMap)) {
      if (!liveIds.has(key)) delete nextMap[key];
    }
    for (const o of s.objects) {
      if (!targetIds || targetIds.has(o.id)) {
        try {
          nextMap[o.id] = computeObjectMetrics(o);
        } catch {
          // skip
        }
      }
    }
    set({ metricsMap: nextMap });
  },

  addShapeFromCatalog: (kind) => {
    const item = SHAPE_CATALOG.find((c) => c.kind === kind);
    if (!item) return;
    const s = get();
    const countOfKind = s.objects.filter((o) => o.kind === kind).length;
    // Offset slightly if bed center already occupied so new shapes don't stack invisibly
    const offset = (s.objects.length % 5) * 6 - 12;
    const newObj: SceneObject = {
      id: uid(kind),
      name: countOfKind === 0 ? item.label : `${item.label} ${countOfKind + 1}`,
      kind,
      isHole: Boolean(item.defaultIsHole),
      color: item.defaultColor ?? nextColor(),
      visible: true,
      locked: false,
      position: { x: s.objects.length === 0 ? 0 : offset, y: s.objects.length === 0 ? 0 : offset, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: JSON.parse(JSON.stringify(item.defaultParams)),
    };
    const nextObjects = [...s.objects, newObj];
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      selectedIds: [newObj.id],
      dirty: true,
    });
    get().recomputeMetricsForIds([newObj.id]);
    get().showToast(`Added ${newObj.name}`, 'info');
  },

  addCustomObjects: (objs, selectNew = true, toastText) => {
    if (objs.length === 0) return;
    const s = get();
    const nextObjects = [...s.objects, ...objs];
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      selectedIds: selectNew ? objs.map((o) => o.id) : s.selectedIds,
      dirty: true,
    });
    get().recomputeMetricsForIds(objs.map((o) => o.id));
    if (toastText) get().showToast(toastText, 'success');
  },

  replaceGeneratorGroup: (groupId, newObjs, toastText) => {
    if (newObjs.length === 0) return;
    const s = get();
    const existingGroup = s.objects.filter((o) => o.params.generatorMeta?.groupId === groupId);
    const oldPrimary =
      existingGroup.find((o) => o.params.generatorMeta?.role === 'primary') ?? existingGroup[0];

    // Preserve user color & placement nicely while keeping consistent groupId
    const adjusted = newObjs.map((o) => {
      const role = o.params.generatorMeta?.role ?? 'primary';
      const oldMatch = existingGroup.find((e) => e.params.generatorMeta?.role === role);
      return {
        ...o,
        color: oldMatch?.color ?? o.color,
        position:
          newObjs.length === 1 && oldPrimary
            ? { ...oldPrimary.position }
            : o.position,
        rotation:
          newObjs.length === 1 && oldPrimary
            ? { ...oldPrimary.rotation }
            : o.rotation,
        params: {
          ...o.params,
          generatorMeta: o.params.generatorMeta
            ? { ...o.params.generatorMeta, groupId }
            : undefined,
        },
      };
    });

    const nextObjects = [
      ...s.objects.filter((o) => o.params.generatorMeta?.groupId !== groupId),
      ...adjusted,
    ];
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      selectedIds: adjusted.map((o) => o.id),
      dirty: true,
    });
    get().recomputeMetricsForIds(adjusted.map((o) => o.id));
    if (toastText) get().showToast(toastText, 'success');
  },

  updateObject: (id, patch, recordUndo = false) => {
    const s = get();
    const past = recordUndo ? [...s.historyPast.slice(-59), cloneObjects(s.objects)] : s.historyPast;
    const nextObjects = s.objects.map((o) => (o.id === id ? { ...o, ...patch } : o));
    set({
      historyPast: past,
      historyFuture: recordUndo ? [] : s.historyFuture,
      objects: nextObjects,
      dirty: true,
    });
    get().recomputeMetricsForIds([id]);
  },

  updateObjectParams: (id, paramsPatch, recordUndo = false) => {
    const s = get();
    const past = recordUndo ? [...s.historyPast.slice(-59), cloneObjects(s.objects)] : s.historyPast;
    const nextObjects = s.objects.map((o) =>
      o.id === id ? { ...o, params: { ...o.params, ...paramsPatch } } : o
    );
    set({
      historyPast: past,
      historyFuture: recordUndo ? [] : s.historyFuture,
      objects: nextObjects,
      dirty: true,
    });
    get().recomputeMetricsForIds([id]);
  },

  deleteSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const sel = new Set(s.selectedIds);
    const nextObjects = s.objects.filter((o) => !sel.has(o.id) || o.locked);
    if (nextObjects.length === s.objects.length) return;
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      selectedIds: [],
      dirty: true,
    });
    get().recomputeMetricsForIds();
    get().showToast('Deleted selected part(s)', 'info');
  },

  duplicateSelected: () => {
    const s = get();
    const chosen = s.objects.filter((o) => s.selectedIds.includes(o.id));
    if (chosen.length === 0) return;
    const clones = chosen.map((o) => {
      const c: SceneObject = JSON.parse(JSON.stringify(o));
      c.id = uid(o.kind);
      c.name = `${o.name} Copy`;
      c.locked = false;
      c.position.x = Number((c.position.x + 12).toFixed(2));
      c.position.y = Number((c.position.y + 12).toFixed(2));
      return c;
    });
    const nextObjects = [...s.objects, ...clones];
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      selectedIds: clones.map((c) => c.id),
      dirty: true,
    });
    get().recomputeMetricsForIds(clones.map((c) => c.id));
    get().showToast(`Duplicated ${clones.length} part(s)`, 'info');
  },

  toggleHoleSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const sel = new Set(s.selectedIds);
    const nextObjects = s.objects.map((o) =>
      sel.has(o.id) && !o.locked ? { ...o, isHole: !o.isHole } : o
    );
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      dirty: true,
    });
    get().showToast('Toggled Solid / Hole mode', 'info');
  },

  dropSelectedToBed: () => {
    const s = get();
    const targetIds = s.selectedIds.length > 0 ? s.selectedIds : s.objects.map((o) => o.id);
    if (targetIds.length === 0) return;
    const setIds = new Set(targetIds);
    let changed = false;
    const nextObjects = s.objects.map((o) => {
      if (!setIds.has(o.id) || o.locked) return o;
      const m = s.metricsMap[o.id];
      if (!m) return o;
      const deltaZ = -m.min.z;
      if (Math.abs(deltaZ) < 0.005) return o;
      changed = true;
      return {
        ...o,
        position: { ...o.position, z: Number((o.position.z + deltaZ).toFixed(3)) },
      };
    });
    if (!changed) {
      get().showToast('Already resting flat on the bed', 'info');
      return;
    }
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      dirty: true,
    });
    get().recomputeMetricsForIds(targetIds);
    get().showToast('Dropped flat onto print bed (Z = 0)', 'success');
  },

  dropAllToBed: () => {
    const s = get();
    const targetIds = s.objects.filter((o) => o.visible && !o.isHole && !o.locked).map((o) => o.id);
    if (targetIds.length === 0) return;
    const setIds = new Set(targetIds);
    const nextObjects = s.objects.map((o) => {
      if (!setIds.has(o.id)) return o;
      const m = s.metricsMap[o.id];
      if (!m) return o;
      return { ...o, position: { ...o.position, z: Number((o.position.z - m.min.z).toFixed(3)) } };
    });
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      dirty: true,
    });
    get().recomputeMetricsForIds(targetIds);
    get().showToast('Dropped all solids onto the bed', 'success');
  },

  centerSelectedOnBed: () => {
    const s = get();
    const targetIds = s.selectedIds.length > 0 ? s.selectedIds : s.objects.map((o) => o.id);
    if (targetIds.length === 0) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const id of targetIds) {
      const m = s.metricsMap[id];
      if (!m) continue;
      minX = Math.min(minX, m.min.x);
      maxX = Math.max(maxX, m.max.x);
      minY = Math.min(minY, m.min.y);
      maxY = Math.max(maxY, m.max.y);
    }
    if (!Number.isFinite(minX)) return;
    const dx = -(minX + maxX) / 2;
    const dy = -(minY + maxY) / 2;
    const setIds = new Set(targetIds);
    const nextObjects = s.objects.map((o) =>
      setIds.has(o.id) && !o.locked
        ? {
            ...o,
            position: {
              ...o.position,
              x: Number((o.position.x + dx).toFixed(3)),
              y: Number((o.position.y + dy).toFixed(3)),
            },
          }
        : o
    );
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      dirty: true,
    });
    get().recomputeMetricsForIds(targetIds);
    get().showToast('Centered on print bed', 'success');
  },

  mirrorSelected: (axis) => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const sel = new Set(s.selectedIds);
    const nextObjects = s.objects.map((o) => {
      if (!sel.has(o.id) || o.locked) return o;
      const res = performMirrorObject(o, axis);
      if (!res) return o;
      return {
        ...o,
        kind: 'customMesh' as const,
        position: res.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: res.meshData },
      };
    });
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      dirty: true,
    });
    get().recomputeMetricsForIds(s.selectedIds);
    get().showToast(`Mirrored cleanly across ${axis.toUpperCase()} axis`, 'success');
  },

  rotateSelectedBy90: (axis) => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const sel = new Set(s.selectedIds);
    const nextObjects = s.objects.map((o) => {
      if (!sel.has(o.id) || o.locked) return o;
      const rot = { ...o.rotation };
      rot[axis] = (rot[axis] + 90) % 360;
      return { ...o, rotation: rot };
    });
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      dirty: true,
    });
    get().recomputeMetricsForIds(s.selectedIds);
    // Keep resting cleanly on bed after rotating
    get().dropSelectedToBed();
    get().showToast(`Rotated 90° around ${axis.toUpperCase()} & dropped flat on bed`, 'info');
  },

  autoArrangeOnBed: (gapMm = 8) => {
    const s = get();
    const solids = s.objects.filter((o) => o.visible && !o.isHole && !o.locked);
    if (solids.length === 0) return;
    const printer = s.getActivePrinter();
    const maxRowW = Math.max(80, printer.bedX - 8);

    // Shelf-pack items sorted tallest/deepest first
    const items = solids
      .map((o) => ({ obj: o, m: s.metricsMap[o.id] }))
      .filter((x) => Boolean(x.m))
      .sort((a, b) => b.m.size.y - a.m.size.y);

    let cursorX = 0;
    let cursorY = 0;
    let rowDepth = 0;
    const placements = new Map<string, { targetMinX: number; targetMinY: number }>();

    let totalMaxX = 0;
    let totalMaxY = 0;
    for (const item of items) {
      const w = item.m.size.x;
      const d = item.m.size.y;
      if (cursorX > 0 && cursorX + w > maxRowW) {
        cursorX = 0;
        cursorY += rowDepth + gapMm;
        rowDepth = 0;
      }
      placements.set(item.obj.id, { targetMinX: cursorX, targetMinY: cursorY });
      totalMaxX = Math.max(totalMaxX, cursorX + w);
      totalMaxY = Math.max(totalMaxY, cursorY + d);
      cursorX += w + gapMm;
      rowDepth = Math.max(rowDepth, d);
    }

    const shiftX = -totalMaxX / 2;
    const shiftY = -totalMaxY / 2;

    const nextObjects = s.objects.map((o) => {
      const pl = placements.get(o.id);
      const m = s.metricsMap[o.id];
      if (!pl || !m) return o;
      const dx = pl.targetMinX + shiftX - m.min.x;
      const dy = pl.targetMinY + shiftY - m.min.y;
      const dz = -m.min.z;
      return {
        ...o,
        position: {
          x: Number((o.position.x + dx).toFixed(2)),
          y: Number((o.position.y + dy).toFixed(2)),
          z: Number((o.position.z + dz).toFixed(2)),
        },
      };
    });

    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      dirty: true,
    });
    get().recomputeMetricsForIds(solids.map((o) => o.id));
    get().requestCamera('fit');
    get().showToast(`Auto-arranged ${solids.length} part(s) neatly on the bed!`, 'success');
  },

  alignSelected: (mode) => {
    const s = get();
    const chosen = s.objects.filter((o) => s.selectedIds.includes(o.id) && !o.locked);
    if (chosen.length < 2) {
      get().showToast('Select 2 or more parts (Shift+Click) to align them', 'warning');
      return;
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const o of chosen) {
      const m = s.metricsMap[o.id];
      if (!m) continue;
      minX = Math.min(minX, m.min.x);
      maxX = Math.max(maxX, m.max.x);
      minY = Math.min(minY, m.min.y);
      maxY = Math.max(maxY, m.max.y);
      minZ = Math.min(minZ, m.min.z);
      maxZ = Math.max(maxZ, m.max.z);
    }
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const midZ = (minZ + maxZ) / 2;

    const chosenMap = new Map<string, Vec3>();
    if (mode === 'stackZ') {
      // Stack second+ parts cleanly on top of first part
      const firstM = s.metricsMap[chosen[0].id];
      let cursorZ = firstM ? firstM.max.z : 0;
      for (let i = 1; i < chosen.length; i++) {
        const o = chosen[i];
        const m = s.metricsMap[o.id];
        if (!m) continue;
        const dz = cursorZ - m.min.z;
        chosenMap.set(o.id, { x: o.position.x, y: o.position.y, z: Number((o.position.z + dz).toFixed(3)) });
        cursorZ += m.size.z;
      }
    } else {
      for (const o of chosen) {
        const m = s.metricsMap[o.id];
        if (!m) continue;
        let dx = 0, dy = 0, dz = 0;
        if (mode === 'minX') dx = minX - m.min.x;
        if (mode === 'centerX') dx = midX - (m.min.x + m.max.x) / 2;
        if (mode === 'maxX') dx = maxX - m.max.x;
        if (mode === 'minY') dy = minY - m.min.y;
        if (mode === 'centerY') dy = midY - (m.min.y + m.max.y) / 2;
        if (mode === 'maxY') dy = maxY - m.max.y;
        if (mode === 'minZ') dz = minZ - m.min.z;
        if (mode === 'centerZ') dz = midZ - (m.min.z + m.max.z) / 2;
        if (mode === 'maxZ') dz = maxZ - m.max.z;
        chosenMap.set(o.id, {
          x: Number((o.position.x + dx).toFixed(3)),
          y: Number((o.position.y + dy).toFixed(3)),
          z: Number((o.position.z + dz).toFixed(3)),
        });
      }
    }

    const nextObjects = s.objects.map((o) => (chosenMap.has(o.id) ? { ...o, position: chosenMap.get(o.id)! } : o));
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      dirty: true,
    });
    get().recomputeMetricsForIds(chosen.map((o) => o.id));
    get().showToast(mode === 'stackZ' ? 'Stacked parts vertically' : 'Aligned selected parts', 'success');
  },

  combineSelected: () => {
    const s = get();
    const targets = s.selectedIds.length >= 2
      ? s.objects.filter((o) => s.selectedIds.includes(o.id))
      : s.objects.filter((o) => o.visible);

    if (targets.length < 2) {
      get().showToast('Select 2 or more parts (or add a Hole) to Combine / Apply Holes', 'warning');
      return;
    }

    try {
      const result = performBooleanCombine(targets);
      if (!result) {
        get().showToast('Nothing remained after cutting — check your Hole placement', 'warning');
        return;
      }
      const firstSolid = targets.find((o) => !o.isHole) ?? targets[0];
      const combinedObj: SceneObject = {
        id: uid('combined'),
        name: `${firstSolid.name} (Combined)`,
        kind: 'customMesh',
        isHole: false,
        color: firstSolid.color,
        visible: true,
        locked: false,
        position: result.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: result.meshData },
      };
      const targetIdSet = new Set(targets.map((t) => t.id));
      const nextObjects = [...s.objects.filter((o) => !targetIdSet.has(o.id)), combinedObj];
      set({
        historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
        historyFuture: [],
        objects: nextObjects,
        selectedIds: [combinedObj.id],
        dirty: true,
      });
      get().recomputeMetricsForIds([combinedObj.id]);
      get().showToast(`Combined ${targets.length} parts into a watertight solid`, 'success');
    } catch (err: any) {
      get().showToast(`Combine failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  },

  subtractSelected: () => {
    const s = get();
    if (s.selectedIds.length < 2) {
      get().showToast('Select base part first, then Shift+Click cutter part(s) to Cut', 'warning');
      return;
    }
    const ordered = s.selectedIds
      .map((id) => s.objects.find((o) => o.id === id))
      .filter((o): o is SceneObject => Boolean(o));
    if (ordered.length < 2) return;

    try {
      const [base, ...cutters] = ordered;
      const result = performBooleanSubtract(base, cutters);
      if (!result) {
        get().showToast('The cut removed the entire shape — try moving the cutter', 'warning');
        return;
      }
      const newObj: SceneObject = {
        id: uid('cut'),
        name: `${base.name} (Cut)`,
        kind: 'customMesh',
        isHole: false,
        color: base.color,
        visible: true,
        locked: false,
        position: result.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: result.meshData },
      };
      const removeSet = new Set(ordered.map((o) => o.id));
      const nextObjects = [...s.objects.filter((o) => !removeSet.has(o.id)), newObj];
      set({
        historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
        historyFuture: [],
        objects: nextObjects,
        selectedIds: [newObj.id],
        dirty: true,
      });
      get().recomputeMetricsForIds([newObj.id]);
      get().showToast(`Cut ${cutters.length} shape(s) out of "${base.name}"`, 'success');
    } catch (err: any) {
      get().showToast(`Cut failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  },

  intersectSelected: () => {
    const s = get();
    const chosen = s.objects.filter((o) => s.selectedIds.includes(o.id));
    if (chosen.length < 2) {
      get().showToast('Select 2 or more overlapping parts to keep only their overlap', 'warning');
      return;
    }
    try {
      const result = performBooleanIntersect(chosen);
      if (!result) {
        get().showToast('Those parts do not overlap', 'warning');
        return;
      }
      const newObj: SceneObject = {
        id: uid('inter'),
        name: `${chosen[0].name} (Overlap)`,
        kind: 'customMesh',
        isHole: false,
        color: chosen[0].color,
        visible: true,
        locked: false,
        position: result.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: result.meshData },
      };
      const removeSet = new Set(chosen.map((o) => o.id));
      const nextObjects = [...s.objects.filter((o) => !removeSet.has(o.id)), newObj];
      set({
        historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
        historyFuture: [],
        objects: nextObjects,
        selectedIds: [newObj.id],
        dirty: true,
      });
      get().recomputeMetricsForIds([newObj.id]);
      get().showToast('Kept overlapping solid region', 'success');
    } catch (err: any) {
      get().showToast(`Intersect failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  },

  hullSelected: () => {
    const s = get();
    const chosen = s.objects.filter((o) => s.selectedIds.includes(o.id) && !o.isHole);
    if (chosen.length < 2) {
      get().showToast('Select 2 or more solids (Shift+Click) to Wrap / Bridge them together', 'warning');
      return;
    }
    try {
      const res = performConvexHull(chosen);
      if (!res) return;
      const newObj: SceneObject = {
        id: uid('hull'),
        name: `${chosen[0].name} (Wrapped)`,
        kind: 'customMesh',
        isHole: false,
        color: chosen[0].color,
        visible: true,
        locked: false,
        position: res.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: res.meshData },
      };
      const rem = new Set(chosen.map((o) => o.id));
      set({
        historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
        historyFuture: [],
        objects: [...s.objects.filter((o) => !rem.has(o.id)), newObj],
        selectedIds: [newObj.id],
        dirty: true,
      });
      get().recomputeMetricsForIds([newObj.id]);
      get().showToast(`Wrapped ${chosen.length} parts into one smooth solid!`, 'success');
    } catch (err: any) {
      get().showToast(`Wrap / Bridge failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  },

  smoothSelected: (smoothness, subdivisions) => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    const target = s.objects.find((o) => o.id === s.selectedIds[0]);
    if (!target) return;
    try {
      const res = performSmoothSolid(target, smoothness, subdivisions);
      if (!res) return;
      const nextObj: SceneObject = {
        ...target,
        id: uid('smooth'),
        name: `${target.name} (Smoothed)`,
        kind: 'customMesh',
        position: res.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: res.meshData },
      };
      set({
        historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
        historyFuture: [],
        objects: s.objects.map((o) => (o.id === target.id ? nextObj : o)),
        selectedIds: [nextObj.id],
        dirty: true,
      });
      get().recomputeMetricsForIds([nextObj.id]);
      get().showToast('Smoothed & rounded solid edges!', 'success');
    } catch (err: any) {
      get().showToast(`Smooth failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  },

  separateSelectedLooseParts: () => {
    const s = get();
    if (s.selectedIds.length !== 1) {
      get().showToast('Select 1 part to separate disconnected pieces', 'warning');
      return;
    }
    const target = s.objects.find((o) => o.id === s.selectedIds[0]);
    if (!target) return;
    try {
      const pieces = performDecomposeLooseParts(target);
      if (pieces.length <= 1) {
        get().showToast('That part is already 1 single connected piece', 'info');
        return;
      }
      const created: SceneObject[] = pieces.map((p, idx) => ({
        id: uid('piece'),
        name: `${target.name} #${idx + 1}`,
        kind: 'customMesh',
        isHole: target.isHole,
        color: idx === 0 ? target.color : nextColor(),
        visible: true,
        locked: false,
        position: p.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: p.meshData },
      }));
      set({
        historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
        historyFuture: [],
        objects: [...s.objects.filter((o) => o.id !== target.id), ...created],
        selectedIds: created.map((c) => c.id),
        dirty: true,
      });
      get().recomputeMetricsForIds(created.map((c) => c.id));
      get().showToast(`Separated into ${created.length} independent parts!`, 'success');
    } catch (err: any) {
      get().showToast(`Separate failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  },

  resizeSelectedFit: (opts) => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    const target = s.objects.find((o) => o.id === s.selectedIds[0]);
    if (!target) return;
    try {
      const res = performResizeByDeltaOrTarget(target, opts);
      if (!res) return;
      const nextObj: SceneObject = {
        ...target,
        id: uid('fit'),
        kind: 'customMesh',
        position: res.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: res.meshData },
      };
      set({
        historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
        historyFuture: [],
        objects: s.objects.map((o) => (o.id === target.id ? nextObj : o)),
        selectedIds: [nextObj.id],
        dirty: true,
      });
      get().recomputeMetricsForIds([nextObj.id]);
      get().showToast('Resized part to exact fit!', 'success');
    } catch (err: any) {
      get().showToast(`Resize failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  },

  addFlangeToSelected: (opts, mergeWithPart) => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    const target = s.objects.find((o) => o.id === s.selectedIds[0]);
    if (!target) return;
    try {
      const flangeRes = performCreateMountingFlange(target, opts);
      if (!flangeRes) return;
      const flangeObj: SceneObject = {
        id: uid('flange'),
        name: `${target.name} Mount Flange`,
        kind: 'customMesh',
        isHole: false,
        color: '#f59e0b',
        visible: true,
        locked: false,
        position: flangeRes.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: flangeRes.meshData },
      };
      if (mergeWithPart) {
        const merged = performBooleanCombine([target, flangeObj]);
        if (merged) {
          const fused: SceneObject = {
            ...target,
            id: uid('mounted'),
            name: `${target.name} (Mounted)`,
            kind: 'customMesh',
            position: merged.position,
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
            params: { meshData: merged.meshData },
          };
          set({
            historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
            historyFuture: [],
            objects: s.objects.map((o) => (o.id === target.id ? fused : o)),
            selectedIds: [fused.id],
            dirty: true,
          });
          get().recomputeMetricsForIds([fused.id]);
          get().showToast(`Added & fused ${opts.placement} mounting flange with ${opts.screwSize} holes!`, 'success');
          return;
        }
      }
      set({
        historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
        historyFuture: [],
        objects: [...s.objects, flangeObj],
        selectedIds: [flangeObj.id],
        dirty: true,
      });
      get().recomputeMetricsForIds([flangeObj.id]);
      get().showToast(`Added ${opts.placement} mounting flange with ${opts.screwSize} screw holes!`, 'success');
    } catch (err: any) {
      get().showToast(`Mounting flange failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  },

  hollowSelected: (wallThickness, openTop) => {
    const s = get();
    if (s.selectedIds.length !== 1) {
      get().showToast('Select a single solid part to hollow out', 'warning');
      return;
    }
    const target = s.objects.find((o) => o.id === s.selectedIds[0]);
    if (!target || target.isHole) return;

    try {
      const res = performHollowShell(target, wallThickness, openTop);
      if (!res) {
        get().showToast('Part is too small for that wall thickness — try a thinner wall', 'warning');
        return;
      }
      const nextObj: SceneObject = {
        ...target,
        id: uid('hollow'),
        name: `${target.name} (Hollow ${wallThickness}mm)`,
        kind: 'customMesh',
        position: res.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: res.meshData },
      };
      const nextObjects = s.objects.map((o) => (o.id === target.id ? nextObj : o));
      set({
        historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
        historyFuture: [],
        objects: nextObjects,
        selectedIds: [nextObj.id],
        dirty: true,
      });
      get().recomputeMetricsForIds([nextObj.id]);
      get().showToast(`Hollowed with ${wallThickness} mm walls`, 'success');
    } catch (err: any) {
      get().showToast(`Hollow failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  },

  splitSelected: (opts) => {
    const s = get();
    if (s.selectedIds.length !== 1) {
      get().showToast('Select 1 part to Split for Printer', 'warning');
      return;
    }
    const target = s.objects.find((o) => o.id === s.selectedIds[0]);
    if (!target) return;

    try {
      const res = performSplitForPrinter(target, opts);
      if (!res) {
        get().showToast('Cut plane missed the part — adjust the cut position', 'warning');
        return;
      }
      const partA: SceneObject = {
        id: uid('splitA'),
        name: `${target.name} (Part A)`,
        kind: 'customMesh',
        isHole: target.isHole,
        color: target.color,
        visible: true,
        locked: false,
        position: res.partA.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: res.partA.meshData },
      };
      const partB: SceneObject = {
        id: uid('splitB'),
        name: `${target.name} (Part B)`,
        kind: 'customMesh',
        isHole: target.isHole,
        color: nextColor(),
        visible: true,
        locked: false,
        position: res.partB.position,
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData: res.partB.meshData },
      };
      const nextObjects = [...s.objects.filter((o) => o.id !== target.id), partA, partB];
      set({
        historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
        historyFuture: [],
        objects: nextObjects,
        selectedIds: [partA.id, partB.id],
        dirty: true,
      });
      get().recomputeMetricsForIds([partA.id, partB.id]);
      get().showToast(
        opts.connector === 'none'
          ? 'Split part cleanly into 2 printable pieces'
          : `Split into 2 interlocking pieces (${opts.connector})`,
        'success'
      );
    } catch (err: any) {
      get().showToast(`Split failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  },

  arraySelectedLinear: (countX, countY, spacingX, spacingY) => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    const base = s.objects.find((o) => o.id === s.selectedIds[0]);
    if (!base) return;
    const cx = Math.max(1, Math.min(12, Math.round(countX)));
    const cy = Math.max(1, Math.min(12, Math.round(countY)));
    const clones: SceneObject[] = [];
    for (let ix = 0; ix < cx; ix++) {
      for (let iy = 0; iy < cy; iy++) {
        if (ix === 0 && iy === 0) continue;
        const c: SceneObject = JSON.parse(JSON.stringify(base));
        c.id = uid('arr');
        c.name = `${base.name} (${ix + 1},${iy + 1})`;
        c.locked = false;
        c.position.x = Number((base.position.x + ix * spacingX).toFixed(3));
        c.position.y = Number((base.position.y + iy * spacingY).toFixed(3));
        clones.push(c);
      }
    }
    if (clones.length === 0) return;
    const nextObjects = [...s.objects, ...clones];
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      selectedIds: [base.id, ...clones.map((c) => c.id)],
      dirty: true,
    });
    get().recomputeMetricsForIds(clones.map((c) => c.id));
    get().showToast(`Created ${cx}×${cy} grid pattern (${clones.length + 1} total)`, 'success');
  },

  arraySelectedCircular: (count, radius) => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    const base = s.objects.find((o) => o.id === s.selectedIds[0]);
    if (!base) return;
    const n = Math.max(2, Math.min(24, Math.round(count)));
    const r = Math.max(0, radius);
    const cx = base.position.x;
    const cy = base.position.y;
    const placed: SceneObject[] = [];
    for (let i = 0; i < n; i++) {
      const ang = (i * Math.PI * 2) / n;
      const deg = (i * 360) / n;
      const c: SceneObject = JSON.parse(JSON.stringify(base));
      c.id = i === 0 ? base.id : uid('rad');
      c.name = i === 0 ? base.name : `${base.name} #${i + 1}`;
      c.locked = false;
      c.position.x = Number((cx + Math.cos(ang) * r).toFixed(3));
      c.position.y = Number((cy + Math.sin(ang) * r).toFixed(3));
      c.rotation.z = Number(((base.rotation.z + deg) % 360).toFixed(2));
      placed.push(c);
    }
    const nextObjects = [...s.objects.filter((o) => o.id !== base.id), ...placed];
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: [],
      objects: nextObjects,
      selectedIds: placed.map((p) => p.id),
      dirty: true,
    });
    get().recomputeMetricsForIds(placed.map((p) => p.id));
    get().showToast(`Created circular pattern (${n} copies)`, 'success');
  },

  undo: () => {
    const s = get();
    if (s.historyPast.length === 0) return;
    const previous = s.historyPast[s.historyPast.length - 1];
    const nextPast = s.historyPast.slice(0, -1);
    const prevIds = new Set(previous.map((o) => o.id));
    set({
      historyPast: nextPast,
      historyFuture: [cloneObjects(s.objects), ...s.historyFuture.slice(0, 59)],
      objects: previous,
      selectedIds: s.selectedIds.filter((id) => prevIds.has(id)),
      dirty: true,
      metricsMap: computeAllMetrics(previous, s.engineReady),
    });
    get().showToast('Undid last action', 'info');
  },

  redo: () => {
    const s = get();
    if (s.historyFuture.length === 0) return;
    const next = s.historyFuture[0];
    const nextFuture = s.historyFuture.slice(1);
    const nextIds = new Set(next.map((o) => o.id));
    set({
      historyPast: [...s.historyPast.slice(-59), cloneObjects(s.objects)],
      historyFuture: nextFuture,
      objects: next,
      selectedIds: s.selectedIds.filter((id) => nextIds.has(id)),
      dirty: true,
      metricsMap: computeAllMetrics(next, s.engineReady),
    });
    get().showToast('Redid action', 'info');
  },

  newProject: () => {
    set({
      projectName: 'Untitled Project',
      projectPath: null,
      dirty: false,
      objects: [],
      selectedIds: [],
      metricsMap: {},
      historyPast: [],
      historyFuture: [],
    });
    get().showToast('Started a fresh build plate', 'info');
  },

  serializeProject: () => {
    const s = get();
    return {
      format: 'printcraft-project',
      version: 1,
      name: s.projectName,
      printerId: s.printerId,
      customBed: s.customBed,
      strengthMode: s.strengthMode,
      objects: cloneObjects(s.objects),
    };
  },

  loadProject: (data, filePath = null) => {
    if (!data || data.format !== 'printcraft-project' || !Array.isArray(data.objects)) {
      get().showToast('Invalid project file', 'error');
      return;
    }
    const s = get();
    set({
      projectName: data.name || 'Loaded Project',
      projectPath: filePath,
      printerId: data.printerId || 'bambu-a1-mini',
      customBed: data.customBed || { x: 200, y: 200, z: 200 },
      strengthMode: data.strengthMode || 'balanced',
      objects: cloneObjects(data.objects),
      selectedIds: [],
      historyPast: [],
      historyFuture: [],
      dirty: false,
      metricsMap: computeAllMetrics(data.objects, s.engineReady),
    });
    get().requestCamera('fit');
    get().showToast(`Opened "${data.name || 'Project'}"`, 'success');
  },

  markSaved: (name, filePath) =>
    set((s) => ({
      projectName: name ?? s.projectName,
      projectPath: filePath !== undefined ? filePath : s.projectPath,
      dirty: false,
    })),
}));
