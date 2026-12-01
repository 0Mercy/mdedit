import assert from 'node:assert/strict'
import test from 'node:test'
import { extractOutline } from '../outline.ts'

test('extractOutline extracts ATX headings and skips fenced code blocks', () => {
  const md = [
    '# Title [Link](https://example.com)',
    '```bash',
    '# Not a heading',
    '```',
    '## `Code` Section',
    '### Sub **Bold**'
  ].join('\n')

  const items = extractOutline(md)
  assert.deepEqual(items, [
    { level: 1, text: 'Title Link', line: 1 },
    { level: 2, text: 'Code Section', line: 5 },
    { level: 3, text: 'Sub Bold', line: 6 }
  ])
})
