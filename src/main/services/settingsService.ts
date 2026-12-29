import { app } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import type { AppSettings, UiState, ViewMode } from '../../shared/types'
import { viewPreferences } from '../../shared/viewPreferences'

const MAX_RECENT_FOLDERS = 10

export interface WindowBounds {
  width: number
  height: number
  x?: number
  y?: number
  isMaximized?: boolean
}

interface StoredSettings {
  autoUpdateEnabled?: boolean
  outlineDefaultOpen?: boolean
  defaultViewMode?: ViewMode
  visibleViewModes?: ViewMode[]
  recentFolders?: string[]
  lastFiles?: Record<string, string>
  uiState?: Partial<UiState>
  windowBounds?: WindowBounds
}

const DEFAULT_UI_STATE: UiState = {
  sidebarOpen: true,
  sidebarWidth: 248,
  viewMode: 'preview',
  splitRatio: 0.5
}

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

// Opening a document can coincide with a layout save. Serialize read-modify-write cycles.
let pendingWrite = Promise.resolve()

async function readStoredSettings(): Promise<StoredSettings> {
  await pendingWrite
  return readSettingsFile().catch(() => {
    console.warn('无法读取设置，暂时使用默认值，原设置文件将保留')
    return {}
  })
}

async function readSettingsFile(): Promise<StoredSettings> {
  try {
    const raw = await fs.readFile(getSettingsPath(), 'utf8')
    const settings = JSON.parse(raw)
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      throw new SyntaxError('设置文件格式无效')
    }
    return settings
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw error
  }
}

function updateSettings(change: (stored: StoredSettings) => void): Promise<StoredSettings> {
  const result = pendingWrite.then(async () => {
    const stored = await readSettingsFile().catch(async (error): Promise<StoredSettings> => {
      if (!(error instanceof SyntaxError)) throw error
      const file = getSettingsPath()
      await fs.copyFile(file, file + '.invalid-' + Date.now(), fs.constants.COPYFILE_EXCL)
      return {}
    })
    change(stored)
    await writeStoredSettings(stored)
    return stored
  })
  // Reject the caller on failure, but allow subsequent changes to proceed.
  pendingWrite = result.then(() => undefined, () => undefined)
  return result
}

async function writeStoredSettings(stored: StoredSettings): Promise<void> {
  const filePath = getSettingsPath()
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  // A shutdown during a write must leave the previous settings intact.
  const temporary = filePath + '.tmp'
  await fs.writeFile(temporary, JSON.stringify(stored, null, 2), { encoding: 'utf8', flush: true })
  await fs.rename(temporary, filePath)
}

function folderKey(dir: string): string {
  const resolved = path.resolve(dir)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function normalizeRecentList(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of list) {
    if (typeof item !== 'string' || !item.trim()) continue
    const resolved = path.resolve(item)
    const key = folderKey(resolved)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(resolved)
    if (result.length >= MAX_RECENT_FOLDERS) break
  }
  return result
}

function normalizeUiState(raw: Partial<UiState> | undefined): UiState {
  const viewMode: ViewMode = normalizeViewMode(raw?.viewMode, DEFAULT_UI_STATE.viewMode)

  const splitRatio =
    typeof raw?.splitRatio === 'number' && Number.isFinite(raw.splitRatio)
      ? Math.min(0.8, Math.max(0.2, raw.splitRatio))
      : DEFAULT_UI_STATE.splitRatio

  const sidebarWidth =
    typeof raw?.sidebarWidth === 'number' && Number.isFinite(raw.sidebarWidth)
      ? Math.min(640, Math.max(180, Math.round(raw.sidebarWidth)))
      : DEFAULT_UI_STATE.sidebarWidth

  return {
    sidebarOpen: typeof raw?.sidebarOpen === 'boolean' ? raw.sidebarOpen : DEFAULT_UI_STATE.sidebarOpen,
    sidebarWidth,
    viewMode,
    splitRatio
  }
}

