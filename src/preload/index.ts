import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  ExternalFileChangeEvent,
  ExternalTreeChangeEvent,
  MdeditApi,
  SaveDocumentRequest,
  UiState,
  UpdateStatus,
  ViewMode
} from '../shared/types'

const api: MdeditApi = {
  openFileDialog: () => ipcRenderer.invoke('dialog:openFile'),
  openFileByPath: (filePath: string) => ipcRenderer.invoke('file:openByPath', filePath),
  openFolderDialog: () => ipcRenderer.invoke('dialog:openFolder'),
  openDroppedPath: (targetPath: string) => ipcRenderer.invoke('app:openDroppedPath', targetPath),
  getPathForDroppedFile: (file: File) => webUtils.getPathForFile(file),
  consumePendingOpenFile: () => ipcRenderer.invoke('app:consumePendingOpenFile'),
  onOpenFileFromOs: (callback: (filePath: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, filePath: string) => callback(filePath)
    ipcRenderer.on('app:open-file-from-os', listener)
    return () => ipcRenderer.removeListener('app:open-file-from-os', listener)
  },
  readFile: (filePath: string) => ipcRenderer.invoke('file:read', filePath),
  saveFile: (req: SaveDocumentRequest) => ipcRenderer.invoke('file:save', req),
  createMarkdownFile: (dirPath: string, fileName: string) =>
    ipcRenderer.invoke('file:create', dirPath, fileName),
  createFolder: (dirPath: string, folderName: string) =>
    ipcRenderer.invoke('folder:create', dirPath, folderName),
  renameMarkdownFile: (oldPath: string, newName: string, rootDir: string) =>
    ipcRenderer.invoke('file:rename', oldPath, newName, rootDir),
  deleteMarkdownFile: (filePath: string, rootDir: string) =>
    ipcRenderer.invoke('file:delete', filePath, rootDir),
  saveClipboardImage: (currentFilePath: string, base64Data: string, ext?: string) =>
    ipcRenderer.invoke('file:saveImageAsset', currentFilePath, base64Data, ext),
  exportPdf: (bodyHtml: string, cssText: string, defaultPath?: string) =>
    ipcRenderer.invoke('export:pdf', bodyHtml, cssText, defaultPath),
  readTree: (rootDir: string) => ipcRenderer.invoke('tree:read', rootDir),
  openRelativeLink: (currentFilePath: string, href: string, currentRootDir: string | null) =>
    ipcRenderer.invoke('link:openRelative', currentFilePath, href, currentRootDir),
  openExternalUrl: (url: string) => ipcRenderer.invoke('link:openExternal', url),
  openRecentFolder: (dirPath: string) => ipcRenderer.invoke('recent:openFolder', dirPath),
  rememberRecentFile: (dirPath, filePath) => ipcRenderer.invoke('recent:rememberFile', dirPath, filePath),
  removeRecentFolder: (dirPath: string) => ipcRenderer.invoke('recent:removeFolder', dirPath),
  clearRecentFolders: () => ipcRenderer.invoke('recent:clearFolders'),
  onNavigateBack: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('app:back', listener)
    return () => ipcRenderer.removeListener('app:back', listener)
  },
  confirmCloseResponse: (allowClose: boolean) => ipcRenderer.send('app:confirm-close', allowClose),
  onCloseRequested: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('app:close-requested', listener)
    return () => ipcRenderer.removeListener('app:close-requested', listener)
  },
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setAutoUpdate: (enabled: boolean) => ipcRenderer.invoke('settings:setAutoUpdate', enabled),
  setOutlineDefaultOpen: (enabled: boolean) =>
    ipcRenderer.invoke('settings:setOutlineDefaultOpen', enabled),
  setViewPreferences: (visible: ViewMode[], preferred: ViewMode) =>
    ipcRenderer.invoke('settings:setViewPreferences', visible, preferred),
  saveUiState: (partial: Partial<UiState>) => ipcRenderer.invoke('settings:saveUiState', partial),
  setWatchedTargets: (
    filePath: string | null,
    fileMtimeMs: number | null,
    rootDir: string | null
  ) => ipcRenderer.invoke('watch:setTargets', filePath, fileMtimeMs, rootDir),
  onExternalFileChanged: (callback: (event: ExternalFileChangeEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: ExternalFileChangeEvent) =>
      callback(payload)
    ipcRenderer.on('file:external-changed', listener)
    return () => ipcRenderer.removeListener('file:external-changed', listener)
  },
  onExternalTreeChanged: (callback: (event: ExternalTreeChangeEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: ExternalTreeChangeEvent) =>
      callback(payload)
    ipcRenderer.on('tree:external-changed', listener)
    return () => ipcRenderer.removeListener('tree:external-changed', listener)
  },
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => callback(status)
    ipcRenderer.on('updater:status', listener)
    return () => ipcRenderer.removeListener('updater:status', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
