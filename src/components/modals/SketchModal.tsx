import React, { useState } from 'react';
import { PencilRuler, RotateCcw, Trash2, X } from 'lucide-react';
import type { Point2D, SceneObject } from '../../types/scene';

interface SketchModalProps {
  onClose: () => void;
  onCreate: (obj: SceneObject) => void;
}

const GRID_MM = 120; // -60..+60 mm view
const SVG_SIZE = 420;

const PRESETS: Record<string, Point2D[]> = {
  'L-Bracket': [
    { x: -30, y: -25 },
    { x: 30, y: -25 },
    { x: 30, y: -15 },
    { x: -20, y: -15 },
    { x: -20, y: 25 },
    { x: -30, y: 25 },
  ],
  'U-Channel': [
    { x: -30, y: -20 },
    { x: 30, y: -20 },
    { x: 30, y: 20 },
    { x: 20, y: 20 },
    { x: 20, y: -10 },
    { x: -20, y: -10 },
    { x: -20, y: 20 },
    { x: -30, y: 20 },
  ],
  'T-Slot': [
    { x: -30, y: 10 },
    { x: 30, y: 10 },
    { x: 30, y: 20 },
    { x: 10, y: 20 },
    { x: 10, y: -20 },
    { x: -10, y: -20 },
    { x: -10, y: 20 },
    { x: -30, y: 20 },
  ],
  'Hook Arm': [
    { x: -25, y: -25 },
    { x: -15, y: -25 },
    { x: -15, y: 10 },
    { x: 15, y: 10 },
    { x: 15, y: 0 },
    { x: 25, y: 0 },
    { x: 25, y: 20 },
    { x: -25, y: 20 },
  ],
  'Drill Saddle': [
    { x: -35, y: -20 },
    { x: 35, y: -20 },
    { x: 35, y: 20 },
    { x: 20, y: 20 },
    { x: 18, y: 2 },
    { x: 10, y: -6 },
    { x: -10, y: -6 },
    { x: -18, y: 2 },
    { x: -20, y: 20 },
    { x: -35, y: 20 },
  ],
  'Wall Flange': [
    { x: -40, y: -15 },
    { x: 40, y: -15 },
    { x: 40, y: 15 },
    { x: 20, y: 15 },
    { x: 15, y: 25 },
    { x: -15, y: 25 },
    { x: -20, y: 15 },
    { x: -40, y: 15 },
  ],
};

function mmToSvg(pt: Point2D): { sx: number; sy: number } {
  const sx = ((pt.x + GRID_MM / 2) / GRID_MM) * SVG_SIZE;
  const sy = ((GRID_MM / 2 - pt.y) / GRID_MM) * SVG_SIZE;
  return { sx, sy };
}

