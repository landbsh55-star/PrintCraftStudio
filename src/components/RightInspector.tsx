import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  Copy,
  Crosshair,
  Info,
  PencilRuler,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { analyzePrintability } from '../engine/printability';
import {
  OBJECT_COLORS,
  type FitTolerance,
  type SceneObject,
  type ShapeParams,
  type StrengthMode,
} from '../types/scene';

interface RightInspectorProps {
  onOpenSplit: () => void;
  onEditSketch: (obj: SceneObject) => void;
  onEditGenerator: (obj: SceneObject) => void;
}

const NumField: React.FC<{
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, unit = 'mm', onChange }) => (
  <label className="flex flex-col gap-1">
    <span className="text-[10px] font-medium text-slate-400">{label}</span>
    <div className="flex items-center rounded-lg border border-slate-700/80 bg-slate-950 px-2 py-1 focus-within:border-sky-400">
      <input
        type="number"
        value={Number.isFinite(value) ? Number(value.toFixed(2)) : 0}
        min={min}
        max={max}
        step={step}
        onFocus={() => useStudioStore.getState().pushUndoSnapshot()}
        onChange={(e) => {
          const n = parseFloat(e.target.value);
          if (!Number.isNaN(n)) onChange(n);
        }}
        className="w-full bg-transparent text-xs text-slate-100 outline-none"
      />
      {unit && <span className="ml-1 text-[10px] text-slate-500">{unit}</span>}
    </div>
  </label>
);

const SliderParam: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, unit = 'mm', onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-xs">
      <span className="text-slate-300">{label}</span>
      <div className="flex items-center gap-1">
        <input
          type="number"
          value={Number(value.toFixed(2))}
          min={min}
          max={max * 3}
          step={step}
          onFocus={() => useStudioStore.getState().pushUndoSnapshot()}
          onChange={(e) => {
            const n = parseFloat(e.target.value);
            if (!Number.isNaN(n)) onChange(Math.max(min, n));
          }}
          className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right text-xs text-sky-300 outline-none focus:border-sky-400"
        />
        <span className="text-[10px] text-slate-500">{unit}</span>
      </div>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={Math.min(max, Math.max(min, value))}
      onPointerDown={() => useStudioStore.getState().pushUndoSnapshot()}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="h-1.5 w-full cursor-pointer"
    />
  </div>
);

