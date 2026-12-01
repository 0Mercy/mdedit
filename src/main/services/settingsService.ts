import { app } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import type { AppSettings } from '../../shared/types'

interface StoredSettings {
  autoUpdateEnabled?: boolean
}

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

export async function loadSettings(): Promise<AppSettings> {
  const filePath = getSettingsPath()
  let stored: StoredSettings = {}
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    stored = JSON.parse(raw) as StoredSettings
  } catch {
    // Use defaults when settings file does not exist or is invalid
  }

  return {
    autoUpdateEnabled: stored.autoUpdateEnabled ?? false,
    appVersion: app.getVersion()
  }
}

export async function updateAutoUpdateSetting(enabled: boolean): Promise<AppSettings> {
  const filePath = getSettingsPath()
  let stored: StoredSettings = {}
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    stored = JSON.parse(raw) as StoredSettings
  } catch {
    // Ignore missing file
  }

  stored.autoUpdateEnabled = enabled
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, JSON.stringify(stored, null, 2), 'utf8')

  return {
    autoUpdateEnabled: enabled,
    appVersion: app.getVersion()
  }
}
