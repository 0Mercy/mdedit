import { contextBridge, ipcRenderer } from 'electron'
import type { MdeditApi, SaveDocumentRequest } from '../shared/types'

const api: MdeditApi = {
  openFileDialog: () => ipcRenderer.invoke('dialog:openFile'),
  openFolderDialog: () => ipcRenderer.invoke('dialog:openFolder'),
  readFile: (filePath: string) => ipcRenderer.invoke('file:read', filePath),
  saveFile: (req: SaveDocumentRequest) => ipcRenderer.invoke('file:save', req),
  readTree: (rootDir: string) => ipcRenderer.invoke('tree:read', rootDir),
  openRelativeLink: (currentFilePath: string, href: string, currentRootDir: string | null) =>
    ipcRenderer.invoke('link:openRelative', currentFilePath, href, currentRootDir),
  openExternalUrl: (url: string) => ipcRenderer.invoke('link:openExternal', url),
  confirmCloseResponse: (allowClose: boolean) => ipcRenderer.send('app:confirm-close', allowClose),
  onCloseRequested: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('app:close-requested', listener)
    return () => ipcRenderer.removeListener('app:close-requested', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
