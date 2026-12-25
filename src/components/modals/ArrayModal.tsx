import React, { useState } from 'react';
import { Grid2X2, X } from 'lucide-react';

interface ArrayModalProps {
  partName: string;
  onClose: () => void;
  onLinear: (cx: number, cy: number, sx: number, sy: number) => void;
  onCircular: (count: number, radius: number) => void;
}

export const ArrayModal: React.FC<ArrayModalProps> = ({ partName, onClose, onLinear, onCircular }) => {
  const [mode, setMode] = useState<'linear' | 'circular'>('linear');
  const [countX, setCountX] = useState(3);
  const [countY, setCountY] = useState(1);
  const [spacingX, setSpacingX] = useState(20);
  const [spacingY, setSpacingY] = useState(20);
  const [radCount, setRadCount] = useState(6);
  const [radRadius, setRadRadius] = useState(25);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Grid2X2 className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-white">Pattern / Repeat Part</h2>
              <p className="text-[11px] text-slate-400">Repeat &ldquo;{partName}&rdquo; evenly in a grid or circle</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950 p-1">
            <button
              onClick={() => setMode('linear')}
              className={`rounded-lg py-1.5 text-xs font-semibold ${
                mode === 'linear' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Grid Pattern
            </button>
            <button
              onClick={() => setMode('circular')}
              className={`rounded-lg py-1.5 text-xs font-semibold ${
                mode === 'circular' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Circle Pattern
            </button>
          </div>

          {mode === 'linear' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs text-slate-300">Copies Across (X)</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={countX}
                    onChange={(e) => setCountX(Math.max(1, Number(e.target.value)))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-slate-300">Spacing X (mm)</span>
                  <input
                    type="number"
                    step={1}
                    value={spacingX}
                    onChange={(e) => setSpacingX(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs text-slate-300">Copies Deep (Y)</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={countY}
                    onChange={(e) => setCountY(Math.max(1, Number(e.target.value)))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-slate-300">Spacing Y (mm)</span>
                  <input
                    type="number"
                    step={1}
                    value={spacingY}
                    onChange={(e) => setSpacingY(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Number of Copies Around Circle</span>
                <input
                  type="number"
                  min={2}
                  max={24}
                  value={radCount}
                  onChange={(e) => setRadCount(Math.max(2, Number(e.target.value)))}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Circle Radius (mm)</span>
                <input
                  type="number"
                  min={0}
                  max={150}
                  value={radRadius}
                  onChange={(e) => setRadRadius(Math.max(0, Number(e.target.value)))}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </label>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-800 px-5 py-3.5">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              if (mode === 'linear') onLinear(countX, countY, spacingX, spacingY);
              else onCircular(radCount, radRadius);
              onClose();
            }}
            className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            Create Pattern
          </button>
        </div>
      </div>
    </div>
  );
};
