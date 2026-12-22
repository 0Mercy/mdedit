import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import {
  createFolder,
  createMarkdownFile,
  isMarkdownFilename,
  readDocument,
  renameMarkdownFile,
  saveDocument,
  saveImageAsset
} from '../services/fileService'
import {
  clearRecentFolders,
  lastFileForFolder,
  loadSettings,
  recordRecentFolder,
  rememberRecentFile,
  removeRecentFolder,
  saveUiStateSetting,
  updateAutoUpdateSetting,
  updateViewPreferences,
  updateOutlineDefaultOpenSetting
} from '../services/settingsService'
import { buildMarkdownTree, findTreeFile, isPathInsideRoot } from '../services/treeService'
import {
  checkForUpdatesManually,
  downloadAvailableUpdate,
  quitAndInstallUpdate
} from '../services/updaterService'
import type { WorkspaceWatcher } from '../services/watchService'
import type {
  CreateFolderResponse,
  DeleteFileResponse,
  ExportPdfResponse,
  FileMutationResponse,
  OpenDroppedResponse,
  OpenFileResponse,
  OpenFolderResponse,
  OpenLinkResponse,
  OpenRecentFolderResponse,
  RenameFileResponse,
  SaveDocumentRequest,
  SaveImageResponse,
  UiState,
  ViewMode
} from '../../shared/types'

