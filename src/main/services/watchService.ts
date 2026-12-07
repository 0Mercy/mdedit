import type { BrowserWindow } from 'electron'
import { type FSWatcher, promises as fs, watch } from 'fs'
import path from 'path'
import { readDocument } from './fileService'
import { buildMarkdownTree } from './treeService'

const IGNORED_SEGMENTS = new Set(['.git', 'node_modules'])

function shouldIgnoreChange(filename: string | null): boolean {
  if (!filename) return false
  if (filename.includes('.mdedit-tmp-')) return true
  const parts = filename.split(/[/\\]/)
  return parts.some((p) => IGNORED_SEGMENTS.has(p))
}

export class WorkspaceWatcher {
  private getWindow: () => BrowserWindow | null
  private watchedFilePath: string | null = null
  private lastKnownMtimeMs: number | null = null
  private suppressFileUntil = 0

  private watchedRootDir: string | null = null
  private fileDirWatcher: FSWatcher | null = null
  private rootDirWatcher: FSWatcher | null = null

  private fileCheckTimer: ReturnType<typeof setTimeout> | null = null
  private treeCheckTimer: ReturnType<typeof setTimeout> | null = null

  constructor(getWindow: () => BrowserWindow | null) {
    this.getWindow = getWindow
  }

  setTargets(
    filePath: string | null,
    fileMtimeMs: number | null,
    rootDir: string | null
  ): void {
    const fileChanged = filePath !== this.watchedFilePath
    const rootChanged = rootDir !== this.watchedRootDir

    this.watchedFilePath = filePath
    this.lastKnownMtimeMs = fileMtimeMs
    this.watchedRootDir = rootDir

    if (fileChanged) {
      this.restartFileWatcher()
    }
    if (rootChanged) {
      this.restartRootWatcher()
    }
  }

  notifyInternalWrite(filePath: string, newMtimeMs?: number): void {
    if (
      this.watchedFilePath &&
      path.resolve(filePath) === path.resolve(this.watchedFilePath)
    ) {
      this.suppressFileUntil = Date.now() + 800
      if (typeof newMtimeMs === 'number') {
        this.lastKnownMtimeMs = newMtimeMs
      }
    }
  }

  suppressRootBriefly(): void {
    // Allow internal file/folder CRUD to update tree directly without extra flicker
  }

  checkNow(): void {
    void this.checkFileChange()
    void this.checkTreeChange()
  }

  dispose(): void {
    if (this.fileCheckTimer) clearTimeout(this.fileCheckTimer)
    if (this.treeCheckTimer) clearTimeout(this.treeCheckTimer)
    this.fileDirWatcher?.close()
    this.rootDirWatcher?.close()
    this.fileDirWatcher = null
    this.rootDirWatcher = null
  }

  private restartFileWatcher(): void {
    if (this.fileCheckTimer) clearTimeout(this.fileCheckTimer)
    this.fileDirWatcher?.close()
    this.fileDirWatcher = null

    if (!this.watchedFilePath) return
    const targetDir = path.dirname(this.watchedFilePath)
    const targetName = path.basename(this.watchedFilePath)

    try {
      this.fileDirWatcher = watch(targetDir, (_eventType, filename) => {
        if (filename && filename !== targetName) return
        if (Date.now() < this.suppressFileUntil) return
        this.scheduleFileCheck()
      })
      this.fileDirWatcher.on('error', () => {
        // Ignore transient watcher errors
      })
    } catch {
      // Fallback to focus checks if fs.watch is unavailable
    }
  }

  private restartRootWatcher(): void {
    if (this.treeCheckTimer) clearTimeout(this.treeCheckTimer)
    this.rootDirWatcher?.close()
    this.rootDirWatcher = null

    if (!this.watchedRootDir) return
    try {
      this.rootDirWatcher = watch(
        this.watchedRootDir,
        { recursive: true },
        (_eventType, filename) => {
          if (shouldIgnoreChange(filename)) return
          this.scheduleTreeCheck()
        }
      )
      this.rootDirWatcher.on('error', () => {
        // Ignore transient watcher errors
      })
    } catch {
      // Fallback if recursive watch is unsupported
    }
  }

  private scheduleFileCheck(): void {
    if (this.fileCheckTimer) clearTimeout(this.fileCheckTimer)
    this.fileCheckTimer = setTimeout(() => {
      void this.checkFileChange()
    }, 200)
  }

  private scheduleTreeCheck(): void {
    if (this.treeCheckTimer) clearTimeout(this.treeCheckTimer)
    this.treeCheckTimer = setTimeout(() => {
      void this.checkTreeChange()
    }, 350)
  }

  private async checkFileChange(): Promise<void> {
    const filePath = this.watchedFilePath
    if (!filePath || Date.now() < this.suppressFileUntil) return

    try {
      const stat = await fs.stat(filePath)
      if (!stat.isFile()) return
      if (
        this.lastKnownMtimeMs !== null &&
        Math.abs(stat.mtimeMs - this.lastKnownMtimeMs) <= 1
      ) {
        return
      }

      const res = await readDocument(filePath)
      if (!res.ok) return

      // Ensure target hasn't changed while reading
      if (this.watchedFilePath !== filePath) return
      this.lastKnownMtimeMs = res.document.mtimeMs

      const win = this.getWindow()
      if (win && !win.isDestroyed()) {
        win.webContents.send('file:external-changed', {
          kind: 'modified',
          path: filePath,
          document: res.document
        })
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT' && this.watchedFilePath === filePath) {
        this.lastKnownMtimeMs = null
        const win = this.getWindow()
        if (win && !win.isDestroyed()) {
          win.webContents.send('file:external-changed', {
            kind: 'deleted',
            path: filePath
          })
        }
      }
    }
  }

  private async checkTreeChange(): Promise<void> {
    const rootDir = this.watchedRootDir
    if (!rootDir) return

    const tree = await buildMarkdownTree(rootDir)
    if (this.watchedRootDir !== rootDir) return

    const win = this.getWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('tree:external-changed', { rootDir, tree })
    }
  }
}