export const RightInspector: React.FC<RightInspectorProps> = ({
  onOpenSplit,
  onEditSketch,
  onEditGenerator,
}) => {
  const objects = useStudioStore((s) => s.objects);
  const selectedIds = useStudioStore((s) => s.selectedIds);
  const metricsMap = useStudioStore((s) => s.metricsMap);
  const printerId = useStudioStore((s) => s.printerId);
  const customBed = useStudioStore((s) => s.customBed);
  const strengthMode = useStudioStore((s) => s.strengthMode);

  const getActivePrinter = useStudioStore((s) => s.getActivePrinter);
  const setCustomBed = useStudioStore((s) => s.setCustomBed);
  const setStrengthMode = useStudioStore((s) => s.setStrengthMode);
  const updateObject = useStudioStore((s) => s.updateObject);
  const updateObjectParams = useStudioStore((s) => s.updateObjectParams);
  const pushUndoSnapshot = useStudioStore((s) => s.pushUndoSnapshot);
  const dropSelectedToBed = useStudioStore((s) => s.dropSelectedToBed);
  const dropAllToBed = useStudioStore((s) => s.dropAllToBed);
  const centerSelectedOnBed = useStudioStore((s) => s.centerSelectedOnBed);
  const rotateSelectedBy90 = useStudioStore((s) => s.rotateSelectedBy90);
  const duplicateSelected = useStudioStore((s) => s.duplicateSelected);
  const deleteSelected = useStudioStore((s) => s.deleteSelected);
  const selectOnly = useStudioStore((s) => s.selectOnly);

  const selectedObj: SceneObject | null =
    selectedIds.length === 1 ? objects.find((o) => o.id === selectedIds[0]) ?? null : null;
  const selectedMetrics = selectedObj ? metricsMap[selectedObj.id] : undefined;

  const printer = getActivePrinter();
  const maxX = Math.max(180, printer.bedX);
  const maxY = Math.max(180, printer.bedY);
  const maxZ = Math.max(180, printer.bedZ);
  const report = useMemo(
    () => analyzePrintability(objects, metricsMap, printer, strengthMode),
    [objects, metricsMap, printer, strengthMode]
  );

  const setP = (patch: Partial<ShapeParams>, recordUndo = false) => {
    if (!selectedObj) return;
    updateObjectParams(selectedObj.id, patch, recordUndo);
  };

  const renderShapeControls = (obj: SceneObject) => {
    const p = obj.params;
    switch (obj.kind) {
      case 'box':
      case 'wedge':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Width (X)" value={p.width ?? 40} min={1} max={maxX} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Depth (Y)" value={p.depth ?? 30} min={1} max={maxY} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Height (Z)" value={p.height ?? 20} min={1} max={maxZ} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'roundedBox':
      case 'filletBlock':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Width (X)" value={p.width ?? 50} min={6} max={maxX} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Depth (Y)" value={p.depth ?? 36} min={6} max={maxY} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Height (Z)" value={p.height ?? 20} min={4} max={maxZ} onChange={(v) => setP({ height: v })} />
            <SliderParam
              label={obj.kind === 'filletBlock' ? '3D Edge Roundness' : 'Corner Roundness'}
              value={p.cornerRadius ?? 5}
              min={obj.kind === 'filletBlock' ? 1 : 0}
              max={25}
              step={0.5}
              onChange={(v) => setP({ cornerRadius: v })}
            />
          </div>
        );

      case 'chamferBox':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Width (X)" value={p.width ?? 45} min={6} max={maxX} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Depth (Y)" value={p.depth ?? 35} min={6} max={maxY} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Height (Z)" value={p.height ?? 22} min={4} max={maxZ} onChange={(v) => setP({ height: v })} />
            <SliderParam label="45° Bevel Size" value={p.bevel ?? 3} min={0.5} max={16} step={0.5} onChange={(v) => setP({ bevel: v })} />
          </div>
        );

      case 'cylinder':
      case 'halfCylinder':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Diameter" value={p.diameter ?? 24} min={2} max={maxX} step={0.5} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Height" value={p.height ?? 30} min={1} max={maxZ} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'tube':
      case 'washer':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Outer Diameter" value={p.diameter ?? 30} min={4} max={maxX} step={0.5} onChange={(v) => setP({ diameter: v })} />
            <SliderParam
              label="Inner Hole Diameter"
              value={p.innerDiameter ?? 22}
              min={1}
              max={Math.max(2, (p.diameter ?? 30) - 1)}
              step={0.5}
              onChange={(v) => setP({ innerDiameter: v })}
            />
            <SliderParam label="Height / Thickness" value={p.height ?? 30} min={0.8} max={maxZ} step={0.5} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'pyramid':
      case 'diamond':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Sides" value={p.sides ?? (obj.kind === 'diamond' ? 8 : 4)} min={3} max={12} step={1} unit="" onChange={(v) => setP({ sides: Math.round(v) })} />
            <SliderParam label="Diameter" value={p.diameter ?? 34} min={4} max={180} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Height" value={p.height ?? 28} min={4} max={180} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'cradle':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Inside Diameter (Tool Size)" value={p.innerDiameter ?? 44} min={8} max={140} step={1} onChange={(v) => setP({ innerDiameter: v })} />
            <SliderParam label="Wall Thickness" value={p.wallThickness ?? 5} min={2} max={16} step={0.5} onChange={(v) => setP({ wallThickness: v })} />
            <SliderParam label="Wrap Arc Angle" value={p.arcAngle ?? 200} min={60} max={300} step={5} unit="°" onChange={(v) => setP({ arcAngle: v })} />
            <SliderParam label="Cradle Length (Depth)" value={p.depth ?? 36} min={6} max={170} onChange={(v) => setP({ depth: v })} />
          </div>
        );

      case 'curvedElbow':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Outer Diameter" value={p.diameter ?? 20} min={4} max={80} step={0.5} onChange={(v) => setP({ diameter: v })} />
            <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200">
              <span>Hollow Pipe (Uncheck = Solid Arm)</span>
              <input
                type="checkbox"
                checked={p.hollow !== false}
                onChange={(e) => setP({ hollow: e.target.checked })}
                className="h-4 w-4 accent-sky-500"
              />
            </label>
            {p.hollow !== false && (
              <SliderParam
                label="Inner Hole Diameter"
                value={p.innerDiameter ?? 12}
                min={2}
                max={Math.max(3, (p.diameter ?? 20) - 2)}
                step={0.5}
                onChange={(v) => setP({ innerDiameter: v })}
              />
            )}
            <SliderParam label="Curve Bend Radius" value={p.bendRadius ?? 24} min={10} max={100} onChange={(v) => setP({ bendRadius: v })} />
            <SliderParam label="Bend Angle" value={p.arcAngle ?? 90} min={20} max={270} step={5} unit="°" onChange={(v) => setP({ arcAngle: v })} />
          </div>
        );

      case 'slot':
      case 'arrow':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Length (X)" value={p.width ?? 52} min={8} max={180} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Width (Y)" value={p.depth ?? 18} min={4} max={150} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Height (Z)" value={p.height ?? 12} min={1} max={120} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'arch':
      case 'curvedHandle':
      case 'lStrip':
      case 'uChannel':
      case 'jHook':
      case 'displayStand':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Width" value={p.width ?? 54} min={8} max={180} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Depth" value={p.depth ?? 30} min={4} max={180} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Height" value={p.height ?? 34} min={10} max={180} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Wall / Arm Thickness" value={p.wallThickness ?? 5} min={1.6} max={20} step={0.5} onChange={(v) => setP({ wallThickness: v })} />
          </div>
        );

      case 'curvedWall':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Inside Curve Diameter" value={p.innerDiameter ?? 60} min={10} max={180} onChange={(v) => setP({ innerDiameter: v })} />
            <SliderParam label="Wall Thickness" value={p.wallThickness ?? 4} min={1.6} max={20} step={0.4} onChange={(v) => setP({ wallThickness: v })} />
            <SliderParam label="Arc Angle" value={p.arcAngle ?? 120} min={20} max={330} step={5} unit="°" onChange={(v) => setP({ arcAngle: v })} />
            <SliderParam label="Height" value={p.height ?? 24} min={2} max={160} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'taperAdapter':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Bottom Width (X)" value={p.width ?? 50} min={10} max={160} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Bottom Depth (Y)" value={p.depth ?? 50} min={10} max={160} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Top Round Diameter" value={p.topDiameter ?? 34} min={8} max={150} onChange={(v) => setP({ topDiameter: v })} />
            <SliderParam label="Height" value={p.height ?? 36} min={8} max={160} onChange={(v) => setP({ height: v })} />
            <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200">
              <span>Hollow Funnel / Duct</span>
              <input
                type="checkbox"
                checked={p.hollow !== false}
                onChange={(e) => setP({ hollow: e.target.checked })}
                className="h-4 w-4 accent-sky-500"
              />
            </label>
            {p.hollow !== false && (
              <SliderParam label="Wall Thickness" value={p.wallThickness ?? 3} min={1.6} max={8} step={0.2} onChange={(v) => setP({ wallThickness: v })} />
            )}
          </div>
        );

      case 'ribBrace':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Base Length" value={p.width ?? 32} min={8} max={120} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Height" value={p.height ?? 32} min={8} max={120} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Thickness" value={p.depth ?? 5} min={1.6} max={24} step={0.4} onChange={(v) => setP({ depth: v })} />
          </div>
        );

      case 'cableComb':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Number of Slots" value={p.slotCount ?? 4} min={2} max={10} step={1} unit="slots" onChange={(v) => setP({ slotCount: Math.round(v) })} />
            <SliderParam label="Slot Opening Width" value={p.slotWidth ?? 7} min={3} max={22} step={0.5} onChange={(v) => setP({ slotWidth: v })} />
            <SliderParam label="Depth" value={p.depth ?? 26} min={14} max={80} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Height" value={p.height ?? 14} min={4} max={50} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Divider Thickness" value={p.wallThickness ?? 5} min={2.5} max={14} step={0.5} onChange={(v) => setP({ wallThickness: v })} />
          </div>
        );

      case 'openBin':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Width (X)" value={p.width ?? 65} min={16} max={178} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Depth (Y)" value={p.depth ?? 50} min={16} max={178} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Height (Z)" value={p.height ?? 30} min={8} max={160} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Wall Thickness" value={p.wallThickness ?? 2.4} min={1.4} max={8} step={0.2} onChange={(v) => setP({ wallThickness: v })} />
            <SliderParam label="Corner Roundness" value={p.cornerRadius ?? 4} min={0} max={20} step={0.5} onChange={(v) => setP({ cornerRadius: v })} />
          </div>
        );

      case 'roundCup':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Outer Diameter" value={p.diameter ?? 48} min={12} max={176} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Height" value={p.height ?? 55} min={10} max={170} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Wall Thickness" value={p.wallThickness ?? 2.6} min={1.4} max={8} step={0.2} onChange={(v) => setP({ wallThickness: v })} />
          </div>
        );

      case 'keyholeSlot':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Screw Head Entry Dia." value={p.diameter ?? 9.5} min={5} max={20} step={0.5} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Screw Neck Slot Width" value={p.innerDiameter ?? 4.8} min={2.5} max={12} step={0.2} onChange={(v) => setP({ innerDiameter: v })} />
            <SliderParam label="Slide Slot Length" value={p.slotLength ?? 14} min={6} max={40} onChange={(v) => setP({ slotLength: v })} />
            <SliderParam label="Total Cut Depth" value={p.height ?? 10} min={4} max={30} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'tSlotRail':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Top Flange Width" value={p.width ?? 24} min={8} max={80} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Rail Length" value={p.depth ?? 45} min={10} max={170} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Total Height" value={p.height ?? 10} min={4} max={40} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Neck Width Ratio" value={Math.round((p.neckRatio ?? 0.55) * 100)} min={30} max={80} step={5} unit="%" onChange={(v) => setP({ neckRatio: v / 100 })} />
          </div>
        );

      case 'knurledKnob':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Knob Diameter" value={p.diameter ?? 32} min={12} max={90} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Height" value={p.height ?? 14} min={5} max={45} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Grip Flutes" value={p.teeth ?? 16} min={6} max={32} step={1} unit="" onChange={(v) => setP({ teeth: Math.round(v) })} />
            <SliderParam label="Center Hole Dia." value={p.boreDiameter ?? 6} min={0} max={24} step={0.2} onChange={(v) => setP({ boreDiameter: v })} />
          </div>
        );

      case 'hingeLeaf':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Leaf Width" value={p.width ?? 28} min={14} max={80} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Leaf Length" value={p.depth ?? 36} min={16} max={120} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Leaf Thickness" value={p.height ?? 4} min={2} max={10} step={0.4} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Barrel Outer Dia." value={p.diameter ?? 10} min={6} max={22} step={0.5} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Pin Hole Dia." value={p.innerDiameter ?? 4.4} min={2} max={14} step={0.2} onChange={(v) => setP({ innerDiameter: v })} />
          </div>
        );

      case 'star':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Points" value={p.points ?? 5} min={3} max={12} step={1} unit="" onChange={(v) => setP({ points: Math.round(v) })} />
            <SliderParam label="Outer Diameter" value={p.diameter ?? 34} min={8} max={160} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Inner Diameter" value={p.innerDiameter ?? 18} min={4} max={Math.max(5, (p.diameter ?? 34) - 2)} onChange={(v) => setP({ innerDiameter: v })} />
            <SliderParam label="Height" value={p.height ?? 10} min={1} max={80} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Center Bore Hole" value={p.boreDiameter ?? 0} min={0} max={20} step={0.5} onChange={(v) => setP({ boreDiameter: v })} />
          </div>
        );

      case 'heart':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Size" value={p.diameter ?? 36} min={10} max={160} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Thickness (Height)" value={p.height ?? 8} min={1} max={60} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'cross':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Total Span" value={p.width ?? 40} min={10} max={170} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Arm Width" value={p.wallThickness ?? 10} min={2} max={60} onChange={(v) => setP({ wallThickness: v })} />
            <SliderParam label="Height" value={p.height ?? 12} min={1} max={120} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'hexGrid':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Panel Width (X)" value={p.width ?? 70} min={24} max={176} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Panel Depth (Y)" value={p.depth ?? 50} min={24} max={176} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Panel Thickness" value={p.height ?? 4} min={1.2} max={30} step={0.4} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Hex Cell Size" value={p.cellSize ?? 10} min={6} max={24} step={1} onChange={(v) => setP({ cellSize: v })} />
            <SliderParam label="Web Wall Thickness" value={p.wallThickness ?? 2.2} min={1.2} max={6} step={0.2} onChange={(v) => setP({ wallThickness: v })} />
          </div>
        );

      case 'cone':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Bottom Diameter" value={p.bottomDiameter ?? 30} min={1} max={180} onChange={(v) => setP({ bottomDiameter: v })} />
            <SliderParam label="Top Diameter" value={p.topDiameter ?? 10} min={0} max={180} onChange={(v) => setP({ topDiameter: v })} />
            <SliderParam label="Height" value={p.height ?? 28} min={1} max={180} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'sphere':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Diameter" value={p.diameter ?? 28} min={2} max={180} onChange={(v) => setP({ diameter: v })} />
            <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-slate-200">
              <span>Flat-Bottom Half Dome</span>
              <input
                type="checkbox"
                checked={Boolean(p.halfDome)}
                onChange={(e) => setP({ halfDome: e.target.checked })}
                className="h-4 w-4 accent-sky-500"
              />
            </label>
          </div>
        );

      case 'torus':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Outer Diameter" value={p.diameter ?? 36} min={8} max={180} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Ring Thickness" value={p.wallThickness ?? 6} min={1.5} max={30} step={0.5} onChange={(v) => setP({ wallThickness: v })} />
          </div>
        );

      case 'polygon':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Sides" value={p.sides ?? 6} min={3} max={12} step={1} unit="" onChange={(v) => setP({ sides: Math.round(v) })} />
            <SliderParam label="Diameter" value={p.diameter ?? 30} min={2} max={180} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Height" value={p.height ?? 20} min={1} max={180} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'screwHole':
        return (
          <div className="space-y-2.5">
            <div>
              <span className="text-[11px] text-slate-400">Metric Screw Size</span>
              <div className="mt-1 grid grid-cols-4 gap-1">
                {(['M2', 'M2.5', 'M3', 'M4', 'M5', 'M6', 'M8'] as const).map((sz) => (
                  <button
                    key={sz}
                    onClick={() => setP({ screwSize: sz })}
                    className={`rounded-md py-1 text-xs font-medium ${
                      (p.screwSize ?? 'M4') === sz
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="text-[11px] text-slate-400">Head Style</span>
              <div className="mt-1 grid grid-cols-3 gap-1">
                {(
                  [
                    ['straight', 'Straight'],
                    ['countersunk', 'Countersunk'],
                    ['counterbore', 'Socket Cap'],
                  ] as const
                ).map(([st, lbl]) => (
                  <button
                    key={st}
                    onClick={() => setP({ headStyle: st })}
                    className={`rounded-md py-1 text-[11px] font-medium ${
                      (p.headStyle ?? 'countersunk') === st
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="text-[11px] text-slate-400">3D Print Fit Tolerance</span>
              <div className="mt-1 grid grid-cols-3 gap-1">
                {(['tight', 'snug', 'loose'] as FitTolerance[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => setP({ tolerance: t })}
                    className={`rounded-md py-1 text-[11px] font-medium capitalize ${
                      (p.tolerance ?? 'snug') === t
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <SliderParam label="Hole Depth" value={p.height ?? 18} min={4} max={120} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'hexNut':
        return (
          <div className="space-y-2.5">
            <div>
              <span className="text-[11px] text-slate-400">Nut Size</span>
              <div className="mt-1 grid grid-cols-4 gap-1">
                {(['M2', 'M2.5', 'M3', 'M4', 'M5', 'M6', 'M8'] as const).map((sz) => (
                  <button
                    key={sz}
                    onClick={() => setP({ screwSize: sz })}
                    className={`rounded-md py-1 text-xs font-medium ${
                      (p.screwSize ?? 'M4') === sz
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
            <SliderParam label="Depth / Thickness" value={p.height ?? 5} min={1.5} max={40} step={0.5} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'mountingTab':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Width" value={p.width ?? 22} min={8} max={80} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Length" value={p.depth ?? 24} min={10} max={90} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Thickness" value={p.height ?? 5} min={1.6} max={20} step={0.4} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Screw Hole Diameter" value={p.holeDiameter ?? 4.4} min={2} max={14} step={0.2} onChange={(v) => setP({ holeDiameter: v })} />
          </div>
        );

      case 'gear':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Teeth Count" value={p.teeth ?? 18} min={6} max={60} step={1} unit="" onChange={(v) => setP({ teeth: Math.round(v) })} />
            <SliderParam label="Tooth Size (Module)" value={p.moduleSize ?? 2} min={0.8} max={5} step={0.2} onChange={(v) => setP({ moduleSize: v })} />
            <SliderParam label="Thickness" value={p.height ?? 8} min={2} max={40} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Center Hole" value={p.boreDiameter ?? 5} min={0} max={30} step={0.5} onChange={(v) => setP({ boreDiameter: v })} />
          </div>
        );

      case 'dovetail':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Wide Width" value={p.width ?? 16} min={6} max={60} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Depth" value={p.depth ?? 10} min={4} max={40} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Height / Length" value={p.height ?? 24} min={4} max={160} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'snapClip':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Width" value={p.width ?? 12} min={4} max={60} onChange={(v) => setP({ width: v })} />
            <SliderParam label="Arm Length" value={p.depth ?? 22} min={10} max={80} onChange={(v) => setP({ depth: v })} />
            <SliderParam label="Arm Thickness" value={p.height ?? 3.2} min={1.6} max={10} step={0.2} onChange={(v) => setP({ height: v })} />
            <SliderParam label="Catch Lip" value={p.lipSize ?? 2.2} min={0.8} max={8} step={0.2} onChange={(v) => setP({ lipSize: v })} />
          </div>
        );

      case 'pin':
        return (
          <div className="space-y-2.5">
            <SliderParam label="Diameter" value={p.diameter ?? 6} min={2} max={30} step={0.2} onChange={(v) => setP({ diameter: v })} />
            <SliderParam label="Height" value={p.height ?? 14} min={3} max={100} onChange={(v) => setP({ height: v })} />
            <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-slate-200">
              <span>Easy-Insert Chamfer Tip</span>
              <input
                type="checkbox"
                checked={p.chamferTip !== false}
                onChange={(e) => setP({ chamferTip: e.target.checked })}
                className="h-4 w-4 accent-sky-500"
              />
            </label>
          </div>
        );

      case 'text':
        return (
          <div className="space-y-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">Text Label</span>
              <input
                type="text"
                value={p.text ?? 'TOOLS'}
                onFocus={pushUndoSnapshot}
                onChange={(e) => setP({ text: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400"
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200">
              <span>Bold Letters (Stronger Print)</span>
              <input
                type="checkbox"
                checked={p.bold !== false}
                onChange={(e) => setP({ bold: e.target.checked }, true)}
                className="h-4 w-4 accent-sky-500"
              />
            </label>
            <SliderParam label="Letter Size" value={p.fontSize ?? 16} min={5} max={60} step={0.5} onChange={(v) => setP({ fontSize: v })} />
            <SliderParam label="Extrude Height" value={p.height ?? 4} min={0.8} max={40} step={0.4} onChange={(v) => setP({ height: v })} />
          </div>
        );

      case 'sketch': {
        const holeCount = p.sketchData?.holes?.length ?? Math.max(0, (p.polygons?.length ?? 1) - 1);
        const ptCount = p.sketchData?.nodes?.length ?? p.polygons?.[0]?.length ?? 0;
        const skMode = p.sketchData?.mode ?? 'solid';
        return (
          <div className="space-y-2.5">
            <button
              onClick={() => onEditSketch(obj)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-500/20 py-2 text-xs font-semibold text-sky-200 ring-1 ring-sky-500/40 transition hover:bg-sky-500/30"
            >
              <PencilRuler className="h-3.5 w-3.5" />
              <span>Edit 2D Sketch</span>
            </button>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-slate-400">
              {skMode === 'revolve' ? 'Spin 360°' : skMode === 'wall' ? 'Hollow Wall' : 'Solid'} • {ptCount} pts
              {p.sketchData?.mirrorX ? ' (Mirrored)' : ''}
              {holeCount > 0 ? ` • ${holeCount} hole${holeCount === 1 ? '' : 's'}` : ''}
            </div>
            {skMode !== 'revolve' && (
              <SliderParam label="Extrude Height" value={p.height ?? 12} min={0.8} max={maxZ} step={0.5} onChange={(v) => setP({ height: v })} />
            )}
            {skMode === 'wall' && p.sketchData && (
              <SliderParam
                label="Wall Thickness"
                value={p.sketchData.wallThickness ?? 3}
                min={0.8}
                max={16}
                step={0.2}
                onChange={(v) =>
                  setP({ sketchData: { ...p.sketchData!, wallThickness: v } })
                }
              />
            )}
            <SliderParam label="Smooth Corner Roundness" value={p.sketchRoundness ?? 0} min={0} max={15} step={0.5} onChange={(v) => setP({ sketchRoundness: v })} />
          </div>
        );
      }

      case 'customMesh':
        return (
          <div className="space-y-2.5">
            {p.generatorMeta && (
              <button
                onClick={() => onEditGenerator(obj)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-500/20 py-2 text-xs font-semibold text-sky-200 ring-1 ring-sky-500/40 transition hover:bg-sky-500/30"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Edit Builder Settings</span>
              </button>
            )}
            <p className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 text-[11px] text-slate-400">
              Watertight 3D solid. Use <strong>Scale</strong>, <strong>Cut</strong>, <strong>Hollow</strong>, or <strong>Split</strong> to keep editing it.
            </p>
          </div>
        );
    }
  };

  const formatTime = (mins: number) => {
    if (mins <= 0) return '—';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-slate-800 bg-slate-900/95 select-none">
      {/* Top Scrollable Selection Inspector */}
      <div className="flex-1 space-y-4 overflow-y-auto p-3.5">
        {selectedObj ? (
          <>
            {/* Name & Solid/Hole Switch */}
            <div className="space-y-2.5">
              <input
                type="text"
                value={selectedObj.name}
                onChange={(e) => updateObject(selectedObj.id, { name: e.target.value })}
                className="w-full rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 text-sm font-semibold text-white outline-none focus:border-sky-400"
              />

              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950 p-1">
                <button
                  onClick={() => updateObject(selectedObj.id, { isHole: false }, true)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    !selectedObj.isHole
                      ? 'bg-sky-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Solid Part
                </button>
                <button
                  onClick={() => updateObject(selectedObj.id, { isHole: true }, true)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    selectedObj.isHole
                      ? 'bg-rose-500 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Hole (Cutter)
                </button>
              </div>

              {!selectedObj.isHole && (
                <div className="flex items-center justify-between gap-1 pt-0.5">
                  {OBJECT_COLORS.map((c) => (
                    <button
                      key={c}
                      onClick={() => updateObject(selectedObj.id, { color: c })}
                      style={{ backgroundColor: c }}
                      className={`h-5 w-5 rounded-full transition ${
                        selectedObj.color === c ? 'scale-110 ring-2 ring-white' : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Shape Parameters */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3">
              <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                Shape Settings
              </div>
              {renderShapeControls(selectedObj)}
            </div>

            {/* Position, Rotation, Scale */}
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Position on Bed
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <NumField
                    label="Left/Right X"
                    value={selectedObj.position.x}
                    onChange={(x) => updateObject(selectedObj.id, { position: { ...selectedObj.position, x } })}
                  />
                  <NumField
                    label="Front/Back Y"
                    value={selectedObj.position.y}
                    onChange={(y) => updateObject(selectedObj.id, { position: { ...selectedObj.position, y } })}
                  />
                  <NumField
                    label="Height Z"
                    value={selectedObj.position.z}
                    onChange={(z) => updateObject(selectedObj.id, { position: { ...selectedObj.position, z } })}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Rotation
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <NumField
                    label="Tilt X"
                    value={selectedObj.rotation.x}
                    step={15}
                    unit="°"
                    onChange={(x) => updateObject(selectedObj.id, { rotation: { ...selectedObj.rotation, x } })}
                  />
                  <NumField
                    label="Tilt Y"
                    value={selectedObj.rotation.y}
                    step={15}
                    unit="°"
                    onChange={(y) => updateObject(selectedObj.id, { rotation: { ...selectedObj.rotation, y } })}
                  />
                  <NumField
                    label="Spin Z"
                    value={selectedObj.rotation.z}
                    step={15}
                    unit="°"
                    onChange={(z) => updateObject(selectedObj.id, { rotation: { ...selectedObj.rotation, z } })}
                  />
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-1">
                  {(['x', 'y', 'z'] as const).map((ax) => (
                    <button
                      key={ax}
                      onClick={() => rotateSelectedBy90(ax)}
                      title={`Rotate 90° around ${ax.toUpperCase()} and drop flat on bed`}
                      className="rounded-md bg-slate-800 py-1 text-[10px] font-semibold text-sky-300 hover:bg-slate-700"
                    >
                      +90° {ax.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Scale Multiplier
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <NumField
                    label="Scale X"
                    value={selectedObj.scale.x}
                    min={0.05}
                    step={0.1}
                    unit="×"
                    onChange={(x) => updateObject(selectedObj.id, { scale: { ...selectedObj.scale, x: Math.max(0.05, x) } })}
                  />
                  <NumField
                    label="Scale Y"
                    value={selectedObj.scale.y}
                    min={0.05}
                    step={0.1}
                    unit="×"
                    onChange={(y) => updateObject(selectedObj.id, { scale: { ...selectedObj.scale, y: Math.max(0.05, y) } })}
                  />
                  <NumField
                    label="Scale Z"
                    value={selectedObj.scale.z}
                    min={0.05}
                    step={0.1}
                    unit="×"
                    onChange={(z) => updateObject(selectedObj.id, { scale: { ...selectedObj.scale, z: Math.max(0.05, z) } })}
                  />
                </div>
              </div>

              {selectedMetrics && (
                <div className="flex items-center justify-between rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-300">
                  <span>Exact Size:</span>
                  <span className="font-mono text-sky-300">
                    {selectedMetrics.size.x.toFixed(1)} × {selectedMetrics.size.y.toFixed(1)} × {selectedMetrics.size.z.toFixed(1)} mm
                  </span>
                </div>
              )}

              {/* Quick Actions */}
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  onClick={dropSelectedToBed}
                  className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5 text-sky-400" />
                  <span>Drop to Bed</span>
                </button>
                <button
                  onClick={centerSelectedOnBed}
                  className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <Crosshair className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Center Bed</span>
                </button>
                <button
                  onClick={duplicateSelected}
                  className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <Copy className="h-3.5 w-3.5 text-slate-300" />
                  <span>Duplicate</span>
                </button>
                <button
                  onClick={deleteSelected}
                  className="flex items-center justify-center gap-1 rounded-lg bg-rose-500/15 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          </>
        ) : selectedIds.length > 1 ? (
          <div className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5">
            <div className="text-sm font-semibold text-white">{selectedIds.length} Parts Selected</div>
            <p className="text-xs leading-relaxed text-slate-300">
              Use the top toolbar to <strong>Join / Apply Holes</strong>, <strong>Cut</strong>, <strong>Align</strong>, or <strong>Stack</strong> these parts together.
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={dropSelectedToBed}
                className="rounded-lg bg-slate-800 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
              >
                Drop All to Bed
              </button>
              <button
                onClick={centerSelectedOnBed}
                className="rounded-lg bg-slate-800 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
              >
                Center Group
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="text-xs font-semibold text-slate-200">No Part Selected</div>
            <p className="text-[11px] leading-relaxed text-slate-400">
              Click any shape on the print bed to adjust its exact millimeter size, turn it into a <strong>Hole</strong>, or drag it with the arrows.
            </p>
            {printerId === 'custom' && (
              <div className="space-y-2 border-t border-slate-800 pt-2.5">
                <div className="text-[11px] font-semibold text-sky-400">Custom Printer Bed Size</div>
                <div className="grid grid-cols-3 gap-1.5">
                  <NumField label="X" value={customBed.x} min={50} max={600} onChange={(x) => setCustomBed({ ...customBed, x })} />
                  <NumField label="Y" value={customBed.y} min={50} max={600} onChange={(y) => setCustomBed({ ...customBed, y })} />
                  <NumField label="Z" value={customBed.z} min={50} max={600} onChange={(z) => setCustomBed({ ...customBed, z })} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Sticky Printability & Estimate Panel */}
      <div className="shrink-0 space-y-2.5 border-t border-slate-800 bg-slate-950/90 p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <ShieldCheck className="h-4 w-4 text-sky-400" />
            <span>Print Check ({printer.bedX}×{printer.bedY})</span>
          </div>
          {objects.some((o) => o.visible && !o.isHole) && (
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                report.fitsBed && report.allOnBed
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {report.fitsBed && report.allOnBed ? 'Ready to Print' : 'Check Warnings'}
            </span>
          )}
        </div>

        {/* Strength vs Speed Selector */}
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-900 p-1">
          {(
            [
              ['fast', 'Fast Print'],
              ['balanced', 'Balanced'],
              ['durable', 'Durable'],
            ] as [StrengthMode, string][]
          ).map(([id, lbl]) => (
            <button
              key={id}
              onClick={() => setStrengthMode(id)}
              className={`rounded-md py-1 text-[10px] font-semibold transition ${
                strengthMode === id ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {/* Material & Time Estimate */}
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5">
            <Scale className="h-3.5 w-3.5 text-sky-400" />
            <div>
              <div className="text-[10px] text-slate-400">Est. PLA</div>
              <div className="text-xs font-semibold text-white">
                {report.estimatedGrams > 0 ? `${report.estimatedGrams.toFixed(0)} g` : '—'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5">
            <Clock className="h-3.5 w-3.5 text-emerald-400" />
            <div>
              <div className="text-[10px] text-slate-400">Est. Time</div>
              <div className="text-xs font-semibold text-white">{formatTime(report.estimatedMinutes)}</div>
            </div>
          </div>
        </div>

        {/* Actionable Printability Alerts */}
        {report.issues.length > 0 ? (
          <div className="max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
            {report.issues.map((issue) => (
              <div
                key={issue.id}
                className={`rounded-lg border p-2 text-[11px] ${
                  issue.severity === 'error'
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                    : issue.severity === 'warning'
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                      : 'border-sky-500/30 bg-sky-500/10 text-sky-200'
                }`}
              >
                <div className="flex items-start gap-1.5 font-semibold">
                  {issue.severity === 'info' ? (
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{issue.title}</span>
                </div>
                <p className="mt-0.5 pl-5 text-[10px] opacity-85">{issue.detail}</p>
                {issue.fixAction && (
                  <button
                    onClick={() => {
                      if (issue.objectId) selectOnly(issue.objectId);
                      if (issue.fixAction === 'dropToBed') dropAllToBed();
                      else if (issue.fixAction === 'centerOnBed') centerSelectedOnBed();
                      else if (issue.fixAction === 'splitObject') onOpenSplit();
                    }}
                    className="ml-5 mt-1.5 rounded bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-white/25"
                  >
                    {issue.fixAction === 'dropToBed'
                      ? 'Fix: Drop to Bed'
                      : issue.fixAction === 'centerOnBed'
                        ? 'Fix: Center on Bed'
                        : 'Fix: Split for Printer'}
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          objects.length > 0 && (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Watertight mesh, flat on bed, fits {printer.name}!</span>
            </div>
          )
        )}
      </div>
    </aside>
  );
};
