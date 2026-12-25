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
import {
  clearAutosaveDraft,
  loadAutosaveDraft,
  saveAutosaveDraft,
  useStudioStore,
} from './store/useStudioStore';
import type { GeneratorMeta, ProjectFileV1, SceneObject } from './types/scene';

const APP_VERSION = '1.4.0';

function isNewerSemver(latestTag: string, current: string): boolean {
  const a = latestTag.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const b = current.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) > (b[i] ?? 0)) return true;
    if ((a[i] ?? 0) < (b[i] ?? 0)) return false;
  }
  return false;
}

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
  const dirty = useStudioStore((s) => s.dirty);
  const toast = useStudioStore((s) => s.toast);

  const [sketchOpen, setSketchOpen] = useState(false);
  const [editingSketch, setEditingSketch] = useState<SceneObject | null>(null);
  const [generatorKind, setGeneratorKind] = useState<GeneratorKind | null>(null);
  const [editingGeneratorMeta, setEditingGeneratorMeta] = useState<GeneratorMeta | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [hollowOpen, setHollowOpen] = useState(false);
  const [arrayOpen, setArrayOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<ActiveToolModal | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [recoveryDraft, setRecoveryDraft] = useState<{ savedAt: number; project: ProjectFileV1 } | null>(null);
  const [updateInfo, setUpdateInfo] = useState<{ version: string; url: string } | null>(null);

  // Initialize Manifold WASM engine once at startup
  useEffect(() => {
    let active = true;
    initManifoldEngine()
      .then(async () => {
        if (!active) return;
        useStudioStore.getState().setEngineReady(true, null);

        // If launched by double-clicking a .pc3d file, load it immediately
        let loadedLaunch = false;
        if (window.electronAPI?.getLaunchFile) {
          const launch = await window.electronAPI.getLaunchFile();
          if (launch?.content) {
            try {
              const parsed = JSON.parse(launch.content) as ProjectFileV1;
              useStudioStore.getState().loadProject(parsed, launch.filePath);
              loadedLaunch = true;
            } catch {
              // ignore invalid
            }
          }
        }
        // Offer recovery draft if scene is empty and an unsaved draft exists from a previous session
        if (!loadedLaunch && useStudioStore.getState().objects.length === 0) {
          const draft = loadAutosaveDraft();
          if (draft) setRecoveryDraft(draft);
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

  // Auto-dismiss toasts (give action toasts extra time so users can click "Open in Slicer")
  useEffect(() => {
    if (!toast) return;
    const ms = toast.actionLabel ? 7500 : 3800;
    const t = setTimeout(() => {
      if (useStudioStore.getState().toast?.id === toast.id) {
        useStudioStore.getState().clearToast();
      }
    }, ms);
    return () => clearTimeout(t);
  }, [toast]);

  // Sync unsaved dirty state to Electron window close guard & browser beforeunload
  useEffect(() => {
    const hasUnsaved = dirty && objects.length > 0;
    window.electronAPI?.setDirty?.(hasUnsaved);
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsaved) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty, objects.length]);

  // Debounced autosave draft to localStorage while working on unsaved edits
  useEffect(() => {
    if (!dirty || objects.length === 0) return;
    const t = setTimeout(() => {
      saveAutosaveDraft(useStudioStore.getState().serializeProject());
    }, 1500);
    return () => clearTimeout(t);
  }, [dirty, objects, projectName]);

  // Quiet non-blocking update check against GitHub Releases (fails silently offline)
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    fetch('https://api.github.com/repos/landbsh55-star/PrintCraftStudio/releases/latest', {
      signal: ctrl.signal,
      headers: { Accept: 'application/vnd.github+json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.tag_name && data?.html_url && isNewerSemver(String(data.tag_name), APP_VERSION)) {
          setUpdateInfo({ version: String(data.tag_name), url: String(data.html_url) });
        }
      })
      .catch(() => {
        // offline or rate-limited — stay completely silent
      })
      .finally(() => clearTimeout(timer));
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, []);

  const confirmDiscardIfDirty = (): boolean => {
    const s = useStudioStore.getState();
    if (!s.dirty || s.objects.length === 0) return true;
    return window.confirm('You have unsaved changes. Continue without saving?');
  };

  const handleNewProject = () => {
    if (!confirmDiscardIfDirty()) return;
    clearAutosaveDraft();
    setRecoveryDraft(null);
    useStudioStore.getState().newProject();
  };

  // Save project handler (forceDialog = Save As)
  const handleSaveProject = async (forceDialog = false) => {
    const store = useStudioStore.getState();
    const payload = JSON.stringify(store.serializeProject(), null, 2);
    const safeName = `${store.projectName.replace(/[^a-z0-9_\- ]/gi, '_').trim() || 'project'}.pc3d`;

    if (!forceDialog && window.electronAPI?.saveDirect && store.projectPath) {
      await window.electronAPI.saveDirect({ filePath: store.projectPath, content: payload });
      store.markSaved(store.projectName, store.projectPath);
      clearAutosaveDraft();
      setRecoveryDraft(null);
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
        clearAutosaveDraft();
        setRecoveryDraft(null);
        store.showToast(`Saved "${cleanName}.pc3d"`, 'success');
      }
    } else {
      triggerBrowserDownload(payload, safeName, 'application/json');
      store.markSaved(store.projectName, null);
      clearAutosaveDraft();
      setRecoveryDraft(null);
      store.showToast(`Downloaded "${safeName}"`, 'success');
    }
  };

  // Open project handler
  const handleOpenProject = async () => {
    if (!confirmDiscardIfDirty()) return;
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
      clearAutosaveDraft();
      setRecoveryDraft(null);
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
          store.showToast(
            `Exported watertight "${res.name || fileName}"!`,
            'success',
            res.filePath && window.electronAPI?.openPath
              ? { label: 'Open in Slicer', path: res.filePath }
              : undefined
          );
        }
      } else {
        triggerBrowserDownload(bytes, fileName, 'application/octet-stream');
        store.showToast(`Downloaded "${fileName}"!`, 'success');
      }
    } catch (err: any) {
      store.showToast(`Export failed: ${err?.message ?? 'Geometry error'}`, 'error');
    }
  };

  const anyModalOpen = Boolean(
    sketchOpen || generatorKind || splitOpen || hollowOpen || arrayOpen || activeTool || exportOpen || helpOpen
  );

  // Global keyboard shortcuts (cleanly paused while any modal is open; Esc closes modals)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (anyModalOpen) {
        if (e.key === 'Escape' && !sketchOpen) {
          e.preventDefault();
          setGeneratorKind(null);
          setEditingGeneratorMeta(null);
          setSplitOpen(false);
          useStudioStore.getState().setSplitPreview(null);
          setHollowOpen(false);
          setArrayOpen(false);
          setActiveTool(null);
          setExportOpen(false);
          setHelpOpen(false);
        }
        return;
      }
      const el = e.target as HTMLInputElement | null;
      const tag = el?.tagName;
      const isTypingInput =
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tag === 'INPUT' && el?.type !== 'range' && el?.type !== 'checkbox' && el?.type !== 'button');
      if (isTypingInput) return;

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
        void handleSaveProject(e.shiftKey);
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
  }, [anyModalOpen, sketchOpen]);

  const selectedObj = selectedIds.length === 1 ? objects.find((o) => o.id === selectedIds[0]) : undefined;
  const activePrinter = useStudioStore((s) => s.getActivePrinter)();
  const solidCount = objects.filter((o) => o.visible && !o.isHole).length;
  const holeCount = objects.filter((o) => o.visible && o.isHole).length;
  const selectedSolidCount = objects.filter((o) => selectedIds.includes(o.id) && o.visible && !o.isHole).length;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <TopBar
        onNewProject={handleNewProject}
        onOpenProject={handleOpenProject}
        onSaveProject={() => void handleSaveProject(false)}
        onSaveAsProject={() => void handleSaveProject(true)}
        onOpenExport={() => setExportOpen(true)}
        onOpenHollow={() => setHollowOpen(true)}
        onOpenSplit={() => setSplitOpen(true)}
        onOpenArray={() => setArrayOpen(true)}
        onOpenTool={(t) => setActiveTool(t)}
        onOpenHelp={() => setHelpOpen(true)}
        updateInfo={updateInfo}
        onOpenUpdate={() => {
          if (!updateInfo) return;
          if (window.electronAPI?.openExternal) {
            void window.electronAPI.openExternal(updateInfo.url);
          } else {
            window.open(updateInfo.url, '_blank', 'noopener,noreferrer');
          }
        }}
      />

      <div className="relative flex min-h-0 flex-1">
        <LeftPanel
          onOpenSketch={() => {
            setEditingSketch(null);
            setSketchOpen(true);
          }}
          onImportSTL={handleImportSTL}
          onImportSVG={handleImportSVG}
          onOpenGenerator={(k) => {
            setEditingGeneratorMeta(null);
            setGeneratorKind(k);
          }}
        />

        <main className="relative min-w-0 flex-1">
          <Viewport3D />

          {/* Unsaved Draft Auto-Recovery Banner */}
          {recoveryDraft && objects.length === 0 && (
            <div className="absolute inset-x-0 top-16 z-30 flex justify-center px-4">
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/40 bg-slate-900/95 px-4 py-2 text-xs text-slate-200 shadow-2xl backdrop-blur">
                <span>
                  Unsaved draft found: <strong className="text-amber-300">{recoveryDraft.project.name}</strong> (
                  {recoveryDraft.project.objects.length} part
                  {recoveryDraft.project.objects.length === 1 ? '' : 's'})
                </span>
                <button
                  onClick={() => {
                    useStudioStore.getState().loadProject(recoveryDraft.project, null);
                    setRecoveryDraft(null);
                  }}
                  className="rounded-lg bg-amber-400 px-3 py-1 font-semibold text-slate-950 hover:bg-amber-300"
                >
                  Restore Draft
                </button>
                <button
                  onClick={() => {
                    clearAutosaveDraft();
                    setRecoveryDraft(null);
                  }}
                  className="rounded-lg bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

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
                className={`pointer-events-auto flex items-center gap-3 rounded-xl border px-4 py-2 text-xs font-semibold shadow-2xl backdrop-blur ${
                  toast.tone === 'success'
                    ? 'border-emerald-500/50 bg-emerald-950/90 text-emerald-200'
                    : toast.tone === 'warning'
                      ? 'border-amber-500/50 bg-amber-950/90 text-amber-200'
                      : toast.tone === 'error'
                        ? 'border-rose-500/50 bg-rose-950/90 text-rose-200'
                        : 'border-sky-500/40 bg-slate-900/95 text-sky-200'
                }`}
              >
                <span>{toast.text}</span>
                {toast.actionLabel && toast.actionPath && window.electronAPI?.openPath && (
                  <button
                    onClick={() => {
                      const p = toast.actionPath!;
                      void window.electronAPI?.openPath?.(p);
                    }}
                    className="rounded-lg bg-emerald-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-300"
                  >
                    {toast.actionLabel}
                  </button>
                )}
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
          onEditGenerator={(obj) => {
            const meta = obj.params.generatorMeta;
            if (!meta) return;
            setEditingGeneratorMeta(meta);
            setGeneratorKind(meta.kind);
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
          initialMeta={editingGeneratorMeta}
          printerBed={{ x: activePrinter.bedX, y: activePrinter.bedY, z: activePrinter.bedZ }}
          onClose={() => {
            setGeneratorKind(null);
            setEditingGeneratorMeta(null);
          }}
          onGenerate={(objs, msg, replaceGroupId) => {
            if (replaceGroupId) {
              useStudioStore.getState().replaceGeneratorGroup(replaceGroupId, objs, msg);
            } else {
              useStudioStore.getState().addCustomObjects(objs, true, msg);
              useStudioStore.getState().requestCamera('fit');
            }
          }}
        />
      )}

      {splitOpen && selectedObj && (
        <SplitModal
          partName={selectedObj.name}
          partSize={metricsMap[selectedObj.id]?.size}
          onPreviewChange={(axis, offsetMm) =>
            useStudioStore.getState().setSplitPreview({ objectId: selectedObj.id, axis, offsetMm })
          }
          onClose={() => {
            setSplitOpen(false);
            useStudioStore.getState().setSplitPreview(null);
          }}
          onApply={(opts) => {
            useStudioStore.getState().setSplitPreview(null);
            useStudioStore.getState().splitSelected(opts);
          }}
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
