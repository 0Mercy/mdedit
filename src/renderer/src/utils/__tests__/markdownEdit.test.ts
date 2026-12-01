import assert from 'node:assert/strict'
import test from 'node:test'
import {
  extractMarkdownLineRange,
  replaceMarkdownLineRange,
  toggleTaskCheckboxInMarkdown
} from '../markdownEdit.ts'

test('toggleTaskCheckboxInMarkdown toggles N-th checkbox and skips code fences', () => {
  const md = [
    '# Todo',
    '- [ ] first',
    '```md',
    '- [ ] inside code',
    '```',
    '- [x] second',
    '1. [ ] ordered'
  ].join('\n')

  const toggled0 = toggleTaskCheckboxInMarkdown(md, 0)
  assert.notEqual(toggled0, null)
  assert.ok(toggled0?.includes('- [x] first'))
  assert.ok(toggled0?.includes('- [ ] inside code'))

  const toggled1 = toggleTaskCheckboxInMarkdown(md, 1)
  assert.notEqual(toggled1, null)
  assert.ok(toggled1?.includes('- [ ] second'))

  const toggled2 = toggleTaskCheckboxInMarkdown(md, 2)
  assert.notEqual(toggled2, null)
  assert.ok(toggled2?.includes('1. [x] ordered'))

  assert.equal(toggleTaskCheckboxInMarkdown(md, 99), null)
})

test('extractMarkdownLineRange and replaceMarkdownLineRange preserve surrounding lines', () => {
  const md = ['# Title', '', 'Old line 1', 'Old line 2', '', 'Footer'].join('\n')
  assert.equal(extractMarkdownLineRange(md, 3, 4), 'Old line 1\nOld line 2')

  const updated = replaceMarkdownLineRange(md, 3, 4, 'New line')
  assert.equal(updated, ['# Title', '', 'New line', '', 'Footer'].join('\n'))
})
