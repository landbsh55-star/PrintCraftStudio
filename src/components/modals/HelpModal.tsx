import React from 'react';
import { HelpCircle, X } from 'lucide-react';

interface HelpModalProps {
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ onClose }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-5 w-5 text-sky-400" />
            <h2 className="text-sm font-bold text-white">PrintCraft Studio — Quick Start Guide</h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[72vh] space-y-4 overflow-y-auto p-5 text-xs text-slate-300">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="font-bold text-sky-300">1. Add, Build, or Sketch a Part</div>
              <p className="mt-1 leading-relaxed text-slate-400">
                Click any shape in <strong>Shapes</strong>, start a ready-made part in <strong>Builders</strong> (Boxes, Organizers, Tool Holders, RPi / ESP32 Cases — all re-editable!), draw or photo-trace in <strong>2D Sketch Studio</strong>, or import an <strong>.STL / .SVG</strong>.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="font-bold text-rose-300">2. Carve Holes &amp; Cutouts Easily</div>
              <p className="mt-1 leading-relaxed text-slate-400">
                Turn <strong>any shape</strong> into a <strong>Hole (Cutter)</strong> on the right panel (or press <kbd className="rounded bg-slate-800 px-1 text-white">H</kbd>). Place it overlapping your solid, then select both (Shift+Click) and click <strong>Join / Apply Holes</strong>—or simply Export and holes carve automatically!
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="font-bold text-amber-300">3. Fit Larger Projects on Your A1 Mini</div>
              <p className="mt-1 leading-relaxed text-slate-400">
                If a part exceeds 180 × 180 mm, select it and click <strong>Split</strong> in the top toolbar. Choose <strong>Alignment Pins</strong> or a <strong>Dovetail Joint</strong> so both halves snap together cleanly after printing.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="font-bold text-emerald-300">4. Check Overhangs &amp; Export to Bambu Studio</div>
              <p className="mt-1 leading-relaxed text-slate-400">
                Click <strong>Overhangs</strong> or <strong>Cutaway</strong> above the 3D view to inspect walls and support areas, then click <strong>Export 3MF / STL</strong> and hit <strong>Open in Slicer</strong> to jump right into Bambu Studio in exact millimeters!
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-[11px] text-emerald-200">
            <strong>Install as an Offline App (Mac &amp; Windows):</strong> In Chrome or Edge, click the{' '}
            <strong>Install</strong> button in the top bar (or address bar). On <strong>Mac Safari</strong>, click{' '}
            <strong>File → Add to Dock</strong>. Works offline once installed!
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="mb-2 font-bold text-white">Handy Keyboard Shortcuts</div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[11px]">
              {[
                ['W / E / R', 'Move / Rotate / Scale arrows'],
                ['H', 'Toggle Solid ↔ Hole (Cutter)'],
                ['Ctrl + G', 'Join solids & Apply Holes'],
                ['Ctrl + D', 'Duplicate selected part'],
                ['Ctrl + Z / Y', 'Undo / Redo'],
                ['Ctrl + S', 'Save .pc3d project'],
                ['Ctrl + Shift + S', 'Save a new copy (Save As)'],
                ['Shift + Click', 'Select multiple parts'],
                ['Delete', 'Delete selected part(s)'],
                ['Esc', 'Close any open popup'],
                ['F', 'Zoom camera to fit design'],
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between border-b border-slate-800/60 pb-1">
                  <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-sky-300">{k}</kbd>
                  <span className="text-slate-400">{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-slate-800 px-5 py-3">
          <button
            onClick={onClose}
            className="rounded-lg bg-sky-500 px-5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
