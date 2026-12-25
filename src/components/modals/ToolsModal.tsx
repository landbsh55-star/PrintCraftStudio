import React, { useMemo, useState } from 'react';
import { Maximize, Ruler, Sparkles, Wrench, X } from 'lucide-react';
import {
  measureSelectedObjects,
  type FlangeOptions,
} from '../../engine/manifoldEngine';
import type { ObjectMetrics, SceneObject } from '../../types/scene';

export type ActiveToolModal = 'measure' | 'smooth' | 'flange' | 'fitResize';

interface ToolsModalProps {
  tool: ActiveToolModal;
  selectedObjects: SceneObject[];
  metricsMap: Record<string, ObjectMetrics>;
  onClose: () => void;
  onSmooth: (smoothness: number, subdivisions: number) => void;
  onFlange: (opts: FlangeOptions, mergeWithPart: boolean) => void;
  onFitResize: (
    opts:
      | { mode: 'delta'; deltaMm: number }
      | { mode: 'target'; targetAxis: 'x' | 'y' | 'z'; targetMm: number; uniform: boolean }
  ) => void;
}

export const ToolsModal: React.FC<ToolsModalProps> = ({
  tool,
  selectedObjects,
  metricsMap,
  onClose,
  onSmooth,
  onFlange,
  onFitResize,
}) => {
  // Smooth state
  const [smoothness, setSmoothness] = useState(0.55);
  const [subdivisions, setSubdivisions] = useState(2);

  // Flange state
  const [placement, setPlacement] = useState<'bottom' | 'back'>('back');
  const [marginMm, setMarginMm] = useState(14);
  const [thicknessMm, setThicknessMm] = useState(4.5);
  const [screwSize, setScrewSize] = useState<'M3' | 'M4' | 'M5' | 'M6'>('M4');
  const [holeCount, setHoleCount] = useState<2 | 4>(2);
  const [mergeFlange, setMergeFlange] = useState(true);

  // Fit resize state
  const firstMetrics = selectedObjects[0] ? metricsMap[selectedObjects[0].id] : undefined;
  const [resizeMode, setResizeMode] = useState<'target' | 'delta'>('target');
  const [targetAxis, setTargetAxis] = useState<'x' | 'y' | 'z'>('x');
  const [targetMm, setTargetMm] = useState(() => Number((firstMetrics?.size.x ?? 50).toFixed(1)));
  const [uniform, setUniform] = useState(true);
  const [deltaMm, setDeltaMm] = useState(0.25);

  const measurement = useMemo(() => {
    if (tool !== 'measure' || selectedObjects.length === 0) return null;
    try {
      return measureSelectedObjects(selectedObjects);
    } catch {
      return null;
    }
  }, [tool, selectedObjects]);

  const titleMap: Record<ActiveToolModal, { title: string; subtitle: string; Icon: React.FC<any> }> = {
    measure: {
      title: 'Measure & Clearance Ruler',
      subtitle: 'Exact millimeter size, distance & surface gap',
      Icon: Ruler,
    },
    smooth: {
      title: 'Smooth / Round Edges',
      subtitle: 'Soften sharp corners into smooth ergonomic curves',
      Icon: Sparkles,
    },
    flange: {
      title: 'Add Screw-Mount Flange / Base',
      subtitle: 'Turn any shape into a wall-mount or desk-mount bracket',
      Icon: Wrench,
    },
    fitResize: {
      title: 'Exact Fit Resize / Tolerance',
      subtitle: 'Resize to exact mm or adjust ±clearance per side',
      Icon: Maximize,
    },
  };

  const { title, subtitle, Icon } = titleMap[tool];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Icon className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-white">{title}</h2>
              <p className="text-[11px] text-slate-400">{subtitle}</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {tool === 'measure' && (
            <>
              {!measurement ? (
                <p className="text-xs text-slate-400">
                  Select 1 part to inspect exact size/volume, or Shift+Click 2 parts to measure exact distance and surface clearance between them.
                </p>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="font-semibold text-sky-300">{measurement.partA.name}</div>
                    <div className="mt-1 grid grid-cols-2 gap-1 text-[11px] text-slate-300">
                      <span>Size (X × Y × Z):</span>
                      <span className="font-mono text-right text-white">
                        {measurement.partA.size.x.toFixed(2)} × {measurement.partA.size.y.toFixed(2)} ×{' '}
                        {measurement.partA.size.z.toFixed(2)} mm
                      </span>
                      <span>Exact Volume:</span>
                      <span className="font-mono text-right text-white">
                        {measurement.partA.volumeCm3.toFixed(2)} cm³
                      </span>
                    </div>
                  </div>

                  {measurement.partB && (
                    <>
                      <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                        <div className="font-semibold text-emerald-300">{measurement.partB.name}</div>
                        <div className="mt-1 grid grid-cols-2 gap-1 text-[11px] text-slate-300">
                          <span>Size (X × Y × Z):</span>
                          <span className="font-mono text-right text-white">
                            {measurement.partB.size.x.toFixed(2)} × {measurement.partB.size.y.toFixed(2)} ×{' '}
                            {measurement.partB.size.z.toFixed(2)} mm
                          </span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-3 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">Surface-to-Surface Gap:</span>
                          <span
                            className={`rounded-md px-2 py-0.5 font-mono text-xs font-bold ${
                              measurement.overlaps
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {measurement.overlaps
                              ? 'Overlapping (0 mm)'
                              : `${(measurement.surfaceGapMm ?? 0).toFixed(2)} mm`}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-300">
                          <span>Center-to-Center Distance:</span>
                          <span className="font-mono text-sky-200">
                            {(measurement.centerDistanceMm ?? 0).toFixed(2)} mm
                          </span>
                        </div>
                        {measurement.centerDelta && (
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span>Center Offset (ΔX, ΔY, ΔZ):</span>
                            <span className="font-mono">
                              {measurement.centerDelta.x.toFixed(1)}, {measurement.centerDelta.y.toFixed(1)},{' '}
                              {measurement.centerDelta.z.toFixed(1)} mm
                            </span>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {tool === 'smooth' && (
            <>
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Roundness Strength</span>
                  <span className="font-mono text-sky-300">{Math.round(smoothness * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1.0}
                  step={0.05}
                  value={smoothness}
                  onChange={(e) => setSmoothness(parseFloat(e.target.value))}
                  className="w-full"
                />
              </div>
              <div className="space-y-1.5">
                <span className="text-xs text-slate-300">Surface Detail</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    [2, 'Standard (Fast)'],
                    [3, 'Smooth'],
                    [4, 'Ultra Smooth'],
                  ].map(([n, lbl]) => (
                    <button
                      key={String(n)}
                      onClick={() => setSubdivisions(Number(n))}
                      className={`rounded-lg py-1.5 text-xs font-medium ${
                        subdivisions === n ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[11px] text-slate-400">
                Great for turning blocky shapes into soft, comfortable handles, grips, and organic contours.
              </p>
            </>
          )}

          {tool === 'flange' && (
            <>
              <div className="space-y-1.5">
                <span className="text-xs text-slate-300">Where to Mount</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => setPlacement('back')}
                    className={`rounded-lg py-2 text-xs font-semibold ${
                      placement === 'back' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    Back Wall Plate (Vertical)
                  </button>
                  <button
                    onClick={() => setPlacement('bottom')}
                    className={`rounded-lg py-2 text-xs font-semibold ${
                      placement === 'bottom' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    Bottom Desk Base (Flat)
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Flange Border Width</span>
                  <span className="font-mono text-sky-300">{marginMm} mm</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={28}
                  step={1}
                  value={marginMm}
                  onChange={(e) => setMarginMm(Number(e.target.value))}
                  className="w-full"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Plate Thickness</span>
                  <span className="font-mono text-sky-300">{thicknessMm} mm</span>
                </div>
                <input
                  type="range"
                  min={2.8}
                  max={10}
                  step={0.4}
                  value={thicknessMm}
                  onChange={(e) => setThicknessMm(parseFloat(e.target.value))}
                  className="w-full"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="text-xs text-slate-300">Screw Holes</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(['M3', 'M4', 'M5', 'M6'] as const).map((sz) => (
                      <button
                        key={sz}
                        onClick={() => setScrewSize(sz)}
                        className={`rounded py-1 text-[11px] font-semibold ${
                          screwSize === sz ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="text-xs text-slate-300">Hole Count</span>
                  <div className="grid grid-cols-2 gap-1">
                    {([2, 4] as const).map((cnt) => (
                      <button
                        key={cnt}
                        onClick={() => setHoleCount(cnt)}
                        className={`rounded py-1 text-xs font-semibold ${
                          holeCount === cnt ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {cnt} Holes
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200">
                <span>Fuse Flange Directly Into Part</span>
                <input
                  type="checkbox"
                  checked={mergeFlange}
                  onChange={(e) => setMergeFlange(e.target.checked)}
                  className="h-4 w-4 accent-sky-500"
                />
              </label>
            </>
          )}

          {tool === 'fitResize' && (
            <>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950 p-1">
                <button
                  onClick={() => setResizeMode('target')}
                  className={`rounded-lg py-1.5 text-xs font-semibold ${
                    resizeMode === 'target' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Exact Target Size (mm)
                </button>
                <button
                  onClick={() => setResizeMode('delta')}
                  className={`rounded-lg py-1.5 text-xs font-semibold ${
                    resizeMode === 'delta' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Adjust Fit (± mm)
                </button>
              </div>

              {resizeMode === 'target' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['x', `Width (${firstMetrics?.size.x.toFixed(1) ?? '—'})`],
                        ['y', `Depth (${firstMetrics?.size.y.toFixed(1) ?? '—'})`],
                        ['z', `Height (${firstMetrics?.size.z.toFixed(1) ?? '—'})`],
                      ] as const
                    ).map(([ax, lbl]) => (
                      <button
                        key={ax}
                        onClick={() => {
                          setTargetAxis(ax);
                          if (firstMetrics) setTargetMm(Number(firstMetrics.size[ax].toFixed(1)));
                        }}
                        className={`rounded-lg py-1.5 text-[11px] font-medium ${
                          targetAxis === ax ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <label className="block space-y-1">
                    <span className="text-xs text-slate-300">New {targetAxis.toUpperCase()} Size (mm)</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      step={0.5}
                      value={targetMm}
                      onChange={(e) => setTargetMm(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white outline-none focus:border-sky-400"
                    />
                  </label>
                  <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200">
                    <span>Keep Proportions (Scale All Sides Evenly)</span>
                    <input
                      type="checkbox"
                      checked={uniform}
                      onChange={(e) => setUniform(e.target.checked)}
                      className="h-4 w-4 accent-sky-500"
                    />
                  </label>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Expand / Shrink Per Side</span>
                    <span className="font-mono text-sky-300">
                      {deltaMm > 0 ? `+${deltaMm.toFixed(2)}` : deltaMm.toFixed(2)} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-2.0}
                    max={2.0}
                    step={0.05}
                    value={deltaMm}
                    onChange={(e) => setDeltaMm(parseFloat(e.target.value))}
                    className="w-full"
                  />
                  <div className="grid grid-cols-4 gap-1">
                    {[-0.3, -0.15, 0.2, 0.35].map((v) => (
                      <button
                        key={v}
                        onClick={() => setDeltaMm(v)}
                        className="rounded-md bg-slate-800 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                      >
                        {v > 0 ? `+${v}` : v} mm
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Use <strong>-0.2 mm</strong> to make a plug/peg slightly looser, or <strong>+0.25 mm</strong> on a Hole cutter for easier bolt fit.
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-800 px-5 py-3.5">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            {tool === 'measure' ? 'Close' : 'Cancel'}
          </button>
          {tool !== 'measure' && (
            <button
              onClick={() => {
                if (tool === 'smooth') onSmooth(smoothness, subdivisions);
                else if (tool === 'flange')
                  onFlange({ placement, marginMm, thicknessMm, screwSize, holeCount }, mergeFlange);
                else if (tool === 'fitResize') {
                  if (resizeMode === 'delta') onFitResize({ mode: 'delta', deltaMm });
                  else onFitResize({ mode: 'target', targetAxis, targetMm, uniform });
                }
                onClose();
              }}
              className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Apply
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
