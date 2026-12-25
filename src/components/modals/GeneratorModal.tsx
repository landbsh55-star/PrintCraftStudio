import React, { useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  BOARD_PRESETS,
  generateBoxAndLid,
  generateElectronicsCase,
  generateHolderBracket,
  generateNameplate,
  generateOrganizerTray,
  type BoxLidConfig,
  type ElectronicsCaseConfig,
  type HolderBracketConfig,
  type NameplateConfig,
  type OrganizerConfig,
} from '../../engine/generators';
import type { FitTolerance, GeneratorMeta, SceneObject } from '../../types/scene';

export type GeneratorKind = 'boxLid' | 'organizer' | 'holder' | 'electronics' | 'nameplate';

interface GeneratorModalProps {
  kind: GeneratorKind;
  initialMeta?: GeneratorMeta | null;
  printerBed?: { x: number; y: number; z: number };
  onClose: () => void;
  onGenerate: (objs: SceneObject[], message: string, replaceGroupId?: string) => void;
}

const RangeRow: React.FC<{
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
      <span className="font-mono text-sky-300">
        {value} {unit}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="h-1.5 w-full cursor-pointer"
    />
  </div>
);

const TolerancePicker: React.FC<{ value: FitTolerance; onChange: (t: FitTolerance) => void }> = ({
  value,
  onChange,
}) => (
  <div className="space-y-1">
    <span className="text-xs text-slate-300">3D Print Fit Clearance</span>
    <div className="grid grid-cols-3 gap-1.5">
      {(
        [
          ['tight', 'Tight (0.15mm)'],
          ['snug', 'Snug (0.25mm)'],
          ['loose', 'Loose (0.40mm)'],
        ] as [FitTolerance, string][]
      ).map(([t, lbl]) => (
        <button
          key={t}
          onClick={() => onChange(t)}
          className={`rounded-lg py-1.5 text-xs font-medium ${
            value === t ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
          }`}
        >
          {lbl}
        </button>
      ))}
    </div>
  </div>
);

