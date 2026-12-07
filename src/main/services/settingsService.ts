import { app } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import type { AppSettings, UiState, ViewMode } from '../../shared/types'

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
  recentFolders?: string[]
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

async function readStoredSettings(): Promise<StoredSettings> {
  try {
    const raw = await fs.readFile(getSettingsPath(), 'utf8')
    return JSON.parse(raw) as StoredSettings
  } catch {
    return {}
  }
}

async function writeStoredSettings(stored: StoredSettings): Promise<void> {
  const filePath = getSettingsPath()
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, JSON.stringify(stored, null, 2), 'utf8')
}

function normalizeRecentList(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of list) {
    if (typeof item !== 'string' || !item.trim()) continue
    const resolved = path.resolve(item)
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved
    if (seen.has(key)) continue
    seen.add(key)
    result.push(resolved)
    if (result.length >= MAX_RECENT_FOLDERS) break
  }
  return result
}

function normalizeUiState(raw: Partial<UiState> | undefined): UiState {
  const viewMode: ViewMode =
    raw?.viewMode === 'editor' || raw?.viewMode === 'preview' || raw?.viewMode === 'split'
      ? raw.viewMode
      : DEFAULT_UI_STATE.viewMode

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
  const defaultViewMode = normalizeViewMode(stored.defaultViewMode, 'preview')
  return {
    autoUpdateEnabled: stored.autoUpdateEnabled ?? false,
    outlineDefaultOpen: stored.outlineDefaultOpen ?? false,
    defaultViewMode,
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
  const stored = await readStoredSettings()
  stored.autoUpdateEnabled = enabled
  await writeStoredSettings(stored)
  return toAppSettings(stored)
}

export async function updateOutlineDefaultOpenSetting(enabled: boolean): Promise<AppSettings> {
  const stored = await readStoredSettings()
  stored.outlineDefaultOpen = enabled
  await writeStoredSettings(stored)
  return toAppSettings(stored)
}

export async function updateDefaultViewModeSetting(mode: ViewMode): Promise<AppSettings> {
  const stored = await readStoredSettings()
  stored.defaultViewMode = normalizeViewMode(mode, 'preview')
  await writeStoredSettings(stored)
  return toAppSettings(stored)
}

export async function saveUiStateSetting(partial: Partial<UiState>): Promise<void> {
  const stored = await readStoredSettings()
  stored.uiState = normalizeUiState({ ...stored.uiState, ...partial })
  await writeStoredSettings(stored)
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
  const stored = await readStoredSettings()
  stored.windowBounds = bounds
  await writeStoredSettings(stored)
}

export async function recordRecentFolder(dirPath: string): Promise<string[]> {
  const stored = await readStoredSettings()
  const current = normalizeRecentList(stored.recentFolders)
  const resolved = path.resolve(dirPath)
  const next = normalizeRecentList([resolved, ...current])
  stored.recentFolders = next
  await writeStoredSettings(stored)
  return next
}

export async function removeRecentFolder(dirPath: string): Promise<string[]> {
  const stored = await readStoredSettings()
  const resolved = path.resolve(dirPath)
  const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved
  const next = normalizeRecentList(stored.recentFolders).filter((item) => {
    const itemKey = process.platform === 'win32' ? item.toLowerCase() : item
    return itemKey !== key
  })
  stored.recentFolders = next
  await writeStoredSettings(stored)
  return next
}

export async function clearRecentFolders(): Promise<string[]> {
  const stored = await readStoredSettings()
  stored.recentFolders = []
  await writeStoredSettings(stored)
  return []
}
