import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import { isMarkdownFilename, readDocument, saveDocument } from '../services/fileService'
import {
  clearRecentFolders,
  loadSettings,
  recordRecentFolder,
  removeRecentFolder,
  updateAutoUpdateSetting
} from '../services/settingsService'
import { buildMarkdownTree, isPathInsideRoot } from '../services/treeService'
import { checkForUpdatesManually, quitAndInstallUpdate } from '../services/updaterService'
import type {
  OpenFileResponse,
  OpenFolderResponse,
  OpenLinkResponse,
  OpenRecentFolderResponse,
  SaveDocumentRequest
} from '../../shared/types'

export function registerIpcHandlers(
  getMainWindow: () => BrowserWindow | null,
  onBeforeInstall: () => void,
  consumePendingOpenFile: () => string | null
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
    return saveDocument(req)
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

  ipcMain.handle('updater:install', () => {
    onBeforeInstall()
    quitAndInstallUpdate()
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
        return { ok: true, rootDir: dirPath, tree, recentFolders }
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
}
