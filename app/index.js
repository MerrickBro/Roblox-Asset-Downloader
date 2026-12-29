'use strict';

const { app, dialog, BrowserWindow, ipcMain, Menu, safeStorage, screen, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { placement } = require('./window-state');
const { Viewer } = require('./viewer');
const { Library } = require('./library');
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
  const library = new Library(profile, process.env.APPDATA || app.getPath('appData'), app.getPath('downloads'));

  const windowState = placement(profile,screen);
  mainWindow = new BrowserWindow({
    title: displayName,
    icon: fs.existsSync(shellIcon) ? shellIcon : path.join(__dirname, 'asset.ico'),
    ...windowState.options, minWidth: 450, minHeight: 515,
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
  const viewer = new Viewer(mainWindow,profile);
  web.on('did-start-loading',()=>viewer.stop());
  web.on('render-process-gone',()=>viewer.stop());
  mainWindow.on('close',()=>viewer.stop());
  ipcMain.on('viewer', (event,action,request,rect)=>{
    if (!localFrame(event)) return;
    if (action==='stop') viewer.stop();
    if (action==='place') viewer.place(request,rect);
    if (action==='open') viewer.open(request);
  });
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
  ipcMain.handle('library', async (event, action, value) => {
    if (!localFrame(event)) return;
    try {
      if (action==='preview') {
        const {key,request}=value;
        if (!Number.isSafeInteger(request)) return;
        viewer.stop();
        const generation=viewer.generation;
        const result=await library.preview(key);
        if (result.model && generation===viewer.generation) {
          const item=await library.item(key);
          if (!item) return {error:'File moved, removed or changed.'};
          if (generation===viewer.generation) viewer.start(request,item.file,result.model);
        }
        return result;
      }
      if (action==='show') {
        const item=await library.item(value);
        if (!item) return {error:'File moved, removed or changed.'};
        shell.showItemInFolder(item.file);
        return {ok:true};
      }
      if (action==='view') return library.view();
      if (action==='appearance-read') return library.view().appearance;
      if (running) return {error:'Wait for the current download to finish.'};
      if (action==='folder') {
        const picked=await dialog.showOpenDialog(mainWindow,{
          title:'Choose a download folder',defaultPath:library.folder,properties:['openDirectory','createDirectory']
        });
        if (!picked.canceled && picked.filePaths[0]) library.setFolder(picked.filePaths[0]);
      } else if (action==='drop-folder') {
        library.setFolder(value);
      } else library.change(action,value);
      return library.view();
    } catch {return {error:'Could not read the file or save changes. Check folder permissions.'};}
  });
  ipcMain.handle('folder-open', async event => {
    if (!localFrame(event)) return false;
    if (!fs.statSync(library.folder,{throwIfNoEntry:false})?.isDirectory()) return false;
    return (await shell.openPath(library.folder)) === '';
  });
  ipcMain.on('download-stop', event => {
    if (localFrame(event)) running?.abort();
  });
  ipcMain.handle('download-start', async (event, request) => {
    if (!localFrame(event) || running) return { error: 'Another download is in progress.' };
    running = new AbortController();
    try {
      return await runDownload(request, forms, library.folder, running.signal, progress => {
        if (!web.isDestroyed()) web.send('download-progress', progress);
      }, library);
    } catch {
      return { error: 'Could not start the download. Check the entries and try again.' };
    } finally {
      running = null;
    }
  });
  mainWindow.on('close', () => running?.abort());
  windowState.attach(mainWindow);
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
