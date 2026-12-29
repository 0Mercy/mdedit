import assert from 'node:assert/strict'
import test from 'node:test'
import { viewPreferences } from '../../../../shared/viewPreferences.ts'

test('toolbar initially shows preview and live, even with a hidden legacy default', () => {
  const initial = { visibleViewModes: ['preview', 'live'], defaultViewMode: 'preview' }
  assert.deepEqual(viewPreferences(), initial)
  assert.deepEqual(viewPreferences(undefined, 'split'), initial)
  assert.deepEqual(viewPreferences([], 'editor'), initial)
})

test('visible views keep toolbar order and the default is always available', () => {
  assert.deepEqual(viewPreferences(['editor', 'split', 'editor'], 'live'), {
    visibleViewModes: ['split', 'editor'], defaultViewMode: 'split'
  })
  assert.equal(viewPreferences(['preview', 'live'], 'preview').defaultViewMode, 'preview')
  assert.equal(viewPreferences(['preview', 'live'], 'live').defaultViewMode, 'live')
  assert.equal(viewPreferences(['editor'], 'live').defaultViewMode, 'editor')
})
