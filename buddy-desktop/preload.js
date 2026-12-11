const { contextBridge, ipcRenderer } = require('electron');

// 只暴露必要的白名单接口，渲染进程拿不到 Node / 文件 / 凭证
contextBridge.exposeInMainWorld('buddyApi', {
  getData: () => ipcRenderer.invoke('get-data'),
  saveData: (data) => ipcRenderer.invoke('save-data', data),
  getClientPath: () => ipcRenderer.invoke('get-client-path'),
  setClientPath: (p) => ipcRenderer.invoke('set-client-path', p),
  launchAccount: (id, name) => ipcRenderer.invoke('launch-account', id, name),
  getBinding: (id) => ipcRenderer.invoke('get-binding', id),
});
