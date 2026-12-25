import React, { useEffect, useState } from 'react';
import { TopBar } from './components/TopBar';
import { LeftPanel } from './components/LeftPanel';
import { Viewport3D } from './components/Viewport3D';
import { RightInspector } from './components/RightInspector';
import { SketchModal } from './components/modals/SketchModal';
import { GeneratorModal, type GeneratorKind } from './components/modals/GeneratorModal';
import { SplitModal } from './components/modals/SplitModal';
import { HollowModal } from './components/modals/HollowModal';
import { ArrayModal } from './components/modals/ArrayModal';
import { ExportModal } from './components/modals/ExportModal';
import { ToolsModal, type ActiveToolModal } from './components/modals/ToolsModal';
import { HelpModal } from './components/modals/HelpModal';
import { initManifoldEngine } from './engine/manifoldEngine';
import { exportTo3MF, exportToBinarySTL, importSTLBuffer, importSVGText } from './engine/exporters';
import { useStudioStore } from './store/useStudioStore';
import type { ProjectFileV1, SceneObject } from './types/scene';

function triggerBrowserDownload(data: Uint8Array | string, filename: string, mime: string) {
  const blob =
    typeof data === 'string'
      ? new Blob([data], { type: mime })
      : new Blob([new Uint8Array(data)], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pickBrowserFile(accept: string, asText: boolean): Promise<{ name: string; content?: string; data?: Uint8Array } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (asText) {
        resolve({ name: file.name, content: await file.text() });
      } else {
        const buf = await file.arrayBuffer();
        resolve({ name: file.name, data: new Uint8Array(buf) });
      }
    };
    input.click();
  });
}