function normalizeViewMode(mode: unknown, fallback: ViewMode = 'preview'): ViewMode {
  return mode === 'editor' || mode === 'preview' || mode === 'split' || mode === 'live'
    ? mode
    : fallback
}

function toAppSettings(stored: StoredSettings): AppSettings {
  return {
    autoUpdateEnabled: stored.autoUpdateEnabled ?? false,
    outlineDefaultOpen: stored.outlineDefaultOpen ?? false,
    ...viewPreferences(stored.visibleViewModes, stored.defaultViewMode),
    appVersion: app.getVersion(),
    recentFolders: normalizeRecentList(stored.recentFolders),
    uiState: normalizeUiState(stored.uiState)
  }
}

export async function loadSettings(): Promise<AppSettings> {
  const stored = await readStoredSettings()
  return toAppSettings(stored)
}

export async function updateAutoUpdateSetting(enabled: boolean): Promise<AppSettings> {
  const stored = await updateSettings(stored => {
    stored.autoUpdateEnabled = enabled
  })
  return toAppSettings(stored)
}

export async function updateOutlineDefaultOpenSetting(enabled: boolean): Promise<AppSettings> {
  const stored = await updateSettings(stored => {
    stored.outlineDefaultOpen = enabled
  })
  return toAppSettings(stored)
}

export async function updateViewPreferences(visible: ViewMode[], preferred: ViewMode): Promise<AppSettings> {
  const stored = await updateSettings(stored => {
    Object.assign(stored, viewPreferences(visible, preferred))
  })
  return toAppSettings(stored)
}

export async function saveUiStateSetting(partial: Partial<UiState>): Promise<void> {
  await updateSettings(stored => {
    stored.uiState = normalizeUiState({ ...stored.uiState, ...partial })
  })
}

export async function loadWindowBounds(): Promise<WindowBounds> {
  const stored = await readStoredSettings()
  const b = stored.windowBounds
  return {
    width: typeof b?.width === 'number' && b.width >= 760 ? b.width : 1200,
    height: typeof b?.height === 'number' && b.height >= 520 ? b.height : 800,
    x: typeof b?.x === 'number' ? b.x : undefined,
    y: typeof b?.y === 'number' ? b.y : undefined,
    isMaximized: Boolean(b?.isMaximized)
  }
}

export async function saveWindowBounds(bounds: WindowBounds): Promise<void> {
  await updateSettings(stored => {
    stored.windowBounds = bounds
  })
}

function updateRecentFolders(change: (current: string[]) => string[]): Promise<string[]> {
  return updateSettings(stored => {
    const folders = normalizeRecentList(change(normalizeRecentList(stored.recentFolders)))
    stored.recentFolders = folders
    const retained = new Set(folders.map(folderKey))
    stored.lastFiles = Object.fromEntries(
      Object.entries(stored.lastFiles ?? {}).filter(([key]) => retained.has(key))
    )
  }).then(stored => stored.recentFolders ?? [])
}

export function recordRecentFolder(dirPath: string): Promise<string[]> {
  return updateRecentFolders(current => [dirPath, ...current])
}

export function removeRecentFolder(dirPath: string): Promise<string[]> {
  return updateRecentFolders(current => current.filter(dir => folderKey(dir) !== folderKey(dirPath)))
}

export function clearRecentFolders(): Promise<string[]> {
  return updateRecentFolders(() => [])
}

export async function rememberRecentFile(dir: string, file: string): Promise<void> {
  const key = folderKey(dir)
  await updateSettings(stored => {
    if (!normalizeRecentList(stored.recentFolders).some(item => folderKey(item) === key)) return
    stored.lastFiles = { ...stored.lastFiles, [key]: path.relative(dir, file) }
  })
}

export async function lastFileForFolder(dir: string): Promise<string | undefined> {
  const stored = await readStoredSettings()
  const relative = stored.lastFiles?.[folderKey(dir)]
  return typeof relative === 'string' && relative ? path.resolve(dir, relative) : undefined
}
