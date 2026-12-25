const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow = null;
let pendingLaunchFile = null;
let isProjectDirty = false;
let forceQuit = false;

function findPc3dArg(argv) {
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.toLowerCase().endsWith('.pc3d') && fs.existsSync(arg)) {
      return arg;
    }
  }
  return null;
}

pendingLaunchFile = findPc3dArg(process.argv.slice(1));

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const file = findPc3dArg(commandLine.slice(1));
    if (file && mainWindow) {
      try {
        const content = fs.readFileSync(file, 'utf8');
        mainWindow.webContents.send('open-project-file', {
          filePath: file,
          name: path.basename(file),
          content,
        });
      } catch (err) {
        console.error('Failed to open second-instance project:', err);
      }
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  // macOS double-click .pc3d file support
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (!filePath || !filePath.toLowerCase().endsWith('.pc3d')) return;
    if (mainWindow) {
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        mainWindow.webContents.send('open-project-file', {
          filePath,
          name: path.basename(filePath),
          content,
        });
      } catch (err) {
        console.error('Failed to open macOS project file:', err);
      }
    } else {
      pendingLaunchFile = filePath;
    }
  });
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#090d16',
    title: 'PrintCraft Studio',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.platform === 'darwin') {
    const template = [
      {
        label: app.name || 'PrintCraft Studio',
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: 'Window',
        submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else {
    Menu.setApplicationMenu(null);
  }

  mainWindow.on('close', (e) => {
    if (!forceQuit && isProjectDirty) {
      const choice = dialog.showMessageBoxSync(mainWindow, {
        type: 'warning',
        buttons: ['Cancel', 'Close Without Saving'],
        defaultId: 0,
        cancelId: 0,
        title: 'Unsaved Changes',
        message: 'You have unsaved changes in PrintCraft Studio.',
        detail: 'Save your .pc3d project first, or close anyway (an autosave draft will also be offered next time you open the app).',
      });
      if (choice === 0) {
        e.preventDefault();
      }
    }
  });

  const devUrl = process.env.PRINTCRAFT_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  forceQuit = false;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.on('set-dirty', (_event, dirty) => {
  isProjectDirty = Boolean(dirty);
});

ipcMain.handle('open-path', async (_event, filePath) => {
  if (typeof filePath !== 'string' || !fs.existsSync(filePath)) {
    return { ok: false, error: 'File not found' };
  }
  const err = await shell.openPath(filePath);
  return { ok: !err, error: err || undefined };
});

ipcMain.handle('open-external', async (_event, url) => {
  if (
    typeof url !== 'string' ||
    !url.startsWith('https://github.com/landbsh55-star/PrintCraftStudio')
  ) {
    return { ok: false };
  }
  await shell.openExternal(url);
  return { ok: true };
});

// Read manifold.wasm reliably in both packaged (extraResources) and dev modes
ipcMain.handle('read-manifold-wasm', async () => {
  const candidates = [
    path.join(process.resourcesPath || '', 'manifold.wasm'),
    path.join(__dirname, '..', 'public', 'manifold.wasm'),
    path.join(__dirname, '..', 'node_modules', 'manifold-3d', 'manifold.wasm'),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      const buf = fs.readFileSync(candidate);
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
  }
  throw new Error('Could not locate manifold.wasm in resources or node_modules.');
});

ipcMain.handle('get-launch-file', async () => {
  if (!pendingLaunchFile) return null;
  const file = pendingLaunchFile;
  pendingLaunchFile = null;
  try {
    const content = fs.readFileSync(file, 'utf8');
    return { filePath: file, name: path.basename(file), content };
  } catch {
    return null;
  }
});

ipcMain.handle('save-file-dialog', async (_event, options) => {
  const { defaultName, filters, data, isText } = options;
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultName,
    filters,
  });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  if (isText) {
    fs.writeFileSync(result.filePath, data, 'utf8');
  } else {
    const buf = Buffer.from(data);
    fs.writeFileSync(result.filePath, buf);
  }
  return { canceled: false, filePath: result.filePath, name: path.basename(result.filePath) };
});

ipcMain.handle('save-direct', async (_event, { filePath, content }) => {
  fs.writeFileSync(filePath, content, 'utf8');
  return { ok: true, filePath };
});

ipcMain.handle('open-file-dialog', async (_event, options) => {
  const { filters, asText } = options;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters,
  });
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return { canceled: true };
  }
  const filePath = result.filePaths[0];
  const name = path.basename(filePath);
  if (asText) {
    const content = fs.readFileSync(filePath, 'utf8');
    return { canceled: false, filePath, name, content };
  }
  const buf = fs.readFileSync(filePath);
  return {
    canceled: false,
    filePath,
    name,
    data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
  };
});
