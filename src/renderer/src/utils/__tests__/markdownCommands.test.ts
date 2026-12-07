import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeSmartEnterContinuation,
  filterSlashCommands
} from '../../editor/markdownCommands.ts'

test('computeSmartEnterContinuation continues and exits lists and quotes', () => {
  assert.deepEqual(computeSmartEnterContinuation('- item'), {
    mode: 'continue',
    prefix: '- '
  })
  assert.deepEqual(computeSmartEnterContinuation('- '), { mode: 'exit' })

  assert.deepEqual(computeSmartEnterContinuation('  1. first'), {
    mode: 'continue',
    prefix: '  2. '
  })
  assert.deepEqual(computeSmartEnterContinuation('1. '), { mode: 'exit' })

  assert.deepEqual(computeSmartEnterContinuation('- [x] done'), {
    mode: 'continue',
    prefix: '- [ ] '
  })
  assert.deepEqual(computeSmartEnterContinuation('- [ ] '), { mode: 'exit' })

  assert.deepEqual(computeSmartEnterContinuation('> quote'), {
    mode: 'continue',
    prefix: '> '
  })
  assert.deepEqual(computeSmartEnterContinuation('> '), { mode: 'exit' })

  assert.equal(computeSmartEnterContinuation('normal text'), null)
})

test('filterSlashCommands filters by Chinese label, keyword, or hint', () => {
  assert.ok(filterSlashCommands('').length >= 15)
  assert.equal(filterSlashCommands('mermaid').length, 2)
  assert.ok(filterSlashCommands('表格').some((c) => c.id === 'table'))
  assert.ok(filterSlashCommands('todo').some((c) => c.id === 'task'))
})
