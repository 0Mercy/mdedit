import { app, type BrowserWindow } from 'electron'
import pkg from 'electron-updater'
import type { UpdateStatus } from '../../shared/types'
import { loadSettings } from './settingsService'

const { autoUpdater } = pkg

let initialized = false
let getWindowRef: (() => BrowserWindow | null) | null = null

function sendStatus(status: UpdateStatus): void {
  const win = getWindowRef?.()
  if (win && !win.isDestroyed()) {
    win.webContents.send('updater:status', status)
  }
}

export function initUpdater(getMainWindow: () => BrowserWindow | null): void {
  getWindowRef = getMainWindow
  if (initialized) return
  initialized = true

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => {
    sendStatus({ state: 'checking', message: '正在检查更新…' })
  })

  autoUpdater.on('update-available', (info) => {
    sendStatus({
      state: 'available',
      version: info.version,
      message: `发现新版本 v${info.version}，正在下载…`
    })
  })

  autoUpdater.on('update-not-available', (info) => {
    sendStatus({
      state: 'not-available',
      version: info.version,
      message: '当前已是最新版本'
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    sendStatus({
      state: 'downloading',
      progress: Math.round(progress.percent),
      message: `正在下载更新：${Math.round(progress.percent)}%`
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    sendStatus({
      state: 'downloaded',
      version: info.version,
      message: `新版本 v${info.version} 已下载完成`
    })
  })

  autoUpdater.on('error', (err) => {
    sendStatus({
      state: 'error',
      message: `检查更新失败：${err?.message || '网络异常'}`
    })
  })
}

export async function checkForUpdatesOnStartup(): Promise<void> {
  if (!app.isPackaged) return
  const settings = await loadSettings()
  if (!settings.autoUpdateEnabled) return
  try {
    await autoUpdater.checkForUpdates()
  } catch {
    // Startup check errors are already emitted via 'error' event
  }
}

export async function checkForUpdatesManually(): Promise<void> {
  if (!app.isPackaged) {
    sendStatus({
      state: 'not-available',
      version: app.getVersion(),
      message: '开发模式下跳过联网检查（打包后可用）'
    })
    return
  }
  try {
    await autoUpdater.checkForUpdates()
  } catch {
    // Handled by autoUpdater 'error' listener
  }
}

export function quitAndInstallUpdate(): void {
  if (!app.isPackaged) return
  autoUpdater.quitAndInstall()
}
