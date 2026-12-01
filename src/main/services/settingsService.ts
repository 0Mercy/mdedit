import { app } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import type { AppSettings } from '../../shared/types'

const MAX_RECENT_FOLDERS = 10

interface StoredSettings {
  autoUpdateEnabled?: boolean
  recentFolders?: string[]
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

export async function loadSettings(): Promise<AppSettings> {
  const stored = await readStoredSettings()
  return {
    autoUpdateEnabled: stored.autoUpdateEnabled ?? false,
    appVersion: app.getVersion(),
    recentFolders: normalizeRecentList(stored.recentFolders)
  }
}

export async function updateAutoUpdateSetting(enabled: boolean): Promise<AppSettings> {
  const stored = await readStoredSettings()
  stored.autoUpdateEnabled = enabled
  await writeStoredSettings(stored)

  return {
    autoUpdateEnabled: enabled,
    appVersion: app.getVersion(),
    recentFolders: normalizeRecentList(stored.recentFolders)
  }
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
