import React, { useMemo, useState } from 'react';
import {
  Box,
  Cpu,
  Eye,
  EyeOff,
  FileUp,
  Hammer,
  Layers,
  LayoutGrid,
  Lock,
  Package,
  PencilRuler,
  Search,
  Shapes,
  Sparkles,
  Spline,
  Tag,
  Trash2,
  Unlock,
  Wrench,
  X,
} from 'lucide-react';
import { SHAPE_CATALOG, SHAPE_CATEGORIES, type ShapeCategory } from '../engine/shapeCatalog';
import { useStudioStore } from '../store/useStudioStore';
import type { GeneratorKind } from './modals/GeneratorModal';

interface LeftPanelProps {
  onOpenSketch: () => void;
  onImportSTL: () => void;
  onImportSVG: () => void;
  onOpenGenerator: (kind: GeneratorKind) => void;
}

type TabId = 'shapes' | 'builders' | 'sketch' | 'parts';

const CATEGORY_META: Record<
  ShapeCategory,
  { heading: string; textClass: string; hoverBorder: string; Icon: React.FC<any> }
> = {
  basic: {
    heading: 'Basic & Geometric',
    textClass: 'text-sky-400',
    hoverBorder: 'hover:border-sky-500/60',
    Icon: Box,
  },
  curved: {
    heading: 'Curved & Contoured',
    textClass: 'text-teal-400',
    hoverBorder: 'hover:border-teal-400/60',
    Icon: Spline,
  },
  holders: {
    heading: 'Holders, Channels & Bins',
    textClass: 'text-emerald-400',
    hoverBorder: 'hover:border-emerald-400/60',
    Icon: Package,
  },
  mechanical: {
    heading: 'Hardware & Mechanical',
    textClass: 'text-amber-400',
    hoverBorder: 'hover:border-amber-400/60',
    Icon: Wrench,
  },
  creative: {
    heading: 'Labels, Knobs & Creative',
    textClass: 'text-pink-400',
    hoverBorder: 'hover:border-pink-400/60',
    Icon: Tag,
  },
};

