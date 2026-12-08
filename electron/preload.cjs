const { contextBridge, ipcRenderer } = require('electron');

function listen(channel, cb) {
  const h = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
}

contextBridge.exposeInMainWorld('music', {
  load: () => ipcRenderer.invoke('data:load'),
  addFolder: () => ipcRenderer.invoke('library:addFolder'),
  removeFolder: (folder) => ipcRenderer.invoke('library:removeFolder', folder),
  rescan: () => ipcRenderer.invoke('library:rescan'),
  setDuration: (id, duration) => ipcRenderer.invoke('library:setDuration', id, duration),
  savePlaylists: (list) => ipcRenderer.invoke('playlists:save', list),
  saveState: (state) => ipcRenderer.invoke('state:save', state),
  pickFolder: (title) => ipcRenderer.invoke('dialog:pickFolder', title),
  defaultMusicFolder: () => ipcRenderer.invoke('app:defaultMusicFolder'),
  download: (job) => ipcRenderer.invoke('download:start', job),
  listPlaylist: (url) => ipcRenderer.invoke('playlist:list', url),
  pickBackground: () => ipcRenderer.invoke('bg:pick'),
  listBackgrounds: () => ipcRenderer.invoke('bg:list'),
  setTitleBar: (color, symbolColor) => ipcRenderer.invoke('app:titleBar', color, symbolColor),
  lyrics: (id, opts) => ipcRenderer.invoke('lyrics:get', id, opts),
  lyricsOffline: () => ipcRenderer.invoke('lyrics:offline'),
  lyricsSaveAll: () => ipcRenderer.invoke('lyrics:saveAll'),
  historyLoad: (year) => ipcRenderer.invoke('history:load', year),
  notify: (title, body) => ipcRenderer.invoke('app:notify', title, body),
  historySave: (year, text) => ipcRenderer.invoke('history:save', year, text),
  deleteTracks: (ids) => ipcRenderer.invoke('library:deleteTracks', ids),
  setCover: (ids) => ipcRenderer.invoke('track:setCover', ids),
  resetCover: (ids) => ipcRenderer.invoke('track:resetCover', ids),
  deepSyncGet: (id) => ipcRenderer.invoke('deepsync:get', id),
  deepSyncRun: (id, pcm, language) => ipcRenderer.invoke('deepsync:run', id, pcm, language),
  deepSyncCancel: (id) => ipcRenderer.invoke('deepsync:cancel', id),
  deepSyncClear: (id) => ipcRenderer.invoke('deepsync:clear', id),
  onDeepSync: (cb) => listen('deepsync:progress', cb),
  showInFolder: (id) => ipcRenderer.invoke('shell:showInFolder', id),
  appVersion: () => ipcRenderer.invoke('app:version'),
  installUpdate: (o) => ipcRenderer.invoke('update:install', o),
  onUpdateProgress: (cb) => listen('update:progress', cb),
  uninstall: () => ipcRenderer.invoke('app:uninstall'),
  onLibrary: (cb) => listen('library:changed', cb),
  onScan: (cb) => listen('scan:progress', cb),
  onDownload: (cb) => listen('download:progress', cb),
});
