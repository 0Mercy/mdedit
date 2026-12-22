import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  decodeUtf8Buffer,
  encodeUtf8Buffer,
  readDocument,
  saveDocument
} from '../fileService.ts'
import { buildMarkdownTree, findTreeFile, isPathInsideRoot } from '../treeService.ts'

test('recent files must still exist under the selected root, including nested files', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mdedit-recent-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const dir = path.join(root, '子目录')
  const nested = path.join(dir, 'note.md')
  await fs.mkdir(dir)
  await fs.writeFile(nested, 'nested')
  await fs.writeFile(path.join(root, 'note.md'), 'other')
  const tree = await buildMarkdownTree(root)
  assert.equal(findTreeFile(tree, nested), nested)
  assert.equal(findTreeFile(tree, dir), undefined)
  assert.equal(findTreeFile(tree, path.resolve(root, '../note.md')), undefined)
  await fs.unlink(nested)
  assert.equal(findTreeFile(await buildMarkdownTree(root), nested), undefined)
})

test('decodeUtf8Buffer and encodeUtf8Buffer preserve BOM and CRLF', () => {
  const bomCrlf = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('# 标题\r\n\r\n正文内容\r\n', 'utf8')
  ])

  const decoded = decodeUtf8Buffer(bomCrlf)
  assert.equal(decoded.ok, true)
  if (decoded.ok) {
    assert.equal(decoded.hasBom, true)
    assert.equal(decoded.lineEnding, 'crlf')
    assert.equal(decoded.content, '# 标题\n\n正文内容\n')

    const reencoded = encodeUtf8Buffer(decoded.content, decoded.hasBom, decoded.lineEnding)
    assert.deepEqual(reencoded, bomCrlf)
  }
})

test('decodeUtf8Buffer rejects UTF-16 and invalid UTF-8 bytes', () => {
  const utf16 = Buffer.from([0xff, 0xfe, 0x41, 0x00])
  assert.equal(decodeUtf8Buffer(utf16).ok, false)

  const invalidUtf8 = Buffer.from([0x80, 0x81, 0xff])
  assert.equal(decodeUtf8Buffer(invalidUtf8).ok, false)
})

test('saveDocument detects external modification conflict and supports force overwrite', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdedit-test-'))
  try {
    const filePath = path.join(tmpDir, '中文 笔记.md')
    await fs.writeFile(filePath, '初始内容\n', 'utf8')

    const read1 = await readDocument(filePath)
    assert.equal(read1.ok, true)
    if (!read1.ok) return

    // Simulate external modification with different mtime
    await new Promise((r) => setTimeout(r, 25))
    await fs.writeFile(filePath, '外部修改\n', 'utf8')

    const conflictSave = await saveDocument({
      path: filePath,
      content: '本地修改\n',
      hasBom: read1.document.hasBom,
      lineEnding: read1.document.lineEnding,
      expectedMtimeMs: read1.document.mtimeMs,
      force: false
    })
    assert.equal(conflictSave.ok, false)
    if (!conflictSave.ok) {
      assert.equal(conflictSave.reason, 'conflict')
    }

    const forceSave = await saveDocument({
      path: filePath,
      content: '本地覆盖\n',
      hasBom: read1.document.hasBom,
      lineEnding: read1.document.lineEnding,
      expectedMtimeMs: read1.document.mtimeMs,
      force: true
    })
    assert.equal(forceSave.ok, true)
    const finalContent = await fs.readFile(filePath, 'utf8')
    assert.equal(finalContent, '本地覆盖\n')
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})

test('buildMarkdownTree filters non-markdown files and empty directories', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdedit-tree-'))
  try {
    await fs.mkdir(path.join(tmpDir, 'docs', 'sub'), { recursive: true })
    await fs.mkdir(path.join(tmpDir, 'empty-dir'), { recursive: true })
    await fs.mkdir(path.join(tmpDir, 'assets'), { recursive: true })

    await fs.writeFile(path.join(tmpDir, 'README.md'), '# root', 'utf8')
    await fs.writeFile(path.join(tmpDir, 'docs', 'guide.markdown'), '# guide', 'utf8')
    await fs.writeFile(path.join(tmpDir, 'docs', 'sub', 'chapter.md'), '# ch', 'utf8')
    await fs.writeFile(path.join(tmpDir, 'assets', 'image.png'), 'png', 'utf8')

    const tree = await buildMarkdownTree(tmpDir)
    assert.equal(tree.length, 2)
    assert.equal(tree[0].name, 'docs')
    assert.equal(tree[0].type, 'directory')
    assert.equal(tree[0].children?.length, 2)
    assert.equal(tree[1].name, 'README.md')
    assert.equal(tree[1].type, 'file')

    assert.equal(isPathInsideRoot(path.join(tmpDir, 'docs', 'guide.markdown'), tmpDir), true)
    assert.equal(isPathInsideRoot(path.join(tmpDir, '..', 'other.md'), tmpDir), false)
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})

test('nested Markdown documents use only their GitHub origin for issue links', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mdedit-origin-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  await fs.mkdir(path.join(root, '.git'))
  await fs.mkdir(path.join(root, 'docs'))
  const file = path.join(root, 'docs', 'sample.md')
  await fs.writeFile(file, '#123')
  for (const [url, expected] of [
    ['git@github.com:owner/project.git', 'owner/project'],
    ['https://github.com/example/another.git', 'example/another'],
    ['https://example.org/owner/project.git', undefined]
  ]) {
    await fs.writeFile(path.join(root, '.git', 'config'),
      '[remote "upstream"]\n url = https://github.com/other/repo.git\n[remote "origin"]\n url = ' + url)
    const result = await readDocument(file)
    assert.ok(result.ok)
    assert.equal(result.document.repository, expected)
  }
})