export const LeftPanel: React.FC<LeftPanelProps> = ({
  onOpenSketch,
  onImportSTL,
  onImportSVG,
  onOpenGenerator,
}) => {
  const [tab, setTab] = useState<TabId>('shapes');
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<'all' | ShapeCategory>('all');

  const objects = useStudioStore((s) => s.objects);
  const selectedIds = useStudioStore((s) => s.selectedIds);
  const addShapeFromCatalog = useStudioStore((s) => s.addShapeFromCatalog);
  const selectOnly = useStudioStore((s) => s.selectOnly);
  const toggleSelect = useStudioStore((s) => s.toggleSelect);
  const updateObject = useStudioStore((s) => s.updateObject);
  const deleteSelected = useStudioStore((s) => s.deleteSelected);

  const filteredShapes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return SHAPE_CATALOG.filter((item) => {
      if (activeCat !== 'all' && item.category !== activeCat) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.shortDesc.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [search, activeCat]);

  const tabBtn = (id: TabId, label: string, Icon: React.FC<any>, badge?: number) => (
    <button
      onClick={() => setTab(id)}
      className={`flex flex-1 flex-col items-center gap-0.5 rounded-lg py-2 text-[11px] font-medium transition ${
        tab === id
          ? 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/40'
          : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
      }`}
    >
      <div className="relative">
        <Icon className="h-4 w-4" />
        {badge !== undefined && badge > 0 && (
          <span className="absolute -right-3 -top-1.5 rounded-full bg-sky-500 px-1.5 text-[9px] font-bold text-slate-950">
            {badge}
          </span>
        )}
      </div>
      <span>{label}</span>
    </button>
  );

  const visibleCategories: ShapeCategory[] =
    activeCat === 'all' ? ['basic', 'curved', 'holders', 'mechanical', 'creative'] : [activeCat];

  return (
    <aside className="flex h-full w-76 shrink-0 flex-col border-r border-slate-800 bg-slate-900/95 select-none">
      {/* Mode Tabs */}
      <div className="flex gap-1 border-b border-slate-800 p-2">
        {tabBtn('shapes', 'Shapes', Shapes)}
        {tabBtn('builders', 'Builders', Sparkles)}
        {tabBtn('sketch', 'Draw/Import', PencilRuler)}
        {tabBtn('parts', 'Parts', Layers, objects.length)}
      </div>

      {/* Shapes Search + Category Filter Bar */}
      {tab === 'shapes' && (
        <div className="space-y-2 border-b border-slate-800/80 bg-slate-950/40 p-2.5">
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 focus-within:border-sky-400">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${SHAPE_CATALOG.length} shapes (cradle, hook, bin...)`}
              className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none"
            />
            {search && (
              <button onClick={() => setSearch('')} className="text-slate-400 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            <button
              onClick={() => setActiveCat('all')}
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                activeCat === 'all'
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
              }`}
            >
              All ({SHAPE_CATALOG.length})
            </button>
            {SHAPE_CATEGORIES.map((c) => (
              <button
                key={c.id}
                onClick={() => setActiveCat(c.id)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                  activeCat === c.id
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-3">
        {tab === 'shapes' && (
          <div className="space-y-4">
            {filteredShapes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-400">
                No shapes match &ldquo;{search}&rdquo;. Try <strong>cradle</strong>, <strong>curved</strong>,{' '}
                <strong>hook</strong>, or <strong>hole</strong>.
              </div>
            ) : (
              visibleCategories.map((cat) => {
                const items = filteredShapes.filter((s) => s.category === cat);
                if (items.length === 0) return null;
                const meta = CATEGORY_META[cat];
                const Icon = meta.Icon;
                return (
                  <div key={cat}>
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className={`text-[11px] font-semibold uppercase tracking-wider ${meta.textClass}`}>
                        {meta.heading}
                      </h3>
                      <span className="text-[10px] text-slate-500">{items.length}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {items.map((item) => (
                        <button
                          key={item.kind}
                          onClick={() => addShapeFromCatalog(item.kind)}
                          title={item.shortDesc}
                          className={`group flex flex-col items-start rounded-xl border border-slate-800 bg-slate-950/60 p-2 text-left transition ${meta.hoverBorder} hover:bg-slate-800/80`}
                        >
                          <div className="mb-0.5 flex items-center gap-1.5">
                            <Icon className={`h-3.5 w-3.5 shrink-0 ${meta.textClass} transition group-hover:scale-110`} />
                            <span className="line-clamp-1 text-[11px] font-semibold text-slate-100">
                              {item.label}
                            </span>
                          </div>
                          <span className="line-clamp-2 text-[10px] leading-snug text-slate-400">
                            {item.shortDesc}
                          </span>
                          {item.defaultIsHole && (
                            <span className="mt-1 rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-rose-300">
                              Hole Cutter
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'builders' && (
          <div className="space-y-2.5">
            <p className="text-xs leading-relaxed text-slate-400">
              Start any common project with simple sliders, then customize it freely with shapes, holes, or text.
            </p>
            {(
              [
                {
                  id: 'boxLid' as GeneratorKind,
                  title: 'Box & Matching Lid',
                  desc: 'Custom containers with rounded corners & Tight/Snug/Loose lid fit.',
                  icon: Package,
                  accent: 'text-sky-400',
                },
                {
                  id: 'organizer' as GeneratorKind,
                  title: 'Drawer / Organizer Tray',
                  desc: 'Multi-compartment bins & desk tool trays with finger scoops.',
                  icon: LayoutGrid,
                  accent: 'text-teal-400',
                },
                {
                  id: 'holder' as GeneratorKind,
                  title: 'Tool Holder & Bracket',
                  desc: 'Drill/tool cradles, reinforced L-brackets, and heavy-duty wall hooks.',
                  icon: Hammer,
                  accent: 'text-amber-400',
                },
                {
                  id: 'electronics' as GeneratorKind,
                  title: 'Electronics Enclosure',
                  desc: 'Raspberry Pi, ESP32-S3, Arduino, or custom case with standoffs & USB cutout.',
                  icon: Cpu,
                  accent: 'text-purple-400',
                },
                {
                  id: 'nameplate' as GeneratorKind,
                  title: 'Nameplate / Keychain',
                  desc: 'Raised or engraved 3D labels, tool bin tags, and keychains.',
                  icon: Tag,
                  accent: 'text-emerald-400',
                },
              ]
            ).map((card) => (
              <button
                key={card.id}
                onClick={() => onOpenGenerator(card.id)}
                className="flex w-full items-start gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-left transition hover:border-sky-500/60 hover:bg-slate-800/80"
              >
                <div className="mt-0.5 rounded-lg bg-slate-800 p-2">
                  <card.icon className={`h-4 w-4 ${card.accent}`} />
                </div>
                <div>
                  <div className="text-xs font-semibold text-white">{card.title}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-400">{card.desc}</div>
                </div>
              </button>
            ))}
          </div>
        )}

        {tab === 'sketch' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
                <PencilRuler className="h-4 w-4" />
                <span>2D Sketch Studio → 3D</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                Draw &amp; bend curves, mirror left/right, punch M2–M8 screw holes, trace over a calibrated photo, or spin 360° into knobs &amp; cups. Re-editable anytime!
              </p>
              <button
                onClick={onOpenSketch}
                className="mt-2.5 w-full rounded-lg bg-sky-500 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
              >
                Open 2D Sketch Studio
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                <FileUp className="h-4 w-4" />
                <span>Import Existing .STL</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                Bring in any downloaded STL model to resize it, cut new holes, add mounting tabs, or split it for your A1 Mini.
              </p>
              <button
                onClick={onImportSTL}
                className="mt-2.5 w-full rounded-lg border border-slate-700 bg-slate-800 py-2 text-xs font-semibold text-slate-100 transition hover:bg-slate-700"
              >
                Choose .STL File...
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                <FileUp className="h-4 w-4" />
                <span>Import .SVG Logo / Outline</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                Turn any flat SVG icon, logo, or silhouette into a crisp 3D-printable shape or stamp.
              </p>
              <button
                onClick={onImportSVG}
                className="mt-2.5 w-full rounded-lg border border-slate-700 bg-slate-800 py-2 text-xs font-semibold text-slate-100 transition hover:bg-slate-700"
              >
                Choose .SVG File...
              </button>
            </div>
          </div>
        )}

        {tab === 'parts' && (
          <div className="space-y-1.5">
            {objects.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-500">
                No parts on the build plate yet.
              </div>
            ) : (
              objects.map((obj) => {
                const isSel = selectedIds.includes(obj.id);
                return (
                  <div
                    key={obj.id}
                    onClick={(e) => (e.shiftKey ? toggleSelect(obj.id) : selectOnly(obj.id))}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition ${
                      isSel
                        ? 'border-sky-500/70 bg-sky-500/15'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white/20"
                        style={{ backgroundColor: obj.isHole ? '#f43f5e' : obj.color }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-slate-100">{obj.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {obj.isHole ? 'Hole (Cutter)' : 'Solid'}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => updateObject(obj.id, { visible: !obj.visible })}
                        title={obj.visible ? 'Hide part' : 'Show part'}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                      >
                        {obj.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        onClick={() => updateObject(obj.id, { locked: !obj.locked })}
                        title={obj.locked ? 'Unlock part' : 'Lock position'}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                      >
                        {obj.locked ? <Lock className="h-3.5 w-3.5 text-amber-400" /> : <Unlock className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                );
              })
            )}

            {selectedIds.length > 0 && (
              <button
                onClick={deleteSelected}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Selected ({selectedIds.length})</span>
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