export const GeneratorModal: React.FC<GeneratorModalProps> = ({
  kind,
  initialMeta,
  printerBed = { x: 180, y: 180, z: 180 },
  onClose,
  onGenerate,
}) => {
  const isEditing = Boolean(initialMeta && initialMeta.kind === kind);
  const maxX = Math.max(170, printerBed.x - 4);
  const maxY = Math.max(170, printerBed.y - 4);
  const maxZ = Math.max(160, printerBed.z - 10);

  const [boxCfg, setBoxCfg] = useState<BoxLidConfig>(() =>
    initialMeta?.kind === 'boxLid'
      ? {
          width: 75,
          depth: 55,
          height: 36,
          wall: 2.4,
          cornerRadius: 5,
          includeLid: true,
          lidStyle: 'lipped',
          tolerance: 'snug',
          ...(initialMeta.config as Partial<BoxLidConfig>),
        }
      : {
          width: 75,
          depth: 55,
          height: 36,
          wall: 2.4,
          cornerRadius: 5,
          includeLid: true,
          lidStyle: 'lipped',
          tolerance: 'snug',
        }
  );

  const [orgCfg, setOrgCfg] = useState<OrganizerConfig>(() =>
    initialMeta?.kind === 'organizer'
      ? {
          width: 140,
          depth: 100,
          height: 34,
          cols: 3,
          rows: 2,
          wall: 2.2,
          cornerRadius: 4,
          fingerScoop: true,
          ...(initialMeta.config as Partial<OrganizerConfig>),
        }
      : {
          width: 140,
          depth: 100,
          height: 34,
          cols: 3,
          rows: 2,
          wall: 2.2,
          cornerRadius: 4,
          fingerScoop: true,
        }
  );

  const [holderCfg, setHolderCfg] = useState<HolderBracketConfig>(() =>
    initialMeta?.kind === 'holder'
      ? {
          style: 'cradle',
          width: 72,
          depth: 68,
          height: 55,
          thickness: 4.5,
          slotWidth: 38,
          screwSize: 'M4',
          addGussets: true,
          ...(initialMeta.config as Partial<HolderBracketConfig>),
        }
      : {
          style: 'cradle',
          width: 72,
          depth: 68,
          height: 55,
          thickness: 4.5,
          slotWidth: 38,
          screwSize: 'M4',
          addGussets: true,
        }
  );

  const [elecCfg, setElecCfg] = useState<ElectronicsCaseConfig>(() =>
    initialMeta?.kind === 'electronics'
      ? {
          boardPreset: 'esp32',
          boardLength: BOARD_PRESETS.esp32.length,
          boardWidth: BOARD_PRESETS.esp32.width,
          innerHeight: BOARD_PRESETS.esp32.height,
          wall: 2.2,
          batteryBay: true,
          ventSlots: true,
          usbCutout: true,
          includeLid: true,
          tolerance: 'snug',
          ...(initialMeta.config as Partial<ElectronicsCaseConfig>),
        }
      : {
          boardPreset: 'esp32',
          boardLength: BOARD_PRESETS.esp32.length,
          boardWidth: BOARD_PRESETS.esp32.width,
          innerHeight: BOARD_PRESETS.esp32.height,
          wall: 2.2,
          batteryBay: true,
          ventSlots: true,
          usbCutout: true,
          includeLid: true,
          tolerance: 'snug',
        }
  );

  const [plateCfg, setPlateCfg] = useState<NameplateConfig>({
    text: 'TOOLS',
    width: 72,
    depth: 24,
    baseThickness: 3.6,
    textDepth: 1.6,
    engraved: false,
    keyringHole: true,
  });

  const titles: Record<GeneratorKind, string> = {
    boxLid: 'Box & Matching Lid Builder',
    organizer: 'Drawer / Organizer Tray Builder',
    holder: 'Tool Holder & Wall Bracket Builder',
    electronics: 'Electronics Enclosure Builder',
    nameplate: 'Nameplate / Keychain Builder',
  };

  const handleCreate = () => {
    const gid = isEditing ? initialMeta?.groupId : undefined;
    if (kind === 'boxLid') {
      const objs = generateBoxAndLid(boxCfg);
      onGenerate(
        objs,
        isEditing
          ? 'Updated Box & Lid settings!'
          : boxCfg.includeLid
            ? 'Created custom Box + Lid flat on bed!'
            : 'Created custom Box!',
        gid
      );
    } else if (kind === 'organizer') {
      const objs = generateOrganizerTray(orgCfg);
      onGenerate(
        objs,
        isEditing ? 'Updated Organizer Tray settings!' : `Created ${orgCfg.cols}×${orgCfg.rows} Organizer Tray!`,
        gid
      );
    } else if (kind === 'holder') {
      const objs = generateHolderBracket(holderCfg);
      onGenerate(
        objs,
        isEditing ? 'Updated Tool Holder / Bracket!' : 'Created reinforced Tool Holder / Bracket!',
        gid
      );
    } else if (kind === 'electronics') {
      const objs = generateElectronicsCase(elecCfg);
      onGenerate(
        objs,
        isEditing ? 'Updated Electronics Enclosure!' : 'Created Electronics Case with standoffs & cutouts!',
        gid
      );
    } else {
      const objs = generateNameplate(plateCfg);
      onGenerate(objs, 'Created Nameplate — click Join / Apply Holes to fuse it before printing!');
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-sky-400" />
            <h2 className="text-sm font-bold text-white">{titles[kind]}</h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-3.5 overflow-y-auto p-5">
          {kind === 'boxLid' && (
            <>
              <RangeRow label="Box Width (X)" value={boxCfg.width} min={20} max={maxX} onChange={(v) => setBoxCfg({ ...boxCfg, width: v })} />
              <RangeRow label="Box Depth (Y)" value={boxCfg.depth} min={20} max={maxY} onChange={(v) => setBoxCfg({ ...boxCfg, depth: v })} />
              <RangeRow label="Box Height (Z)" value={boxCfg.height} min={12} max={maxZ} onChange={(v) => setBoxCfg({ ...boxCfg, height: v })} />
              <RangeRow label="Wall Thickness" value={boxCfg.wall} min={1.6} max={6} step={0.2} onChange={(v) => setBoxCfg({ ...boxCfg, wall: v })} />
              <RangeRow label="Corner Roundness" value={boxCfg.cornerRadius} min={0} max={16} onChange={(v) => setBoxCfg({ ...boxCfg, cornerRadius: v })} />
              <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200">
                <span>Generate Matching Lid Side-by-Side</span>
                <input
                  type="checkbox"
                  checked={boxCfg.includeLid}
                  onChange={(e) => setBoxCfg({ ...boxCfg, includeLid: e.target.checked })}
                  className="h-4 w-4 accent-sky-500"
                />
              </label>
              {boxCfg.includeLid && (
                <TolerancePicker value={boxCfg.tolerance} onChange={(t) => setBoxCfg({ ...boxCfg, tolerance: t })} />
              )}
            </>
          )}

          {kind === 'organizer' && (
            <>
              <RangeRow label="Tray Width (X)" value={orgCfg.width} min={40} max={maxX} onChange={(v) => setOrgCfg({ ...orgCfg, width: v })} />
              <RangeRow label="Tray Depth (Y)" value={orgCfg.depth} min={40} max={maxY} onChange={(v) => setOrgCfg({ ...orgCfg, depth: v })} />
              <RangeRow label="Tray Height (Z)" value={orgCfg.height} min={14} max={maxZ} onChange={(v) => setOrgCfg({ ...orgCfg, height: v })} />
              <RangeRow label="Columns (Left/Right)" value={orgCfg.cols} min={1} max={6} unit="bins" onChange={(v) => setOrgCfg({ ...orgCfg, cols: v })} />
              <RangeRow label="Rows (Front/Back)" value={orgCfg.rows} min={1} max={6} unit="bins" onChange={(v) => setOrgCfg({ ...orgCfg, rows: v })} />
              <RangeRow label="Wall & Divider Thickness" value={orgCfg.wall} min={1.6} max={5} step={0.2} onChange={(v) => setOrgCfg({ ...orgCfg, wall: v })} />
              <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200">
                <span>Add Front Finger Scoop Cutout</span>
                <input
                  type="checkbox"
                  checked={orgCfg.fingerScoop}
                  onChange={(e) => setOrgCfg({ ...orgCfg, fingerScoop: e.target.checked })}
                  className="h-4 w-4 accent-sky-500"
                />
              </label>
            </>
          )}

          {kind === 'holder' && (
            <>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['cradle', 'Tool / Drill Cradle'],
                    ['lBracket', 'L-Bracket'],
                    ['hook', 'Wall Hook'],
                  ] as const
                ).map(([st, lbl]) => (
                  <button
                    key={st}
                    onClick={() => setHolderCfg({ ...holderCfg, style: st })}
                    className={`rounded-lg py-2 text-xs font-semibold ${
                      holderCfg.style === st
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <RangeRow label="Width" value={holderCfg.width} min={22} max={160} onChange={(v) => setHolderCfg({ ...holderCfg, width: v })} />
              <RangeRow label="Depth / Reach" value={holderCfg.depth} min={24} max={150} onChange={(v) => setHolderCfg({ ...holderCfg, depth: v })} />
              <RangeRow label="Backplate Height" value={holderCfg.height} min={24} max={150} onChange={(v) => setHolderCfg({ ...holderCfg, height: v })} />
              <RangeRow label="Wall Thickness (Strength)" value={holderCfg.thickness} min={2.8} max={10} step={0.4} onChange={(v) => setHolderCfg({ ...holderCfg, thickness: v })} />
              {holderCfg.style === 'cradle' && (
                <RangeRow
                  label="Tool Handle Slot Width"
                  value={holderCfg.slotWidth}
                  min={14}
                  max={Math.max(16, holderCfg.width - 14)}
                  onChange={(v) => setHolderCfg({ ...holderCfg, slotWidth: v })}
                />
              )}
              <div className="space-y-1">
                <span className="text-xs text-slate-300">Mounting Screw Holes</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['M3', 'M4', 'M5', 'M6'] as const).map((sz) => (
                    <button
                      key={sz}
                      onClick={() => setHolderCfg({ ...holderCfg, screwSize: sz })}
                      className={`rounded-lg py-1.5 text-xs font-medium ${
                        holderCfg.screwSize === sz ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
              {holderCfg.style !== 'hook' && (
                <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200">
                  <span>Side Strength Gussets (Recommended for Heavy Tools)</span>
                  <input
                    type="checkbox"
                    checked={holderCfg.addGussets}
                    onChange={(e) => setHolderCfg({ ...holderCfg, addGussets: e.target.checked })}
                    className="h-4 w-4 accent-sky-500"
                  />
                </label>
              )}
            </>
          )}

          {kind === 'electronics' && (
            <>
              <div className="space-y-1">
                <span className="text-xs text-slate-300">Board Preset</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(BOARD_PRESETS) as ElectronicsCaseConfig['boardPreset'][]).map((key) => (
                    <button
                      key={key}
                      onClick={() => {
                        const p = BOARD_PRESETS[key];
                        setElecCfg({
                          ...elecCfg,
                          boardPreset: key,
                          boardLength: p.length,
                          boardWidth: p.width,
                          innerHeight: p.height,
                        });
                      }}
                      className={`rounded-lg px-2.5 py-1.5 text-left text-xs font-medium ${
                        elecCfg.boardPreset === key
                          ? 'bg-purple-500 text-white'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {BOARD_PRESETS[key].label}
                    </button>
                  ))}
                </div>
              </div>
              <RangeRow label="Board Length (X)" value={elecCfg.boardLength} min={20} max={160} onChange={(v) => setElecCfg({ ...elecCfg, boardLength: v })} />
              <RangeRow label="Board Width (Y)" value={elecCfg.boardWidth} min={18} max={140} onChange={(v) => setElecCfg({ ...elecCfg, boardWidth: v })} />
              <RangeRow label="Inside Height" value={elecCfg.innerHeight} min={10} max={80} onChange={(v) => setElecCfg({ ...elecCfg, innerHeight: v })} />
              <RangeRow label="Wall Thickness" value={elecCfg.wall} min={1.6} max={4.4} step={0.2} onChange={(v) => setElecCfg({ ...elecCfg, wall: v })} />

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['batteryBay', 'Extra Battery Room (+10mm)'],
                    ['usbCutout', 'USB / Power Cutout'],
                    ['ventSlots', 'Cooling Vent Slots'],
                    ['includeLid', 'Matching Snap Lid'],
                  ] as const
                ).map(([field, lbl]) => (
                  <label
                    key={field}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-[11px] text-slate-200"
                  >
                    <span>{lbl}</span>
                    <input
                      type="checkbox"
                      checked={elecCfg[field]}
                      onChange={(e) => setElecCfg({ ...elecCfg, [field]: e.target.checked })}
                      className="h-4 w-4 accent-sky-500"
                    />
                  </label>
                ))}
              </div>
              <TolerancePicker value={elecCfg.tolerance} onChange={(t) => setElecCfg({ ...elecCfg, tolerance: t })} />
            </>
          )}

          {kind === 'nameplate' && (
            <>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Label Text</span>
                <input
                  type="text"
                  value={plateCfg.text}
                  onChange={(e) => setPlateCfg({ ...plateCfg, text: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-semibold text-white outline-none focus:border-sky-400"
                />
              </label>
              <RangeRow label="Plate Width" value={plateCfg.width} min={30} max={170} onChange={(v) => setPlateCfg({ ...plateCfg, width: v })} />
              <RangeRow label="Plate Height (Depth)" value={plateCfg.depth} min={14} max={80} onChange={(v) => setPlateCfg({ ...plateCfg, depth: v })} />
              <RangeRow label="Base Thickness" value={plateCfg.baseThickness} min={2} max={10} step={0.4} onChange={(v) => setPlateCfg({ ...plateCfg, baseThickness: v })} />
              <RangeRow label="Letter Depth / Height" value={plateCfg.textDepth} min={0.8} max={5} step={0.2} onChange={(v) => setPlateCfg({ ...plateCfg, textDepth: v })} />
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200">
                  <span>Engraved (Cut-In) Text</span>
                  <input
                    type="checkbox"
                    checked={plateCfg.engraved}
                    onChange={(e) => setPlateCfg({ ...plateCfg, engraved: e.target.checked })}
                    className="h-4 w-4 accent-sky-500"
                  />
                </label>
                <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200">
                  <span>Keyring Hole</span>
                  <input
                    type="checkbox"
                    checked={plateCfg.keyringHole}
                    onChange={(e) => setPlateCfg({ ...plateCfg, keyringHole: e.target.checked })}
                    className="h-4 w-4 accent-sky-500"
                  />
                </label>
              </div>
            </>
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
            onClick={handleCreate}
            className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            {isEditing ? 'Update Parts' : 'Add to Build Plate'}
          </button>
        </div>
      </div>
    </div>
  );
};
