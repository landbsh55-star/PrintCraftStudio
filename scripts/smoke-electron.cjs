const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const outShot = process.env.SMOKE_SCREENSHOT_PATH || path.join(__dirname, '..', 'smoke_preview.png');

ipcMain.handle('read-manifold-wasm', async () => {
  const p = path.join(__dirname, '..', 'node_modules', 'manifold-3d', 'manifold.wasm');
  const buf = fs.readFileSync(p);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
});
ipcMain.handle('get-launch-file', async () => null);

app.whenReady().then(async () => {
  const errors = [];
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: true,
    backgroundColor: '#090d16',
    webPreferences: {
      preload: path.join(__dirname, '..', 'electron', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) {
      errors.push(`[console level ${level}] ${message}`);
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    errors.push(`[renderer gone] ${JSON.stringify(details)}`);
  });
  win.webContents.on('did-fail-load', (_e, code, desc) => {
    errors.push(`[did-fail-load] ${code}: ${desc}`);
  });

  await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  // Wait up to 8s for Manifold WASM to finish loading and welcome banner to appear
  let ready = false;
  for (let i = 0; i < 32; i++) {
    ready = await win.webContents.executeJavaScript(
      `document.body.innerText.includes('Pick a') || document.body.innerText.includes('PrintCraft Studio') && !document.body.innerText.includes('Starting Watertight 3D Engine')`
    );
    if (ready) break;
    await new Promise((r) => setTimeout(r, 250));
  }

  // Click Curved Cradle -> open Cutaway + open Tools dropdown to verify v1.2 UI!
  const uiState = await win.webContents.executeJavaScript(`(async () => {
    const clickByText = (txt) => {
      const btns = Array.from(document.querySelectorAll('button'));
      const found = btns.find(b => b.innerText && b.innerText.trim().includes(txt));
      if (found) { found.click(); return true; }
      return false;
    };
    const c1 = clickByText('Curved');
    await new Promise(r => setTimeout(r, 150));
    const c2 = clickByText('Curved Cradle / C-Clip');
    await new Promise(r => setTimeout(r, 300));
    const c3 = clickByText('Cutaway');
    await new Promise(r => setTimeout(r, 200));
    const c4 = clickByText('Tools');
    await new Promise(r => setTimeout(r, 250));
    return {
      c1, c2, c3, c4,
      canvasCount: document.querySelectorAll('canvas').length,
      readyBadge: document.body.innerText.includes('Ready to Print'),
      hasFlange: document.body.innerText.includes('Add Wall / Desk Flange'),
      hasMeasure: document.body.innerText.includes('Measure & Gap Ruler'),
      hasSlice: document.body.innerText.includes('Slice View:')
    };
  })()`);

  await new Promise((r) => setTimeout(r, 500));
  const img = await win.webContents.capturePage();
  fs.mkdirSync(path.dirname(outShot), { recursive: true });
  fs.writeFileSync(outShot, img.toPNG());

  console.log('SMOKE_READY:', ready);
  console.log('SMOKE_UI:', JSON.stringify(uiState));
  console.log('SMOKE_ERRORS:', JSON.stringify(errors));

  app.quit();
  process.exit(errors.length > 0 || !ready || !uiState.c3 || !uiState.readyBadge ? 1 : 0);
});
