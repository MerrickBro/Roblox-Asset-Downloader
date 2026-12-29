'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('downloader', {
  library: (action,value) => action==='drop-folder' ? undefined : ipcRenderer.invoke('library',action,value),
  viewer: (action,request,rect) => ipcRenderer.send('viewer',action,request,rect),
  onViewer: fn => ipcRenderer.on('viewer-status',(_event,status)=>fn(status)),
  dropFolder: file => ipcRenderer.invoke('library','drop-folder',webUtils.getPathForFile(file)),
  link: key => ipcRenderer.invoke('about-link', key),
  update: (action, mode) => ipcRenderer.invoke('update-action', action, mode),
  onUpdate: fn => { ipcRenderer.on('update-status', (_event, state) => fn(state)); },
  read: () => ipcRenderer.sendSync('form-read'),
  save: value => ipcRenderer.sendSync('form-save', value),
  clear: () => ipcRenderer.sendSync('form-clear'),
  openFolder: () => ipcRenderer.invoke('folder-open'),
  start: request => ipcRenderer.invoke('download-start', request),
  stop: () => ipcRenderer.send('download-stop'),
  onProgress: report => ipcRenderer.on('download-progress', (_event, value) => report(value))
});
