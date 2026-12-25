import React, { useState } from 'react';
import { CheckCircle2, Download, X } from 'lucide-react';

interface ExportModalProps {
  projectName: string;
  solidCount: number;
  holeCount: number;
  selectedSolidCount: number;
  onClose: () => void;
  onExport: (format: '3mf' | 'stl', scope: 'all' | 'selected', mergeAll: boolean) => Promise<void>;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  projectName,
  solidCount,
  holeCount,
  selectedSolidCount,
  onClose,
  onExport,
}) => {
  const [format, setFormat] = useState<'3mf' | 'stl'>('3mf');
  const [scope, setScope] = useState<'all' | 'selected'>('all');
  const [mergeAll, setMergeAll] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleGo = async () => {
    setBusy(true);
    try {
      await onExport(format, scope, format === 'stl' ? true : mergeAll);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Download className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-white">Export for 3D Printing</h2>
              <p className="text-[11px] text-slate-400">Watertight millimeters ready for Bambu Studio / OrcaSlicer</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setFormat('3mf')}
              className={`rounded-xl border p-3 text-left transition ${
                format === '3mf'
                  ? 'border-sky-400 bg-sky-500/15'
                  : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-white">.3MF</span>
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                  Best for Bambu
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Keeps separate parts, exact mm scale, names, and colors.
              </p>
            </button>

            <button
              onClick={() => setFormat('stl')}
              className={`rounded-xl border p-3 text-left transition ${
                format === 'stl'
                  ? 'border-sky-400 bg-sky-500/15'
                  : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
              }`}
            >
              <div className="text-sm font-bold text-white">.STL</div>
              <p className="mt-1 text-[11px] text-slate-400">
                Universal binary 3D mesh supported by every slicer.
              </p>
            </button>
          </div>

          {selectedSolidCount > 0 && (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-300">What to Export</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => setScope('all')}
                  className={`rounded-lg py-1.5 text-xs font-medium ${
                    scope === 'all' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  Everything ({solidCount} solid{solidCount !== 1 ? 's' : ''})
                </button>
                <button
                  onClick={() => setScope('selected')}
                  className={`rounded-lg py-1.5 text-xs font-medium ${
                    scope === 'selected' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  Selected Only ({selectedSolidCount})
                </button>
              </div>
            </div>
          )}

          {format === '3mf' && solidCount > 1 && scope === 'all' && (
            <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs text-slate-200">
              <div>
                <div className="font-semibold text-white">Merge into One Single Solid</div>
                <div className="text-[10px] text-slate-400">Leave unchecked to move parts separately in Bambu Studio</div>
              </div>
              <input
                type="checkbox"
                checked={mergeAll}
                onChange={(e) => setMergeAll(e.target.checked)}
                className="h-4 w-4 accent-sky-500"
              />
            </label>
          )}

          <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-[11px] text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div>
              <strong>Watertight Guarantee:</strong>{' '}
              {holeCount > 0
                ? `Your ${holeCount} active Hole cutter${holeCount > 1 ? 's' : ''} will automatically carve cleanly into solids during export.`
                : `Exporting "${projectName}" as a verified manifold solid in exact millimeters.`}
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-800 px-5 py-3.5">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={handleGo}
            disabled={busy}
            className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {busy ? 'Generating Mesh...' : `Save .${format.toUpperCase()} File`}
          </button>
        </div>
      </div>
    </div>
  );
};
