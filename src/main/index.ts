import { app, BrowserWindow, ipcMain, Menu, net, protocol, screen } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { registerIpcHandlers } from './ipc/handlers'
import { isMarkdownFilename } from './services/fileService'
import { loadWindowBounds, saveWindowBounds } from './services/settingsService'
import { checkForUpdatesOnStartup, initUpdater } from './services/updaterService'
import { WorkspaceWatcher } from './services/watchService'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'mdedit-local',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: true
    }
  }
])

let mainWindow: BrowserWindow | null = null
let forceClose = false
let pendingOpenFilePath: string | null = extractMarkdownPathFromArgv(process.argv)
const workspaceWatcher = new WorkspaceWatcher(() => mainWindow)

function extractMarkdownPathFromArgv(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue
    if (isMarkdownFilename(arg)) {
      return path.resolve(arg)
    }
  }
  return null
}

function handleIncomingOsFile(filePath: string): void {
  const resolved = path.resolve(filePath)
  if (!isMarkdownFilename(resolved)) return

  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
    if (mainWindow.webContents.isLoading()) {
      pendingOpenFilePath = resolved
    } else {
      mainWindow.webContents.send('app:open-file-from-os', resolved)
    }
    return
  }

  pendingOpenFilePath = resolved
  if (app.isReady() && BrowserWindow.getAllWindows().length === 0) {
    forceClose = false
    createWindow()
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
}

app.on('second-instance', (_event, commandLine) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
  const filePath = extractMarkdownPathFromArgv(commandLine)
  if (filePath) {
    handleIncomingOsFile(filePath)
  }
})

app.on('open-file', (event, filePath) => {
  event.preventDefault()
  handleIncomingOsFile(filePath)
})

function isBoundsVisible(x: number, y: number, width: number, height: number): boolean {
  return screen.getAllDisplays().some((d) => {
    const b = d.workArea
    return x + width > b.x + 40 && x < b.x + b.width - 40 && y + height > b.y + 40 && y < b.y + b.height - 40
  })
}

async function createWindow(): Promise<void> {
  const savedBounds = await loadWindowBounds()
  const hasValidPos =
    savedBounds.x !== undefined &&
    savedBounds.y !== undefined &&
    isBoundsVisible(savedBounds.x, savedBounds.y, savedBounds.width, savedBounds.height)

  mainWindow = new BrowserWindow({
    width: savedBounds.width,
    height: savedBounds.height,
    x: hasValidPos ? savedBounds.x : undefined,
    y: hasValidPos ? savedBounds.y : undefined,
    minWidth: 760,
    minHeight: 520,
    show: false,
    backgroundColor: '#f6f6f7',
    title: 'mdedit',
    icon: path.join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  // Keep native window chrome on Windows/Linux/macOS, hide default menu bar on Windows/Linux
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null)
  }

  let boundsTimer: ReturnType<typeof setTimeout> | null = null
  const persistCurrentBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    const isMaximized = mainWindow.isMaximized()
    const rect = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds()
    void saveWindowBounds({
      width: rect.width,
      height: rect.height,
      x: rect.x,
      y: rect.y,
      isMaximized
    })
  }
  const scheduleSaveBounds = () => {
    if (boundsTimer) clearTimeout(boundsTimer)
    boundsTimer = setTimeout(persistCurrentBounds, 300)
  }

  mainWindow.on('resize', scheduleSaveBounds)
  mainWindow.on('move', scheduleSaveBounds)
  mainWindow.on('maximize', scheduleSaveBounds)
  mainWindow.on('unmaximize', scheduleSaveBounds)

  mainWindow.on('ready-to-show', () => {
    if (savedBounds.isMaximized) {
      mainWindow?.maximize()
    }
    mainWindow?.show()
  })

  mainWindow.on('close', (event) => {
    persistCurrentBounds()
    if (forceClose) return
    event.preventDefault()
    mainWindow?.webContents.send('app:close-requested')
  })

  mainWindow.on('focus', () => {
    workspaceWatcher.checkNow()
  })

  mainWindow.on('app-command', (event, command) => {
    if (command !== 'browser-backward') return
    event.preventDefault()
    mainWindow?.webContents.send('app:back')
  })

  mainWindow.on('closed', () => {
    workspaceWatcher.setTargets(null, null, null)
    mainWindow = null
  })

  // Prevent navigation inside the Electron window from arbitrary links
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault()
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

if (gotSingleInstanceLock) {
  app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.mdedit.app')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  protocol.handle('mdedit-local', async (request) => {
    try {
      const url = new URL(request.url)
      const baseDir = url.searchParams.get('base')
      const rawSrc = url.searchParams.get('src')
      if (!baseDir || !rawSrc) {
        return new Response('Missing asset parameters', { status: 400 })
      }

      const [cleanSrc] = rawSrc.split('#')[0].split('?')
      let decodedSrc = cleanSrc
      try {
        decodedSrc = decodeURIComponent(cleanSrc)
      } catch {
        // Keep raw if decoding fails
      }

      const resolvedPath = path.isAbsolute(decodedSrc)
        ? decodedSrc
        : path.resolve(baseDir, decodedSrc)

      const stat = await fs.stat(resolvedPath)
      if (!stat.isFile()) {
        return new Response('Not a file', { status: 404 })
      }

      return net.fetch(pathToFileURL(resolvedPath).toString())
    } catch {
      return new Response('Asset not found', { status: 404 })
    }
  })

  ipcMain.on('app:confirm-close', (_event, allowClose: boolean) => {
    if (allowClose && mainWindow) {
      forceClose = true
      mainWindow.close()
    }
  })

  registerIpcHandlers(
    () => mainWindow,
    () => {
      forceClose = true
    },
    () => {
      const target = pendingOpenFilePath
      pendingOpenFilePath = null
      return target
    },
    workspaceWatcher
  )
  initUpdater(() => mainWindow)
  void createWindow()
  void checkForUpdatesOnStartup()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        forceClose = false
        void createWindow()
      }
    })
  })
}

app.on('window-all-closed', () => {
  workspaceWatcher.dispose()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
