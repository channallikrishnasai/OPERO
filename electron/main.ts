import { app, BrowserWindow } from 'electron';
import path from 'path';
import { registerToolsIpc } from './ipc/tools';

const DEV_URL = process.env.ELECTRON_DEV_URL || 'http://localhost:3000';
const VERIFY_IPC = process.env.ELECTRON_VERIFY_IPC === '1';
const isDev = process.env.NODE_ENV !== 'production';

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  const url = VERIFY_IPC
    ? `file://${path.join(__dirname, 'verify-ipc.html')}`
    : DEV_URL;
  console.log(`[OPERO] Creating BrowserWindow... isDev=${isDev} url=${url}`);

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'OPERO',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  mainWindow.loadURL(url);

  mainWindow.webContents.on('did-finish-load', () => {
    console.log('[OPERO] Page loaded successfully');
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    console.error(`[OPERO] Page failed to load: ${errorCode} ${errorDescription}`);
  });

  mainWindow.once('ready-to-show', () => {
    console.log('[OPERO] Window ready to show');
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  console.log('[OPERO] App ready');
  registerToolsIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  console.log('[OPERO] All windows closed');
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  console.log('[OPERO] App quitting');
});
