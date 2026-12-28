'use strict';

const { app, BrowserWindow, ipcMain, Menu, safeStorage, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { Forms } = require('./forms');
const { runDownload } = require('./downloads');
const { Updates } = require('./updates');

const links = new Map([
  ['website', 'https://merrickbro.org/'],
  ['repo', 'https://github.com/MerrickBro/Roblox-Asset-Downloader'],
  ['kofi', 'https://ko-fi.com/merrickbro'],
  ['coffee', 'https://buymeacoffee.com/merrickbro'],
  ['group', 'https://www.roblox.com/communities/16951135/M-A-B']
]);

// Keep the original profile and shortcut identity across display name changes.
const profile = app.getPath('userData');
const session = app.getPath('sessionData');
const displayName = "Merrick's Asset Downloader";
const shellIcon = path.join(process.resourcesPath, 'MerrickAssetDownloader.ico');
app.setName(displayName);
app.setPath('userData', profile);
app.setPath('sessionData', session);
app.setAppUserModelId('privateAssetDownloader');

let mainWindow;
let running;
const page = path.join(__dirname, 'src', 'index.html');

function localFrame(event) {
  return mainWindow && !mainWindow.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame &&
    event.senderFrame.url === pathToFileURL(page).href;
}

function start() {
  Menu.setApplicationMenu(null);
  const forms = new Forms(path.join(app.getPath('userData'), 'forms-v1.bin'), safeStorage);
  const folder = app.getPath('downloads');

  mainWindow = new BrowserWindow({
    title: displayName,
    icon: fs.existsSync(shellIcon) ? shellIcon : path.join(__dirname, 'asset.ico'),
    width: 660, height: 600, minWidth: 450, minHeight: 515, useContentSize: true,
    show: false,
    backgroundColor: '#000000',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#17191a', symbolColor: '#b0e0ff', height: 34 },
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
      spellcheck: false, preload: path.join(__dirname, 'src', 'preload.js')
    }
  });
  const web = mainWindow.webContents;
  const updates = new Updates(profile, state => {
    if (!web.isDestroyed()) web.send('update-status', state);
  });
  ipcMain.handle('about-link', async (event, key) => {
    if (!localFrame(event)) return;
    const url = key === 'notes' ? updates.notesUrl() : links.get(key);
    if (url) await shell.openExternal(url);
  });
  ipcMain.handle('update-action', async (event, action, mode) => {
    if (!localFrame(event)) return;
    if (action === 'mode') updates.setMode(mode);
    if (action === 'check') await updates.check();
    if (action === 'fetch') await updates.check(true);
    if (action === 'install' && !running && await updates.download(true)) {
      if (!running && updates.install(true)) app.quit();
    }
    return updates.view();
  });
  app.once('will-quit', () => updates.install(false));
  if (app.isPackaged) updates.start();
  web.setWindowOpenHandler(() => ({ action: 'deny' }));
  web.on('will-navigate', event => event.preventDefault());
  web.on('will-attach-webview', event => event.preventDefault());
  web.session.setPermissionRequestHandler((_requester, _permission, respond) => respond(false));

  // Small, local form writes complete before a window close can discard the last edit.
  for (const [channel, handler] of Object.entries({
    'form-read': () => forms.view(),
    'form-save': data => forms.save(data),
    'form-clear': () => forms.clear()
  })) {
    ipcMain.on(channel, (event, data) => {
      event.returnValue = localFrame(event) ? handler(data) : null;
    });
  }
  ipcMain.handle('folder-open', async event => {
    if (!localFrame(event)) return false;
    return (await shell.openPath(folder)) === '';
  });
  ipcMain.on('download-stop', event => {
    if (localFrame(event)) running?.abort();
  });
  ipcMain.handle('download-start', async (event, request) => {
    if (!localFrame(event) || running) return { error: 'Another download is in progress.' };
    running = new AbortController();
    try {
      return await runDownload(request, forms, folder, running.signal, progress => {
        if (!web.isDestroyed()) web.send('download-progress', progress);
      });
    } catch {
      return { error: 'Could not start the download. Check the entries and try again.' };
    } finally {
      running = null;
    }
  });
  mainWindow.on('close', () => running?.abort());
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadFile(page);
}

app.on('window-all-closed', () => app.quit());
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.whenReady().then(start);
}
