export interface ElectronAPI {
  isElectron: boolean;
  readManifoldWasm: () => Promise<Uint8Array>;
  getLaunchFile: () => Promise<{ filePath: string; name: string; content: string } | null>;
  saveFileDialog: (options: {
    defaultName: string;
    filters: { name: string; extensions: string[] }[];
    data: string | Uint8Array;
    isText: boolean;
  }) => Promise<{ canceled: boolean; filePath?: string; name?: string }>;
  saveDirect: (options: { filePath: string; content: string }) => Promise<{ ok: boolean; filePath: string }>;
  openFileDialog: (options: {
    filters: { name: string; extensions: string[] }[];
    asText: boolean;
  }) => Promise<{
    canceled: boolean;
    filePath?: string;
    name?: string;
    content?: string;
    data?: Uint8Array;
  }>;
  openPath?: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  openExternal?: (url: string) => Promise<{ ok: boolean }>;
  setDirty?: (dirty: boolean) => void;
  onOpenProjectFile: (
    callback: (payload: { filePath: string; name: string; content: string }) => void
  ) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
