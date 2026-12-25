import React, { useEffect, useRef, useState } from 'react';
import { Scissors, X } from 'lucide-react';
import type { SplitOptions } from '../../engine/manifoldEngine';

interface SplitModalProps {
  partName: string;
  partSize?: { x: number; y: number; z: number };
  onPreviewChange?: (axis: 'x' | 'y' | 'z', offsetMm: number) => void;
  onClose: () => void;
  onApply: (opts: SplitOptions) => void;
}

export const SplitModal: React.FC<SplitModalProps> = ({
  partName,
  partSize,
  onPreviewChange,
  onClose,
  onApply,
}) => {
  const [axis, setAxis] = useState<'x' | 'y' | 'z'>('x');
  const [offsetMm, setOffsetMm] = useState(0);
  const [connector, setConnector] = useState<'none' | 'pins' | 'dovetail'>('pins');
  const [clearanceMm, setClearanceMm] = useState(0.25);

  const axisSpan = partSize ? partSize[axis] : 140;
  const maxShift = Math.max(10, Math.floor(axisSpan / 2 - 4));
  const clampedOffset = Math.max(-maxShift, Math.min(maxShift, offsetMm));

  const previewCbRef = useRef(onPreviewChange);
  previewCbRef.current = onPreviewChange;

  useEffect(() => {
    previewCbRef.current?.(axis, clampedOffset);
  }, [axis, clampedOffset]);

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-end p-5">
      <div className="pointer-events-auto w-full max-w-sm overflow-hidden rounded-2xl border border-amber-500/40 bg-slate-900/95 shadow-2xl backdrop-blur-md">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Scissors className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-white">Split for Printer</h2>
              <p className="text-[11px] text-slate-400">Slice &ldquo;{partName}&rdquo; into 2 printable pieces</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Cut Direction</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['x', 'Left / Right (X)'],
                  ['y', 'Front / Back (Y)'],
                  ['z', 'Top / Bottom (Z)'],
                ] as const
              ).map(([a, lbl]) => (
                <button
                  key={a}
                  onClick={() => {
                    setAxis(a);
                    if (a === 'z' && connector === 'dovetail') setConnector('pins');
                  }}
                  className={`rounded-lg py-2 text-xs font-medium ${
                    axis === a ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">Cut Position (Live Preview)</span>
              <span className="font-mono text-amber-300">
                {clampedOffset > 0 ? `+${clampedOffset}` : clampedOffset} mm
              </span>
            </div>
            <input
              type="range"
              min={-maxShift}
              max={maxShift}
              step={1}
              value={clampedOffset}
              onChange={(e) => setOffsetMm(Number(e.target.value))}
              className="w-full accent-amber-400"
            />
            <p className="text-[10px] text-slate-400">
              Watch the glowing amber plane in the 3D view to position your cut accurately.
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Built-In Reassembly Connector</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['pins', 'Alignment Pins'],
                  ['dovetail', 'Dovetail Joint'],
                  ['none', 'Flat Cut Only'],
                ] as const
              ).map(([c, lbl]) => {
                const disabled = c === 'dovetail' && axis === 'z';
                return (
                  <button
                    key={c}
                    disabled={disabled}
                    onClick={() => setConnector(c)}
                    className={`rounded-lg py-2 text-xs font-medium ${
                      disabled
                        ? 'cursor-not-allowed bg-slate-900 text-slate-600'
                        : connector === c
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
          </div>

          {connector !== 'none' && (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Joint Fit Tolerance</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    [0.15, 'Tight (0.15mm)'],
                    [0.25, 'Snug (0.25mm)'],
                    [0.4, 'Loose (0.40mm)'],
                  ] as const
                ).map(([v, lbl]) => (
                  <button
                    key={v}
                    onClick={() => setClearanceMm(v)}
                    className={`rounded-lg py-1.5 text-[11px] font-medium ${
                      clearanceMm === v ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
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
              onApply({ axis, offsetMm: clampedOffset, connector, clearanceMm, spreadGapMm: 12 });
              onClose();
            }}
            className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            Split Part
          </button>
        </div>
      </div>
    </div>
  );
};
