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

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => {
    sendStatus({ state: 'checking', message: '正在检查更新…' })
  })

  autoUpdater.on('update-available', (info) => {
    sendStatus({
      state: 'available',
      version: info.version,
      message: `发现新版本 v${info.version}，请确认是否下载`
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
    const raw = err?.message || '网络异常'
    let friendly = `检查更新失败：${raw}`
    if (raw.includes('404') || raw.includes('releases.atom')) {
      friendly = '检查更新失败：未找到公开的 Release（若 GitHub 仓库为私有，需设为 Public 才能联网更新）'
    } else if (raw.length > 160) {
      friendly = `检查更新失败：${raw.slice(0, 160)}…`
    }
    sendStatus({
      state: 'error',
      message: friendly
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

export async function downloadAvailableUpdate(): Promise<void> {
  if (!app.isPackaged) return
  try {
    sendStatus({ state: 'downloading', progress: 0, message: '正在开始下载更新…' })
    await autoUpdater.downloadUpdate()
  } catch {
    // Handled by autoUpdater 'error' listener
  }
}

export function quitAndInstallUpdate(): void {
  if (!app.isPackaged) return
  autoUpdater.quitAndInstall()
}