export function registerIpcHandlers(
  getMainWindow: () => BrowserWindow | null,
  onBeforeInstall: () => void,
  consumePendingOpenFile: () => string | null,
  workspaceWatcher: WorkspaceWatcher
): void {
  const openFileWithTree = async (filePath: string): Promise<OpenFileResponse> => {
    const rootDir = path.dirname(filePath)
    const [result, tree] = await Promise.all([
      readDocument(filePath),
      buildMarkdownTree(rootDir)
    ])
    await recordRecentFolder(rootDir)
    return { rootDir, tree, result }
  }

  ipcMain.handle('dialog:openFile', async (): Promise<OpenFileResponse | null> => {
    const win = getMainWindow()
    const options: Electron.OpenDialogOptions = {
      title: '打开 Markdown 文件',
      properties: ['openFile'],
      filters: [{ name: 'Markdown 文件', extensions: ['md', 'markdown'] }]
    }
    const { canceled, filePaths } = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)

    if (canceled || filePaths.length === 0) return null
    return openFileWithTree(filePaths[0])
  })

  ipcMain.handle('file:openByPath', async (_event, filePath: string): Promise<OpenFileResponse> => {
    return openFileWithTree(filePath)
  })

  ipcMain.handle('app:consumePendingOpenFile', () => {
    return consumePendingOpenFile()
  })

  ipcMain.handle('dialog:openFolder', async (): Promise<OpenFolderResponse | null> => {
    const win = getMainWindow()
    const options: Electron.OpenDialogOptions = {
      title: '打开文件夹',
      properties: ['openDirectory']
    }
    const { canceled, filePaths } = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)

    if (canceled || filePaths.length === 0) return null

    const rootDir = filePaths[0]
    const tree = await buildMarkdownTree(rootDir)
    await recordRecentFolder(rootDir)
    return { rootDir, tree }
  })

  ipcMain.handle('file:read', async (_event, filePath: string) => {
    return readDocument(filePath)
  })

  ipcMain.handle('file:save', async (_event, req: SaveDocumentRequest) => {
    const res = await saveDocument(req)
    if (res.ok) {
      workspaceWatcher.notifyInternalWrite(req.path, res.mtimeMs)
    }
    return res
  })

  ipcMain.handle('tree:read', async (_event, rootDir: string) => {
    return buildMarkdownTree(rootDir)
  })

  ipcMain.handle(
    'link:openRelative',
    async (
      _event,
      currentFilePath: string,
      href: string,
      currentRootDir: string | null
    ): Promise<OpenLinkResponse> => {
      const [rawPathPart] = href.split('#')
      const [cleanPathPart] = rawPathPart.split('?')
      let decodedPath = cleanPathPart
      try {
        decodedPath = decodeURIComponent(cleanPathPart)
      } catch {
        // Keep raw path if URI decoding fails
      }

      if (!decodedPath) {
        return { ok: false, reason: 'error', message: '无效的文件链接' }
      }

      const targetPath = path.resolve(path.dirname(currentFilePath), decodedPath)
      if (!isMarkdownFilename(targetPath)) {
        return {
          ok: false,
          reason: 'unsupported_file',
          message: `暂不支持在应用内打开该类型文件：${path.basename(targetPath)}`
        }
      }

      const readRes = await readDocument(targetPath)
      if (!readRes.ok) {
        return {
          ok: false,
          reason: readRes.reason,
          message: readRes.message
        }
      }

      const insideCurrentRoot =
        currentRootDir !== null && isPathInsideRoot(targetPath, currentRootDir)

      if (insideCurrentRoot) {
        return {
          ok: true,
          kind: 'markdown',
          document: readRes.document
        }
      }

      const nextRootDir = path.dirname(targetPath)
      const nextTree = await buildMarkdownTree(nextRootDir)
      await recordRecentFolder(nextRootDir)
      return {
        ok: true,
        kind: 'markdown',
        document: readRes.document,
        rootDir: nextRootDir,
        tree: nextTree
      }
    }
  )

  ipcMain.handle('link:openExternal', async (_event, url: string) => {
    try {
      const parsed = new URL(url)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
        await shell.openExternal(url)
      }
    } catch {
      // Ignore malformed URLs
    }
  })

  ipcMain.handle('settings:get', async () => {
    return loadSettings()
  })

  ipcMain.handle('settings:setAutoUpdate', async (_event, enabled: boolean) => {
    return updateAutoUpdateSetting(enabled)
  })

  ipcMain.handle('updater:check', async () => {
    await checkForUpdatesManually()
  })

  ipcMain.handle('updater:download', async () => {
    await downloadAvailableUpdate()
  })

  ipcMain.handle('updater:install', () => {
    onBeforeInstall()
    quitAndInstallUpdate()
  })

  ipcMain.handle('recent:rememberFile', async (_event, dir: string, file: string) => {
    if (isMarkdownFilename(file) && isPathInsideRoot(file, dir)) await rememberRecentFile(dir, file)
  })

  ipcMain.handle(
    'recent:openFolder',
    async (_event, dirPath: string): Promise<OpenRecentFolderResponse> => {
      try {
        const stat = await fs.stat(dirPath)
        if (!stat.isDirectory()) {
          const recentFolders = await removeRecentFolder(dirPath)
          return { ok: false, message: '该路径不是有效目录，已从历史中移除', recentFolders }
        }
        const tree = await buildMarkdownTree(dirPath)
        const recentFolders = await recordRecentFolder(dirPath)
        const last = await lastFileForFolder(dirPath)
        const file = last && findTreeFile(tree, last)
        const result = file ? await readDocument(file) : undefined
        return {
          ok: true, rootDir: dirPath, tree, recentFolders,
          document: result?.ok ? result.document : undefined
        }
      } catch {
        const recentFolders = await removeRecentFolder(dirPath)
        return { ok: false, message: '目录不存在或无法访问，已从历史中移除', recentFolders }
      }
    }
  )

  ipcMain.handle('recent:removeFolder', async (_event, dirPath: string) => {
    return removeRecentFolder(dirPath)
  })

  ipcMain.handle('recent:clearFolders', async () => {
    return clearRecentFolders()
  })

  ipcMain.handle(
    'file:create',
    async (_event, dirPath: string, fileName: string): Promise<FileMutationResponse> => {
      const created = await createMarkdownFile(dirPath, fileName)
      if (!created.ok) {
        return { ok: false, message: created.message }
      }
      const tree = await buildMarkdownTree(dirPath)
      return { ok: true, document: created.document, tree }
    }
  )

  ipcMain.handle(
    'file:rename',
    async (_event, oldPath: string, newName: string, rootDir: string): Promise<RenameFileResponse> => {
      const renamed = await renameMarkdownFile(oldPath, newName)
      if (!renamed.ok) {
        return { ok: false, message: renamed.message }
      }
      const tree = await buildMarkdownTree(rootDir)
      return {
        ok: true,
        oldPath,
        newPath: renamed.newPath,
        newName: renamed.newName,
        tree
      }
    }
  )

  ipcMain.handle(
    'file:delete',
    async (_event, filePath: string, rootDir: string): Promise<DeleteFileResponse> => {
      try {
        await shell.trashItem(filePath)
        const tree = await buildMarkdownTree(rootDir)
        return { ok: true, deletedPath: filePath, tree }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        return { ok: false, message: `删除文件失败：${msg}` }
      }
    }
  )

  ipcMain.handle(
    'app:openDroppedPath',
    async (_event, targetPath: string): Promise<OpenDroppedResponse> => {
      try {
        const stat = await fs.stat(targetPath)
        if (stat.isDirectory()) {
          const tree = await buildMarkdownTree(targetPath)
          const recentFolders = await recordRecentFolder(targetPath)
          return { ok: true, kind: 'folder', rootDir: targetPath, tree, recentFolders }
        }
        if (stat.isFile()) {
          if (!isMarkdownFilename(targetPath)) {
            return { ok: false, message: '仅支持拖放打开 .md / .markdown 文件或文件夹' }
          }
          const rootDir = path.dirname(targetPath)
          const [result, tree, recentFolders] = await Promise.all([
            readDocument(targetPath),
            buildMarkdownTree(rootDir),
            recordRecentFolder(rootDir)
          ])
          return { ok: true, kind: 'file', rootDir, tree, result, recentFolders }
        }
        return { ok: false, message: '不支持的拖放目标' }
      } catch {
        return { ok: false, message: '无法读取拖放的文件或目录' }
      }
    }
  )

  ipcMain.handle('settings:setOutlineDefaultOpen', async (_event, enabled: boolean) => {
    return updateOutlineDefaultOpenSetting(enabled)
  })

  ipcMain.handle('settings:setViewPreferences', async (_event, visible: ViewMode[], preferred: ViewMode) => {
    return updateViewPreferences(visible, preferred)
  })

  ipcMain.handle('settings:saveUiState', async (_event, partial: Partial<UiState>) => {
    await saveUiStateSetting(partial)
  })

  ipcMain.handle(
    'watch:setTargets',
    (
      _event,
      filePath: string | null,
      fileMtimeMs: number | null,
      rootDir: string | null
    ) => {
      workspaceWatcher.setTargets(filePath, fileMtimeMs, rootDir)
    }
  )

  ipcMain.handle(
    'folder:create',
    async (_event, dirPath: string, folderName: string): Promise<CreateFolderResponse> => {
      const res = await createFolder(dirPath, folderName)
      if (!res.ok) {
        return { ok: false, message: res.message }
      }
      const tree = await buildMarkdownTree(dirPath)
      return { ok: true, folderPath: res.folderPath, tree }
    }
  )

  ipcMain.handle(
    'file:saveImageAsset',
    async (
      _event,
      currentFilePath: string,
      base64Data: string,
      ext?: string
    ): Promise<SaveImageResponse> => {
      return saveImageAsset(currentFilePath, base64Data, ext)
    }
  )

  ipcMain.handle(
    'export:pdf',
    async (
      _event,
      bodyHtml: string,
      cssText: string,
      defaultPath?: string
    ): Promise<ExportPdfResponse> => {
      const win = getMainWindow()
      const options: Electron.SaveDialogOptions = {
        title: '导出为 PDF',
        defaultPath: defaultPath || 'document.pdf',
        filters: [{ name: 'PDF 文档', extensions: ['pdf'] }]
      }
      const { canceled, filePath } = win
        ? await dialog.showSaveDialog(win, options)
        : await dialog.showSaveDialog(options)

      if (canceled || !filePath) {
        return { ok: false, canceled: true }
      }

      const printHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <style>
    ${cssText}
    html, body { background: #ffffff !important; height: auto !important; overflow: visible !important; }
    .markdown-body { max-width: 100% !important; padding: 0 !important; }
    .md-block-editable:hover { background: transparent !important; }
    pre, blockquote, table, img, .mermaid-block { break-inside: avoid; }
  </style>
</head>
<body>
  <article class="markdown-body">${bodyHtml}</article>
</body>
</html>`

      let printWin: BrowserWindow | null = null
      try {
        printWin = new BrowserWindow({
          show: false,
          width: 900,
          height: 1200,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false
          }
        })
        await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(printHtml)}`)
        const pdfBuffer = await printWin.webContents.printToPDF({
          printBackground: true,
          pageSize: 'A4',
          margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 }
        })
        await fs.writeFile(filePath, pdfBuffer)
        return { ok: true, outputPath: filePath }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        return { ok: false, message: `导出 PDF 失败：${msg}` }
      } finally {
        if (printWin && !printWin.isDestroyed()) {
          printWin.close()
        }
      }
    }
  )
}
