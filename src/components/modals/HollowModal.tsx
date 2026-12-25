import React, { useState } from 'react';
import { SquareDashed, X } from 'lucide-react';

interface HollowModalProps {
  partName: string;
  onClose: () => void;
  onApply: (wallThickness: number, openTop: boolean) => void;
}

export const HollowModal: React.FC<HollowModalProps> = ({ partName, onClose, onApply }) => {
  const [wall, setWall] = useState(2.4);
  const [openTop, setOpenTop] = useState(true);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <SquareDashed className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-white">Hollow / Shell Part</h2>
              <p className="text-[11px] text-slate-400">Turn &ldquo;{partName}&rdquo; into a container or lightweight shell</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">Wall Thickness</span>
              <span className="font-mono text-sky-300">{wall.toFixed(1)} mm</span>
            </div>
            <input
              type="range"
              min={1.2}
              max={8.0}
              step={0.2}
              value={wall}
              onChange={(e) => setWall(parseFloat(e.target.value))}
              className="w-full"
            />
            <p className="text-[11px] text-slate-400">
              Tip: <strong>2.0 – 2.8 mm</strong> prints fast and feels super sturdy on a 0.4 mm nozzle.
            </p>
          </div>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs text-slate-200">
            <div>
              <div className="font-semibold text-white">Open Top (Tray / Box / Cup)</div>
              <div className="text-[10px] text-slate-400">Uncheck to keep top closed (hollow interior)</div>
            </div>
            <input
              type="checkbox"
              checked={openTop}
              onChange={(e) => setOpenTop(e.target.checked)}
              className="h-4 w-4 accent-sky-500"
            />
          </label>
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
              onApply(wall, openTop);
              onClose();
            }}
            className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            Hollow Part
          </button>
        </div>
      </div>
    </div>
  );
};
