'use strict';

const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('downloader', {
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
