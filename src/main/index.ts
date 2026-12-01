import { app, BrowserWindow, ipcMain, Menu, net, protocol } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { registerIpcHandlers } from './ipc/handlers'
import { isMarkdownFilename } from './services/fileService'
import { checkForUpdatesOnStartup, initUpdater } from './services/updaterService'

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

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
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

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('close', (event) => {
    if (forceClose) return
    event.preventDefault()
    mainWindow?.webContents.send('app:close-requested')
  })

  mainWindow.on('closed', () => {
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
    }
  )
  initUpdater(() => mainWindow)
  createWindow()
  void checkForUpdatesOnStartup()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        forceClose = false
        createWindow()
      }
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
