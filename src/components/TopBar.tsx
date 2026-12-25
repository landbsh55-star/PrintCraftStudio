import React, { useState } from 'react';
import {
  AlignCenterHorizontal,
  ArrowDownToLine,
  ChevronDown,
  Combine,
  Copy,
  Download,
  FilePlus2,
  FlipHorizontal2,
  FolderOpen,
  Grid2X2,
  HelpCircle,
  Layers,
  LayoutGrid,
  Maximize,
  MonitorDown,
  Printer,
  Redo2,
  Ruler,
  Save,
  SaveAll,
  Scissors,
  Sparkles,
  SquareDashed,
  SquareMinus,
  SquareStack,
  Trash2,
  Undo2,
  Ungroup,
  Wrench,
} from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { PRINTER_PRESETS } from '../types/scene';
import { usePwaInstall } from '../hooks/usePwaInstall';
import type { ActiveToolModal } from './modals/ToolsModal';

interface TopBarProps {
  onNewProject: () => void;
  onOpenProject: () => void;
  onSaveProject: () => void;
  onSaveAsProject: () => void;
  onOpenExport: () => void;
  onOpenHollow: () => void;
  onOpenSplit: () => void;
  onOpenArray: () => void;
  onOpenTool: (tool: ActiveToolModal) => void;
  onOpenHelp: () => void;
  updateInfo?: { version: string; url: string } | null;
  onOpenUpdate?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onNewProject,
  onOpenProject,
  onSaveProject,
  onSaveAsProject,
  onOpenExport,
  onOpenHollow,
  onOpenSplit,
  onOpenArray,
  onOpenTool,
  onOpenHelp,
  updateInfo,
  onOpenUpdate,
}) => {
  const [alignOpen, setAlignOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [bedOpen, setBedOpen] = useState(false);
  const { canInstall, promptInstall } = usePwaInstall();

  const projectName = useStudioStore((s) => s.projectName);
  const dirty = useStudioStore((s) => s.dirty);
  const objects = useStudioStore((s) => s.objects);
  const selectedIds = useStudioStore((s) => s.selectedIds);
  const canUndo = useStudioStore((s) => s.historyPast.length > 0);
  const canRedo = useStudioStore((s) => s.historyFuture.length > 0);
  const printerId = useStudioStore((s) => s.printerId);
  const customBed = useStudioStore((s) => s.customBed);
  const setCustomBed = useStudioStore((s) => s.setCustomBed);

  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const combineSelected = useStudioStore((s) => s.combineSelected);
  const subtractSelected = useStudioStore((s) => s.subtractSelected);
  const intersectSelected = useStudioStore((s) => s.intersectSelected);
  const hullSelected = useStudioStore((s) => s.hullSelected);
  const separateSelectedLooseParts = useStudioStore((s) => s.separateSelectedLooseParts);
  const autoArrangeOnBed = useStudioStore((s) => s.autoArrangeOnBed);
  const duplicateSelected = useStudioStore((s) => s.duplicateSelected);
  const deleteSelected = useStudioStore((s) => s.deleteSelected);
  const mirrorSelected = useStudioStore((s) => s.mirrorSelected);
  const dropSelectedToBed = useStudioStore((s) => s.dropSelectedToBed);
  const alignSelected = useStudioStore((s) => s.alignSelected);
  const setPrinterId = useStudioStore((s) => s.setPrinterId);

  const hasSelection = selectedIds.length > 0;
  const hasMulti = selectedIds.length >= 2;
  const hasSingle = selectedIds.length === 1;
  const hasAny = objects.length > 0;

  const toolBtn = (
    onClick: () => void,
    label: string,
    title: string,
    Icon: React.FC<any>,
    disabled = false,
    accent = false,
    iconOnly = false
  ) => (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition ${
        disabled
          ? 'cursor-not-allowed text-slate-600'
          : accent
            ? 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/40 hover:bg-sky-500/25'
            : 'text-slate-200 hover:bg-slate-800 hover:text-white'
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {!iconOnly && <span className="hidden xl:inline">{label}</span>}
    </button>
  );

  return (
    <header className="flex h-13 shrink-0 items-center justify-between gap-2 overflow-visible border-b border-slate-800 bg-slate-900/95 px-2.5 select-none">
      {/* Brand + File Controls */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="flex items-center gap-2 pr-1">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-400 to-blue-600 text-slate-950 shadow-md shadow-sky-500/25">
            <Layers className="h-4.5 w-4.5 stroke-[2.5]" />
          </div>
          <div className="leading-tight">
            <div className="whitespace-nowrap text-[13px] font-bold tracking-tight text-white">PrintCraft Studio</div>
            <div className="max-w-[115px] truncate text-[10px] text-slate-400">
              {projectName}
              {dirty ? ' •' : ''}
            </div>
          </div>
        </div>

        <div className="h-5 w-px bg-slate-800" />

        <div className="flex items-center gap-0.5">
          {toolBtn(onNewProject, 'New', 'New blank build plate', FilePlus2, false, false, true)}
          {toolBtn(onOpenProject, 'Open', 'Open saved .pc3d project', FolderOpen, false, false, true)}
          {toolBtn(onSaveProject, 'Save', 'Save project (Ctrl+S)', Save, false, false, true)}
          {toolBtn(onSaveAsProject, 'Save As', 'Save a new copy as... (Ctrl+Shift+S)', SaveAll, false, false, true)}
        </div>

        <div className="h-5 w-px bg-slate-800" />

        <div className="flex items-center gap-0.5">
          {toolBtn(undo, 'Undo', 'Undo last step (Ctrl+Z)', Undo2, !canUndo, false, true)}
          {toolBtn(redo, 'Redo', 'Redo (Ctrl+Y)', Redo2, !canRedo, false, true)}
        </div>
      </div>

      {/* Center Modeling & Editing Toolbar */}
      <div className="flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-800 bg-slate-950/60 p-1">
        {toolBtn(
          combineSelected,
          'Join',
          'Join selected solids & carve out Holes (Ctrl+G)',
          Combine,
          objects.length < 2,
          hasMulti
        )}
        {toolBtn(
          subtractSelected,
          'Cut',
          'Cut the 2nd selected shape out of the 1st selected shape',
          SquareMinus,
          !hasMulti
        )}
        {toolBtn(
          intersectSelected,
          'Overlap',
          'Keep only the overlapping region of selected shapes',
          SquareStack,
          !hasMulti,
          false,
          true
        )}
        {toolBtn(
          onOpenHollow,
          'Hollow',
          'Hollow out a solid into a box or shell',
          SquareDashed,
          !hasSingle
        )}
        {toolBtn(
          onOpenSplit,
          'Split',
          'Split a large part into interlocking pieces for your printer',
          Scissors,
          !hasSingle
        )}

        <div className="mx-0.5 h-4 w-px bg-slate-800" />

        {toolBtn(onOpenArray, 'Pattern', 'Repeat part in a grid or circle', Grid2X2, !hasSingle)}
        {toolBtn(() => mirrorSelected('x'), 'Mirror', 'Mirror / Flip selected part left-to-right', FlipHorizontal2, !hasSelection, false, true)}

        {/* More Tools Dropdown */}
        <div className="relative">
          <button
            onClick={() => setToolsOpen((v) => !v)}
            title="More 3D modeling & print-prep tools (Measure, Wrap/Hull, Smooth, Mounting Flange, Fit Resize, Auto-Arrange)"
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition ${
              toolsOpen
                ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                : 'text-slate-200 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Wrench className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="hidden xl:inline">Tools</span>
            <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
          </button>
          {toolsOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setToolsOpen(false)} />
              <div className="absolute left-0 top-10 z-40 w-64 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl">
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Design &amp; Sculpt Tools
                </div>
                <button
                  disabled={!hasSingle}
                  onClick={() => {
                    onOpenTool('flange');
                    setToolsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Wrench className="h-3.5 w-3.5 text-amber-400" />
                  <div>
                    <div className="font-medium">Add Wall / Desk Flange</div>
                    <div className="text-[10px] text-slate-400">Auto screw-mount plate for 1 part</div>
                  </div>
                </button>
                <button
                  disabled={!hasMulti}
                  onClick={() => {
                    hullSelected();
                    setToolsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Combine className="h-3.5 w-3.5 text-sky-400" />
                  <div>
                    <div className="font-medium">Wrap / Bridge (Hull)</div>
                    <div className="text-[10px] text-slate-400">Stretch smooth solid skin over 2+ parts</div>
                  </div>
                </button>
                <button
                  disabled={!hasSingle}
                  onClick={() => {
                    onOpenTool('smooth');
                    setToolsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5 text-purple-400" />
                  <div>
                    <div className="font-medium">Smooth / Round Edges</div>
                    <div className="text-[10px] text-slate-400">Soften boxy edges into curves</div>
                  </div>
                </button>
                <button
                  disabled={!hasSingle}
                  onClick={() => {
                    onOpenTool('fitResize');
                    setToolsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Maximize className="h-3.5 w-3.5 text-emerald-400" />
                  <div>
                    <div className="font-medium">Exact Fit Resize (± mm)</div>
                    <div className="text-[10px] text-slate-400">Set exact target mm or tolerance</div>
                  </div>
                </button>
                <button
                  disabled={!hasSingle}
                  onClick={() => {
                    separateSelectedLooseParts();
                    setToolsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Ungroup className="h-3.5 w-3.5 text-teal-400" />
                  <div>
                    <div className="font-medium">Separate Loose Pieces</div>
                    <div className="text-[10px] text-slate-400">Split disconnected islands apart</div>
                  </div>
                </button>

                <div className="my-1 border-t border-slate-800" />
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Measure, Mirror &amp; Layout
                </div>
                <button
                  disabled={!hasSelection}
                  onClick={() => {
                    onOpenTool('measure');
                    setToolsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Ruler className="h-3.5 w-3.5 text-sky-400" />
                  <div>
                    <div className="font-medium">Measure &amp; Gap Ruler</div>
                    <div className="text-[10px] text-slate-400">Exact size &amp; clearance (1–2 parts)</div>
                  </div>
                </button>
                <button
                  disabled={!hasAny}
                  onClick={() => {
                    autoArrangeOnBed(8);
                    setToolsOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <LayoutGrid className="h-3.5 w-3.5 text-emerald-400" />
                  <div>
                    <div className="font-medium">Auto-Arrange on Bed</div>
                    <div className="text-[10px] text-slate-400">Pack all parts flat &amp; neatly spaced</div>
                  </div>
                </button>
                <div className="mt-1 grid grid-cols-3 gap-1 px-1.5 pb-1">
                  {(['x', 'y', 'z'] as const).map((ax) => (
                    <button
                      key={ax}
                      disabled={!hasSelection}
                      onClick={() => {
                        mirrorSelected(ax);
                        setToolsOpen(false);
                      }}
                      className="rounded-md bg-slate-800 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                    >
                      Mirror {ax.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Align Dropdown */}
        <div className="relative">
          <button
            onClick={() => setAlignOpen((v) => !v)}
            disabled={!hasMulti}
            title="Align or stack 2+ selected parts"
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition ${
              !hasMulti
                ? 'cursor-not-allowed text-slate-600'
                : 'text-slate-200 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <AlignCenterHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden xl:inline">Align</span>
          </button>
          {alignOpen && hasMulti && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setAlignOpen(false)} />
              <div className="absolute left-0 top-10 z-40 w-48 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl">
                {(
                  [
                    ['centerX', 'Center Left / Right (X)'],
                    ['centerY', 'Center Front / Back (Y)'],
                    ['centerZ', 'Center Height (Z)'],
                    ['minX', 'Align Left Edges'],
                    ['maxX', 'Align Right Edges'],
                    ['minY', 'Align Front Edges'],
                    ['maxY', 'Align Back Edges'],
                    ['minZ', 'Align Bottoms'],
                    ['maxZ', 'Align Tops'],
                    ['stackZ', 'Stack On Top (Z)'],
                  ] as const
                ).map(([mode, text]) => (
                  <button
                    key={mode}
                    onClick={() => {
                      alignSelected(mode);
                      setAlignOpen(false);
                    }}
                    className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 hover:text-white"
                  >
                    {text}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {toolBtn(dropSelectedToBed, 'Drop', 'Drop flat onto the print bed (Z = 0)', ArrowDownToLine, !hasAny)}
        {toolBtn(duplicateSelected, 'Duplicate', 'Duplicate selected part (Ctrl+D)', Copy, !hasSelection, false, true)}
        {toolBtn(deleteSelected, 'Delete', 'Delete selected part (Del)', Trash2, !hasSelection, false, true)}
      </div>

      {/* Right Printer Picker + Export + Help */}
      <div className="relative flex shrink-0 items-center gap-1.5">
        <div
          className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/70 px-2 py-1"
          title="Choose your 3D printer bed size"
        >
          <Printer className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <select
            value={printerId}
            onChange={(e) => {
              setPrinterId(e.target.value);
              if (e.target.value === 'custom') setBedOpen(true);
            }}
            className="max-w-[140px] truncate bg-transparent text-xs font-medium text-slate-100 outline-none"
          >
            {PRINTER_PRESETS.map((p) => (
              <option key={p.id} value={p.id} className="bg-slate-900 text-slate-100">
                {p.id === 'custom'
                  ? `Custom (${customBed.x}×${customBed.y})`
                  : `${p.name} (${p.bedX}×${p.bedY})`}
              </option>
            ))}
          </select>
          {printerId === 'custom' && (
            <button
              onClick={() => setBedOpen((v) => !v)}
              title="Edit custom build plate size"
              className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/30"
            >
              Edit
            </button>
          )}
        </div>

        {bedOpen && printerId === 'custom' && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setBedOpen(false)} />
            <div className="absolute right-36 top-10 z-40 w-64 rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-2xl">
              <div className="mb-2 text-xs font-semibold text-sky-300">Custom Build Plate Size (mm)</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['x', 'Width X'],
                    ['y', 'Depth Y'],
                    ['z', 'Height Z'],
                  ] as const
                ).map(([axis, lbl]) => (
                  <label key={axis} className="space-y-1">
                    <span className="text-[10px] text-slate-400">{lbl}</span>
                    <input
                      type="number"
                      min={50}
                      max={600}
                      value={customBed[axis]}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isNaN(val)) setCustomBed({ ...customBed, [axis]: val });
                      }}
                      className="w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white outline-none focus:border-sky-400"
                    />
                  </label>
                ))}
              </div>
              <button
                onClick={() => setBedOpen(false)}
                className="mt-2.5 w-full rounded-lg bg-sky-500 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                Done
              </button>
            </div>
          </>
        )}

        {updateInfo && onOpenUpdate && (
          <button
            onClick={onOpenUpdate}
            title={`Newer release ${updateInfo.version} is available on GitHub — click to download`}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-500/20 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/40 transition hover:bg-emerald-500/30"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>{updateInfo.version} Ready</span>
          </button>
        )}

        {canInstall && (
          <button
            onClick={() => void promptInstall()}
            title="Install PrintCraft Studio as an offline app on this computer (Windows / Mac)"
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-500/20 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/40 transition hover:bg-emerald-500/30"
          >
            <MonitorDown className="h-3.5 w-3.5 shrink-0" />
            <span>Install</span>
          </button>
        )}

        <button
          onClick={onOpenExport}
          disabled={!hasAny}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            hasAny
              ? 'bg-sky-500 text-slate-950 shadow-md shadow-sky-500/25 hover:bg-sky-400'
              : 'cursor-not-allowed bg-slate-800 text-slate-500'
          }`}
        >
          <Download className="h-3.5 w-3.5 shrink-0 stroke-[2.5]" />
          <span>Export 3MF / STL</span>
        </button>

        <button
          onClick={onOpenHelp}
          title="Quick Start Guide & Shortcuts"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700/70 text-slate-300 transition hover:bg-slate-800 hover:text-white"
        >
          <HelpCircle className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
};
