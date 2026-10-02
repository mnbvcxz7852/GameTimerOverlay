const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { uIOhook } = require('uiohook-napi');
const path = require('path');
const os = require('os');
const fs = require('fs');

let win;
let currentMode = 'main';
let lastFloatingPos = [50, 50];
let lastFloatingSize = [320, 110];
let savedFloatingOpacity = 1.0;

let currentOS = (process.platform === 'darwin') ? 'macos' : 'windows';

const WIN_ROOT_DIR = app.isPackaged ? path.dirname(process.execPath) : __dirname;
const MAC_ROOT_DIR = path.join(os.homedir(), 'Documents', 'CountdownTimer_Assets');

function getActiveRootDir() {
  return (currentOS === 'macos') ? MAC_ROOT_DIR : WIN_ROOT_DIR;
}

function ensureAssetDirs() {
  const rootDir = getActiveRootDir();
  const pngDir = path.join(rootDir, 'png_type');
  const soundDir = path.join(rootDir, 'sound_type');
  const internalAppPath = app.getAppPath();

  [
    { target: pngDir, source: path.join(internalAppPath, 'png_type') },
    { target: soundDir, source: path.join(internalAppPath, 'sound_type') }
  ].forEach(({ target, source }) => {
    const isTargetEmpty = !fs.existsSync(target) || fs.readdirSync(target).length === 0;
    
    if (isTargetEmpty) {
      try { 
        if (!fs.existsSync(target)) {
          fs.mkdirSync(target, { recursive: true });
        }
        if (fs.existsSync(source)) {
          fs.cpSync(source, target, { recursive: true, force: true });
        }
      } catch (e) {
        console.error("複製預設資源失敗:", e);
      }
    }
  });
}

function getFilesInDir(dir, validExts) {
  let results = [];
  if (!fs.existsSync(dir)) return results;

  const list = fs.readdirSync(dir, { withFileTypes: true });
  for (const dirent of list) {
    if (dirent.isFile() && !dirent.name.startsWith('.')) {
      const ext = path.extname(dirent.name).toLowerCase();
      if (validExts.includes(ext)) {
        results.push(dirent.name);
      }
    }
  }
  return results;
}

