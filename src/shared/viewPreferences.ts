import type { ViewMode } from './types'

const modes: ViewMode[] = ['preview', 'live', 'split', 'editor']

export function viewPreferences(visible?: ViewMode[], preferred?: ViewMode) {
  const selected = modes.filter(mode => Array.isArray(visible) && visible.includes(mode))
  const visibleViewModes: ViewMode[] = selected.length ? selected : ['preview', 'live']
  const defaultViewMode = preferred && visibleViewModes.includes(preferred)
    ? preferred
    : visibleViewModes.includes('live') ? 'live' : visibleViewModes[0]
  return { visibleViewModes, defaultViewMode }
}
