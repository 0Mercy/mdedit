import assert from 'node:assert/strict'
import test from 'node:test'
import { githubSyntax } from '../github.ts'

test('footnotes are numbered by first use with unique return links and multiline bodies', () => {
  const result = githubSyntax('正文[^b] [^a] [^b] [^unknown]\n\n[^a]: A\n[^b]: B\n    第二行')
  assert.deepEqual(result.inline.map(item => item.id), ['fnref-1-1', 'fnref-2-1', 'fnref-1-2'])
  assert.equal(result.blocks[1].body, 'B\n第二行')
  assert.equal(result.notes.get('b')?.references, 2)
})

test('repository references resolve locally without guessing the repository', () => {
  const text = '@octocat #123 owner/repo#42 me@example.org https://example.org/page#12'
  const result = githubSyntax(text, 'org/project')
  assert.deepEqual(result.inline.map(item => item.href), [
    'https://github.com/octocat', 'https://github.com/org/project/issues/123',
    'https://github.com/owner/repo/issues/42', 'mailto:me@example.org', 'https://example.org/page#12'
  ])
  assert.equal(githubSyntax('#123').inline.length, 0)
})

test('nested details, emoji and literal code preserve source spans', () => {
  const text = [
    '<details open><summary>更多</summary>', '<details>inner</details>', '</details>',
    '', '```js', '#123 :smile: @octocat', '```', '`@user :smile:` :rocket: :unknown:',
    '[link](https://example.com/#12)'
  ].join('\n')
  const result = githubSyntax(text, 'org/project')
  assert.equal(result.blocks.length, 1)
  assert.equal(result.blocks[0].open, true)
  assert.equal(result.blocks[0].body, '<details>inner</details>')
  assert.deepEqual(result.inline.map(item => item.text), ['🚀'])
  const [emoji] = result.inline
  assert.equal(text.slice(emoji.from, emoji.to), ':rocket:')
})

test('escaped, indented and HTML code stays literal and URL punctuation is excluded', () => {
  const text = [
    '    :smile: #123', '', '<code>@example</code> \\:smile: \\#12',
    'See (https://example.org/a(b)).'
  ].join('\n')
  assert.deepEqual(githubSyntax(text, 'org/repo').inline.map(item => item.text), ['https://example.org/a(b)'])
})

test('definitions remain available across details, tables and fenced literals', () => {
  const text = [
    '[文档][Docs] GH-32', '', '<details>body</details>', '',
    '~~~md', '<code> [^abc] #12', '~~~', '',
    '| 标题 |', '| --- |', '| [^abc] |', '', '[Docs]: https://example.org/docs',
    '', '[^abc]: 注释', '', '</code>'
  ].join('\n')
  const result = githubSyntax(text, 'example/project')
  assert.equal(result.links.docs.href, 'https://example.org/docs')
  assert.deepEqual(result.inline.filter(item => !item.autolink).map(item => item.href),
    ['https://github.com/example/project/issues/32', '#fn-1'])
  assert.equal(result.notes.get('abc')?.references, 1)
  for (const item of result.inline) {
    assert.equal(text.slice(item.from, item.to), item.id ? '[^abc]' : item.text)
  }
})

test('Markdown, HTML and math literals are protected from link expansion', () => {
  const result = githubSyntax([
    '<!-- @example #123 -->', '<a href="https://example.org">@example</a>',
    '$x + #12$', '$$', '@example :smile:', '$$', '```math', ':smile:', '```',
    '\\@example `#123` [@example](https://example.org) :smile:'
  ].join('\n'), 'org/project')
  assert.deepEqual(result.inline.map(item => item.text), ['😄'])
})