function createWindow() {
  win = new BrowserWindow({
    width: 960,
    height: 560,
    minWidth: 850,
    minHeight: 250,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    hasShadow: false,
    resizable: true,
    titleBarStyle: (currentOS === 'macos') ? 'hidden' : 'default',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  win.loadFile('index.html');
}

app.whenReady().then(() => {
  ensureAssetDirs();
  createWindow();

  // 讓懸浮窗完美貼合內容大小，並設定僅限有實體內容的區域可點擊（其餘空白處自動穿透點到背後）
  ipcMain.on('adjust-hud-size', (event, width, height, rects) => {
    if (win && currentMode === 'floating') {
      const targetW = Math.max(90, width + 16);
      const targetH = Math.max(50, height + 16);
      win.setSize(targetW, targetH);

      // 如果作業系統支援 setShape，則套用精準的點擊範圍（僅圖示與按鈕可點，其餘透明處穿透）
      if (rects && Array.isArray(rects) && typeof win.setShape === 'function') {
        win.setShape(rects);
      }
    }
  });

  ipcMain.on('switch-os', (event, selectedOS) => {
    currentOS = selectedOS;
    ensureAssetDirs();
    win.webContents.send('os-changed', currentOS);
  });

  ipcMain.handle('get-current-os', () => currentOS);
  ipcMain.handle('get-root-dir', () => getActiveRootDir());

  ipcMain.on('toggle-always-on-top', (event, flag) => {
    if (win) {
      win.setAlwaysOnTop(flag, 'screen-saver');
      event.reply('always-on-top-status', win.isAlwaysOnTop());
    }
  });

  ipcMain.handle('open-asset-folder', async (event, subDir) => {
    const targetPath = path.join(getActiveRootDir(), subDir);
    if (!fs.existsSync(targetPath)) {
      fs.mkdirSync(targetPath, { recursive: true });
    }
    shell.openPath(targetPath);
  });

  ipcMain.handle('scan-assets', async (event, folderType) => {
    const targetDir = path.join(getActiveRootDir(), folderType);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
      return [];
    }
    const validExts = (folderType === 'png_type')
      ? ['.png', '.jpg', '.jpeg', '.gif']
      : ['.mp3', '.wav'];
    
    return getFilesInDir(targetDir, validExts);
  });

  ipcMain.on('switch-view', (event, targetView) => {
    if (targetView === 'main' || targetView === 'profiles' || targetView === 'hud-config') {
      if (currentMode === 'floating') {
        lastFloatingPos = win.getPosition();
        lastFloatingSize = win.getSize();
      }
      currentMode = targetView;
      if (typeof win.setShape === 'function') win.setShape([]); // 清除形狀限制
      win.setResizable(true);
      win.setOpacity(1.0);
      win.setMinimumSize(420, 480);
      win.setSize(targetView === 'hud-config' ? 440 : 960, targetView === 'hud-config' ? 760 : 560);
      win.center();
    } else if (targetView === 'edit') {
      if (currentMode === 'floating') {
        lastFloatingPos = win.getPosition();
        lastFloatingSize = win.getSize();
      }
      currentMode = 'edit';
      if (typeof win.setShape === 'function') win.setShape([]);
      win.setResizable(true);
      win.setOpacity(1.0);
      win.setMinimumSize(680, 520);
      win.setSize(850, 740);
      win.center();
    } else if (targetView === 'floating') {
      currentMode = 'floating';
      win.setResizable(false);
      win.setOpacity(savedFloatingOpacity);
      win.setSize(lastFloatingSize[0], lastFloatingSize[1]);
      win.setPosition(lastFloatingPos[0], lastFloatingPos[1]);
    }
    win.webContents.send('mode-changed', currentMode);
  });

  ipcMain.on('set-hud-bounds', (event, bounds) => {
    if (bounds.opacity !== undefined) {
      savedFloatingOpacity = parseFloat(bounds.opacity);
      if (currentMode === 'floating') win.setOpacity(savedFloatingOpacity);
    }
    if (bounds.x !== undefined && bounds.y !== undefined) {
      lastFloatingPos = [parseInt(bounds.x), parseInt(bounds.y)];
      if (currentMode === 'floating') win.setPosition(lastFloatingPos[0], lastFloatingPos[1]);
    }
  });

  ipcMain.handle('get-hud-pos', () => {
    if (currentMode === 'floating') return win.getPosition();
    return lastFloatingPos;
  });

  ipcMain.handle('export-profile-file', async (event, dataStr, defaultName) => {
    const res = await dialog.showSaveDialog(win, {
      title: '匯出設定檔',
      defaultPath: `${defaultName}.json`,
      filters: [{ name: 'JSON Files', extensions: ['json'] }]
    });
    if (!res.canceled && res.filePath) {
      fs.writeFileSync(res.filePath, dataStr, 'utf-8');
      return true;
    }
    return false;
  });

  ipcMain.handle('import-profile-file', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: '匯入設定檔',
      properties: ['openFile'],
      filters: [{ name: 'JSON Files', extensions: ['json'] }]
    });
    if (!res.canceled && res.filePaths.length > 0) {
      const content = fs.readFileSync(res.filePaths[0], 'utf-8');
      return JSON.parse(content);
    }
    return null;
  });

  try {
    uIOhook.on('keydown', (e) => {
      win.webContents.send('global-keydown', {
        keycode: e.keycode,
        rawcode: e.rawcode,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        shiftKey: e.shiftKey
      });
    });
    uIOhook.start();
  } catch (err) {
    console.warn("全域鍵盤監聽初始化失敗:", err);
  }
});

app.on('window-all-closed', () => {
  try { uIOhook.stop(); } catch(e) {}
  if (process.platform !== 'darwin') app.quit();
});