export const SketchModal: React.FC<SketchModalProps> = ({ onClose, onCreate }) => {
  const [points, setPoints] = useState<Point2D[]>(PRESETS['Drill Saddle']);
  const [height, setHeight] = useState(14);
  const [roundness, setRoundness] = useState(3);
  const [snapStep, setSnapStep] = useState(5);
  const [name, setName] = useState('Drill Saddle');
  const [hoverPt, setHoverPt] = useState<Point2D | null>(null);

  const clientToMm = (e: React.MouseEvent<SVGSVGElement>): Point2D => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    let x = rx * GRID_MM - GRID_MM / 2;
    let y = GRID_MM / 2 - ry * GRID_MM;
    if (snapStep > 0) {
      x = Math.round(x / snapStep) * snapStep;
      y = Math.round(y / snapStep) * snapStep;
    }
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const pt = clientToMm(e);
    setPoints((prev) => [...prev, pt]);
  };

  const handleBuild = () => {
    if (points.length < 3) return;
    // Center polygon around (0,0)
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const centered = points.map((p) => ({ x: Number((p.x - cx).toFixed(2)), y: Number((p.y - cy).toFixed(2)) }));

    const obj: SceneObject = {
      id: `sketch_${Date.now().toString(36)}`,
      name: name.trim() || 'Custom Sketch',
      kind: 'sketch',
      isHole: false,
      color: '#38bdf8',
      visible: true,
      locked: false,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: { height, polygons: [centered], sketchRoundness: roundness },
    };
    onCreate(obj);
    onClose();
  };

  const polyStr = points
    .map((p) => {
      const { sx, sy } = mmToSvg(p);
      return `${sx},${sy}`;
    })
    .join(' ');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <PencilRuler className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-white">2D Sketch to 3D Extrude</h2>
              <p className="text-[11px] text-slate-400">
                Click points on the grid to outline any flat shape, then pull it into 3D.
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-[420px_1fr]">
          {/* Interactive SVG Grid */}
          <div className="relative overflow-hidden rounded-xl border border-slate-700 bg-slate-950">
            <svg
              viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
              className="h-[420px] w-[420px] cursor-crosshair select-none"
              onClick={handleCanvasClick}
              onMouseMove={(e) => setHoverPt(clientToMm(e))}
              onMouseLeave={() => setHoverPt(null)}
            >
              {/* Grid lines every 10mm */}
              {Array.from({ length: 13 }).map((_, i) => {
                const mm = -60 + i * 10;
                const pos = ((mm + 60) / 120) * SVG_SIZE;
                const isAxis = mm === 0;
                return (
                  <g key={mm}>
                    <line
                      x1={pos}
                      y1={0}
                      x2={pos}
                      y2={SVG_SIZE}
                      stroke={isAxis ? '#38bdf8' : '#1e293b'}
                      strokeOpacity={isAxis ? 0.45 : 1}
                      strokeWidth={isAxis ? 1.5 : 1}
                    />
                    <line
                      x1={0}
                      y1={pos}
                      x2={SVG_SIZE}
                      y2={pos}
                      stroke={isAxis ? '#38bdf8' : '#1e293b'}
                      strokeOpacity={isAxis ? 0.45 : 1}
                      strokeWidth={isAxis ? 1.5 : 1}
                    />
                  </g>
                );
              })}

              {/* Filled shape preview */}
              {points.length >= 3 && (
                <polygon
                  points={polyStr}
                  fill="rgba(56, 189, 248, 0.25)"
                  stroke="#38bdf8"
                  strokeWidth={2}
                />
              )}
              {points.length === 2 && (
                <polyline points={polyStr} fill="none" stroke="#38bdf8" strokeWidth={2} />
              )}

              {/* Vertices */}
              {points.map((pt, idx) => {
                const { sx, sy } = mmToSvg(pt);
                return (
                  <g key={idx}>
                    <circle cx={sx} cy={sy} r={4.5} fill={idx === 0 ? '#22c55e' : '#38bdf8'} stroke="#0f172a" strokeWidth={1.5} />
                  </g>
                );
              })}

              {/* Cursor snap preview */}
              {hoverPt && (() => {
                const { sx, sy } = mmToSvg(hoverPt);
                return <circle cx={sx} cy={sy} r={4} fill="none" stroke="#f59e0b" strokeWidth={1.5} />;
              })()}
            </svg>

            <div className="absolute bottom-2 left-2 rounded-md bg-slate-900/90 px-2 py-0.5 text-[11px] font-mono text-sky-300">
              {hoverPt ? `X: ${hoverPt.x} mm, Y: ${hoverPt.y} mm` : '120 × 120 mm grid (10 mm squares)'}
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex flex-col justify-between space-y-4">
            <div className="space-y-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-300">Part Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white outline-none focus:border-sky-400"
                />
              </label>

              <div>
                <span className="text-xs font-medium text-slate-300">Starter Outlines</span>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  {Object.keys(PRESETS).map((key) => (
                    <button
                      key={key}
                      onClick={() => {
                        setPoints(PRESETS[key]);
                        setName(key);
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs text-slate-200 hover:border-sky-500/60 hover:text-white"
                    >
                      {key}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => setPoints((p) => p.slice(0, -1))}
                  disabled={points.length === 0}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Undo Point</span>
                </button>
                <button
                  onClick={() => setPoints([])}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Grid</span>
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Grid Snap</span>
                  <span className="text-sky-300">{snapStep === 0 ? 'Free' : `${snapStep} mm`}</span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {[1, 2, 5, 10].map((st) => (
                    <button
                      key={st}
                      onClick={() => setSnapStep(st)}
                      className={`rounded-md py-1 text-xs font-medium ${
                        snapStep === st ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {st} mm
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">3D Extrude Height</span>
                  <span className="font-mono text-sky-300">{height} mm</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={100}
                  step={1}
                  value={height}
                  onChange={(e) => setHeight(Number(e.target.value))}
                  className="w-full"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Smooth Corner Roundness</span>
                  <span className="font-mono text-emerald-300">{roundness} mm</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={0.5}
                  value={roundness}
                  onChange={(e) => setRoundness(Number(e.target.value))}
                  className="w-full"
                />
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-[11px] text-slate-400">
                Points placed: <strong className="text-white">{points.length}</strong> (need at least 3 to form a closed 3D shape).
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={onClose}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={handleBuild}
                disabled={points.length < 3}
                className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Create 3D Part
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