export function App() {
  const engineReady = useStudioStore((s) => s.engineReady);
  const engineError = useStudioStore((s) => s.engineError);
  const objects = useStudioStore((s) => s.objects);
  const selectedIds = useStudioStore((s) => s.selectedIds);
  const metricsMap = useStudioStore((s) => s.metricsMap);
  const projectName = useStudioStore((s) => s.projectName);
  const toast = useStudioStore((s) => s.toast);

  const [sketchOpen, setSketchOpen] = useState(false);
  const [editingSketch, setEditingSketch] = useState<SceneObject | null>(null);
  const [generatorKind, setGeneratorKind] = useState<GeneratorKind | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [hollowOpen, setHollowOpen] = useState(false);
  const [arrayOpen, setArrayOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<ActiveToolModal | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  // Initialize Manifold WASM engine once at startup
  useEffect(() => {
    let active = true;
    initManifoldEngine()
      .then(async () => {
        if (!active) return;
        useStudioStore.getState().setEngineReady(true, null);

        // If launched by double-clicking a .pc3d file, load it immediately
        if (window.electronAPI?.getLaunchFile) {
          const launch = await window.electronAPI.getLaunchFile();
          if (launch?.content) {
            try {
              const parsed = JSON.parse(launch.content) as ProjectFileV1;
              useStudioStore.getState().loadProject(parsed, launch.filePath);
            } catch {
              // ignore invalid
            }
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        useStudioStore.getState().setEngineReady(false, String(err?.message ?? err));
      });

    const unsub = window.electronAPI?.onOpenProjectFile?.((payload) => {
      try {
        const parsed = JSON.parse(payload.content) as ProjectFileV1;
        useStudioStore.getState().loadProject(parsed, payload.filePath);
      } catch {
        useStudioStore.getState().showToast('Could not open that project file', 'error');
      }
    });

    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  // Auto-dismiss toasts after 3.8s
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => {
      if (useStudioStore.getState().toast?.id === toast.id) {
        useStudioStore.getState().clearToast();
      }
    }, 3800);
    return () => clearTimeout(t);
  }, [toast]);

  // Save project handler
  const handleSaveProject = async () => {
    const store = useStudioStore.getState();
    const payload = JSON.stringify(store.serializeProject(), null, 2);
    const safeName = `${store.projectName.replace(/[^a-z0-9_\- ]/gi, '_').trim() || 'project'}.pc3d`;

    if (window.electronAPI?.saveDirect && store.projectPath) {
      await window.electronAPI.saveDirect({ filePath: store.projectPath, content: payload });
      store.markSaved(store.projectName, store.projectPath);
      store.showToast(`Saved "${store.projectName}"`, 'success');
      return;
    }

    if (window.electronAPI?.saveFileDialog) {
      const res = await window.electronAPI.saveFileDialog({
        defaultName: safeName,
        filters: [{ name: 'PrintCraft Project', extensions: ['pc3d'] }],
        data: payload,
        isText: true,
      });
      if (!res.canceled && res.filePath) {
        const cleanName = (res.name || safeName).replace(/\.pc3d$/i, '');
        store.markSaved(cleanName, res.filePath);
        store.showToast(`Saved "${cleanName}.pc3d"`, 'success');
      }
    } else {
      triggerBrowserDownload(payload, safeName, 'application/json');
      store.markSaved(store.projectName, null);
      store.showToast(`Downloaded "${safeName}"`, 'success');
    }
  };

  // Open project handler
  const handleOpenProject = async () => {
    const store = useStudioStore.getState();
    let res: { name?: string; filePath?: string; content?: string } | null = null;
    if (window.electronAPI?.openFileDialog) {
      const r = await window.electronAPI.openFileDialog({
        filters: [{ name: 'PrintCraft Project', extensions: ['pc3d', 'json'] }],
        asText: true,
      });
      if (!r.canceled) res = r;
    } else {
      const r = await pickBrowserFile('.pc3d,.json', true);
      if (r) res = r;
    }
    if (!res?.content) return;
    try {
      const parsed = JSON.parse(res.content) as ProjectFileV1;
      store.loadProject(parsed, res.filePath ?? null);
    } catch {
      store.showToast('Could not read that project file', 'error');
    }
  };

  // Import existing STL file
  const handleImportSTL = async () => {
    const store = useStudioStore.getState();
    let res: { name?: string; data?: Uint8Array } | null = null;
    if (window.electronAPI?.openFileDialog) {
      const r = await window.electronAPI.openFileDialog({
        filters: [{ name: '3D STL Mesh', extensions: ['stl'] }],
        asText: false,
      });
      if (!r.canceled) res = r;
    } else {
      const r = await pickBrowserFile('.stl', false);
      if (r) res = r;
    }
    if (!res?.data) return;
    try {
      const buf = res.data.buffer.slice(res.data.byteOffset, res.data.byteOffset + res.data.byteLength);
      const { meshData, triangleCount } = importSTLBuffer(buf as ArrayBuffer);
      const obj: SceneObject = {
        id: `stl_${Date.now().toString(36)}`,
        name: (res.name || 'Imported STL').replace(/\.stl$/i, ''),
        kind: 'customMesh',
        isHole: false,
        color: '#22c55e',
        visible: true,
        locked: false,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { meshData },
      };
      store.addCustomObjects([obj], true, `Imported "${obj.name}" (${triangleCount.toLocaleString()} triangles)`);
      store.requestCamera('fit');
    } catch (err: any) {
      store.showToast(`STL import failed: ${err?.message ?? 'Invalid file'}`, 'error');
    }
  };

  // Import SVG vector file
  const handleImportSVG = async () => {
    const store = useStudioStore.getState();
    let res: { name?: string; content?: string } | null = null;
    if (window.electronAPI?.openFileDialog) {
      const r = await window.electronAPI.openFileDialog({
        filters: [{ name: 'SVG Vector Graphic', extensions: ['svg'] }],
        asText: true,
      });
      if (!r.canceled) res = r;
    } else {
      const r = await pickBrowserFile('.svg', true);
      if (r) res = r;
    }
    if (!res?.content) return;
    try {
      const polygons = importSVGText(res.content, 65);
      const obj: SceneObject = {
        id: `svg_${Date.now().toString(36)}`,
        name: (res.name || 'SVG Shape').replace(/\.svg$/i, ''),
        kind: 'sketch',
        isHole: false,
        color: '#f59e0b',
        visible: true,
        locked: false,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: { height: 5, polygons },
      };
      store.addCustomObjects([obj], true, `Extruded SVG "${obj.name}" into 3D!`);
      store.requestCamera('fit');
    } catch (err: any) {
      store.showToast(`SVG import failed: ${err?.message ?? 'No closed paths found'}`, 'error');
    }
  };

  // Export 3MF / STL handler
  const handleExport = async (format: '3mf' | 'stl', scope: 'all' | 'selected', mergeAll: boolean) => {
    const store = useStudioStore.getState();
    const targetObjects =
      scope === 'selected'
        ? store.objects.filter((o) => store.selectedIds.includes(o.id) || (o.visible && o.isHole))
        : store.objects;

    const baseName = store.projectName.replace(/[^a-z0-9_\- ]/gi, '_').trim() || 'printcraft_model';
    const fileName = `${baseName}.${format}`;

    try {
      const bytes =
        format === '3mf'
          ? await exportTo3MF(targetObjects, mergeAll)
          : exportToBinarySTL(targetObjects, true);

      if (window.electronAPI?.saveFileDialog) {
        const res = await window.electronAPI.saveFileDialog({
          defaultName: fileName,
          filters: [
            format === '3mf'
              ? { name: '3MF 3D Print File (Bambu Studio)', extensions: ['3mf'] }
              : { name: 'STL 3D Mesh File', extensions: ['stl'] },
          ],
          data: bytes,
          isText: false,
        });
        if (!res.canceled) {
          store.showToast(`Exported watertight "${res.name || fileName}"!`, 'success');
        }
      } else {
        triggerBrowserDownload(bytes, fileName, 'application/octet-stream');
        store.showToast(`Downloaded "${fileName}"!`, 'success');
      }
    } catch (err: any) {
      store.showToast(`Export failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (sketchOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const store = useStudioStore.getState();
      const ctrl = e.ctrlKey || e.metaKey;

      if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        store.undo();
      } else if ((ctrl && e.key.toLowerCase() === 'y') || (ctrl && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        store.redo();
      } else if (ctrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveProject();
      } else if (ctrl && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        store.duplicateSelected();
      } else if (ctrl && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        store.combineSelected();
      } else if (ctrl && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        store.selectAll();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (store.selectedIds.length > 0) {
          e.preventDefault();
          store.deleteSelected();
        }
      } else if (!ctrl && e.key.toLowerCase() === 'w') {
        store.setTransformMode('translate');
      } else if (!ctrl && e.key.toLowerCase() === 'e') {
        store.setTransformMode('rotate');
      } else if (!ctrl && e.key.toLowerCase() === 'r') {
        store.setTransformMode('scale');
      } else if (!ctrl && e.key.toLowerCase() === 'h') {
        store.toggleHoleSelected();
      } else if (!ctrl && e.key.toLowerCase() === 'f') {
        store.requestCamera('fit');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sketchOpen]);

  const selectedObj = selectedIds.length === 1 ? objects.find((o) => o.id === selectedIds[0]) : undefined;
  const activePrinter = useStudioStore((s) => s.getActivePrinter)();
  const solidCount = objects.filter((o) => o.visible && !o.isHole).length;
  const holeCount = objects.filter((o) => o.visible && o.isHole).length;
  const selectedSolidCount = objects.filter((o) => selectedIds.includes(o.id) && o.visible && !o.isHole).length;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <TopBar
        onOpenProject={handleOpenProject}
        onSaveProject={handleSaveProject}
        onOpenExport={() => setExportOpen(true)}
        onOpenHollow={() => setHollowOpen(true)}
        onOpenSplit={() => setSplitOpen(true)}
        onOpenArray={() => setArrayOpen(true)}
        onOpenTool={(t) => setActiveTool(t)}
        onOpenHelp={() => setHelpOpen(true)}
      />

      <div className="relative flex min-h-0 flex-1">
        <LeftPanel
          onOpenSketch={() => {
            setEditingSketch(null);
            setSketchOpen(true);
          }}
          onImportSTL={handleImportSTL}
          onImportSVG={handleImportSVG}
          onOpenGenerator={(k) => setGeneratorKind(k)}
        />

        <main className="relative min-w-0 flex-1">
          <Viewport3D />

          {!engineReady && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/90 backdrop-blur">
              <div className="rounded-2xl border border-slate-800 bg-slate-900 px-6 py-5 text-center shadow-2xl">
                {engineError ? (
                  <>
                    <div className="text-sm font-bold text-rose-400">3D Engine Failed to Start</div>
                    <p className="mt-1 max-w-md text-xs text-slate-400">{engineError}</p>
                  </>
                ) : (
                  <>
                    <div className="mx-auto mb-2.5 h-7 w-7 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                    <div className="text-sm font-semibold text-white">Starting Watertight 3D Engine...</div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Toast Notification */}
          {toast && (
            <div className="pointer-events-none absolute inset-x-0 bottom-11 z-30 flex justify-center">
              <div
                className={`rounded-xl border px-4 py-2 text-xs font-semibold shadow-2xl backdrop-blur ${
                  toast.tone === 'success'
                    ? 'border-emerald-500/50 bg-emerald-950/90 text-emerald-200'
                    : toast.tone === 'warning'
                      ? 'border-amber-500/50 bg-amber-950/90 text-amber-200'
                      : toast.tone === 'error'
                        ? 'border-rose-500/50 bg-rose-950/90 text-rose-200'
                        : 'border-sky-500/40 bg-slate-900/95 text-sky-200'
                }`}
              >
                {toast.text}
              </div>
            </div>
          )}
        </main>

        <RightInspector
          onOpenSplit={() => setSplitOpen(true)}
          onEditSketch={(obj) => {
            setEditingSketch(obj);
            setSketchOpen(true);
          }}
        />
      </div>

      {/* Modals */}
      {sketchOpen && (
        <SketchModal
          initialObject={editingSketch}
          printerBed={{ x: activePrinter.bedX, y: activePrinter.bedY }}
          onClose={() => {
            setSketchOpen(false);
            setEditingSketch(null);
          }}
          onCreate={(obj) => {
            useStudioStore.getState().addCustomObjects([obj], true, `Created 3D Sketch "${obj.name}"!`);
            useStudioStore.getState().requestCamera('fit');
          }}
          onUpdate={(id, newName, paramsPatch) => {
            const store = useStudioStore.getState();
            const existing = store.objects.find((o) => o.id === id);
            if (!existing) return;
            store.updateObject(
              id,
              {
                name: newName,
                params: { ...existing.params, ...paramsPatch },
              },
              true
            );
            store.showToast(`Updated 2D Sketch "${newName}"!`, 'success');
          }}
        />
      )}

      {generatorKind && (
        <GeneratorModal
          kind={generatorKind}
          onClose={() => setGeneratorKind(null)}
          onGenerate={(objs, msg) => {
            useStudioStore.getState().addCustomObjects(objs, true, msg);
            useStudioStore.getState().requestCamera('fit');
          }}
        />
      )}

      {splitOpen && selectedObj && (
        <SplitModal
          partName={selectedObj.name}
          onClose={() => setSplitOpen(false)}
          onApply={(opts) => useStudioStore.getState().splitSelected(opts)}
        />
      )}

      {hollowOpen && selectedObj && (
        <HollowModal
          partName={selectedObj.name}
          onClose={() => setHollowOpen(false)}
          onApply={(wall, openTop) => useStudioStore.getState().hollowSelected(wall, openTop)}
        />
      )}

      {arrayOpen && selectedObj && (
        <ArrayModal
          partName={selectedObj.name}
          onClose={() => setArrayOpen(false)}
          onLinear={(cx, cy, sx, sy) => useStudioStore.getState().arraySelectedLinear(cx, cy, sx, sy)}
          onCircular={(n, r) => useStudioStore.getState().arraySelectedCircular(n, r)}
        />
      )}

      {exportOpen && (
        <ExportModal
          projectName={projectName}
          solidCount={solidCount}
          holeCount={holeCount}
          selectedSolidCount={selectedSolidCount}
          onClose={() => setExportOpen(false)}
          onExport={handleExport}
        />
      )}

      {activeTool && (
        <ToolsModal
          tool={activeTool}
          selectedObjects={objects.filter((o) => selectedIds.includes(o.id))}
          metricsMap={metricsMap}
          onClose={() => setActiveTool(null)}
          onSmooth={(s, n) => useStudioStore.getState().smoothSelected(s, n)}
          onFlange={(opts, merge) => useStudioStore.getState().addFlangeToSelected(opts, merge)}
          onFitResize={(opts) => useStudioStore.getState().resizeSelectedFit(opts)}
        />
      )}

      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
    </div>
  );
}

export default App;
