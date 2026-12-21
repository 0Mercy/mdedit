import { promises as fs } from 'fs'
import path from 'path'
import type {
  LineEnding,
  ReadDocumentResult,
  SaveDocumentRequest,
  SaveDocumentResult
} from '../../shared/types'

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf])
const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

// Resolve only the repository slug. Never expose remote credentials to the renderer.
async function githubRepository(filePath: string): Promise<string | undefined> {
  let dir = path.dirname(filePath)
  while (true) {
    const git = path.join(dir, '.git')
    try {
      const stat = await fs.lstat(git)
      if (!stat.isDirectory()) return
      const config = path.join(git, 'config')
      const info = await fs.lstat(config)
      if (!info.isFile() || info.size > 1024 * 1024) return
      const sections = (await fs.readFile(config, 'utf8')).split(/(?=^\s*\[)/m)
      const origin = sections.find(section => /^\s*\[remote "origin"\]/i.test(section))
      return origin?.match(/^\s*url\s*=\s*(?:https?:\/\/(?:[^\s/]*@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/im)?.[1]
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return
    }
    const parent = path.dirname(dir)
    if (parent === dir) return
    dir = parent
  }
}

export function isMarkdownFilename(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase()
  return ext === '.md' || ext === '.markdown'
}

export function detectLineEnding(text: string): LineEnding {
  const crlfMatches = text.match(/\r\n/g)?.length ?? 0
  const lfMatches = text.match(/(?<!\r)\n/g)?.length ?? 0
  if (crlfMatches > 0 && crlfMatches >= lfMatches) {
    return 'crlf'
  }
  return 'lf'
}

export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n')
}

export function applyLineEndings(text: string, lineEnding: LineEnding): string {
  const normalized = normalizeLineEndings(text)
  return lineEnding === 'crlf' ? normalized.replace(/\n/g, '\r\n') : normalized
}

export function decodeUtf8Buffer(buffer: Buffer): {
  ok: true
  content: string
  hasBom: boolean
  lineEnding: LineEnding
} | {
  ok: false
  message: string
} {
  // Reject UTF-16 BOMs explicitly
  if (
    buffer.length >= 2 &&
    ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff))
  ) {
    return { ok: false, message: '暂不支持非 UTF-8 编码的文件（检测到 UTF-16 BOM）' }
  }

  let hasBom = false
  let payload = buffer
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    hasBom = true
    payload = buffer.subarray(3)
  }

  // Reject binary / null-byte files
  if (payload.includes(0x00)) {
    return { ok: false, message: '暂不支持非 UTF-8 编码或二进制文件' }
  }

  try {
    const rawText = utf8Decoder.decode(payload)
    const lineEnding = detectLineEnding(rawText)
    const content = normalizeLineEndings(rawText)
    return { ok: true, content, hasBom, lineEnding }
  } catch {
    return { ok: false, message: '暂不支持非 UTF-8 编码的文件，为避免乱码已取消打开' }
  }
}

export function encodeUtf8Buffer(content: string, hasBom: boolean, lineEnding: LineEnding): Buffer {
  const textWithEol = applyLineEndings(content, lineEnding)
  const body = Buffer.from(textWithEol, 'utf8')
  return hasBom ? Buffer.concat([UTF8_BOM, body]) : body
}

function mapFsError(err: unknown): {
  reason: 'not_found' | 'permission_denied' | 'error'
  message: string
} {
  const code = (err as NodeJS.ErrnoException)?.code
  if (code === 'ENOENT') {
    return { reason: 'not_found', message: '文件不存在或已被移动' }
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return { reason: 'permission_denied', message: '没有权限访问或写入该文件（可能为只读）' }
  }
  const msg = err instanceof Error ? err.message : String(err)
  return { reason: 'error', message: `文件操作失败：${msg}` }
}

export async function readDocument(filePath: string): Promise<ReadDocumentResult> {
  try {
    const stat = await fs.stat(filePath)
    if (!stat.isFile()) {
      return { ok: false, reason: 'error', message: '目标路径不是有效文件' }
    }
    const buffer = await fs.readFile(filePath)
    const decoded = decodeUtf8Buffer(buffer)
    if (!decoded.ok) {
      return { ok: false, reason: 'unsupported_encoding', message: decoded.message }
    }
    return {
      ok: true,
      document: {
        path: filePath,
        repository: await githubRepository(filePath),
        name: path.basename(filePath),
        content: decoded.content,
        hasBom: decoded.hasBom,
        lineEnding: decoded.lineEnding,
        mtimeMs: stat.mtimeMs,
        size: stat.size
      }
    }
  } catch (err) {
    return { ok: false, ...mapFsError(err) }
  }
}

export async function saveDocument(req: SaveDocumentRequest): Promise<SaveDocumentResult> {
  let tmpPath: string | null = null
  try {
    const currentStat = await fs.stat(req.path)
    if (!req.force && Math.abs(currentStat.mtimeMs - req.expectedMtimeMs) > 1) {
      return {
        ok: false,
        reason: 'conflict',
        message: '磁盘上的文件已被其他程序修改',
        currentMtimeMs: currentStat.mtimeMs
      }
    }

    const dir = path.dirname(req.path)
    const base = path.basename(req.path)
    tmpPath = path.join(dir, `.${base}.mdedit-tmp-${process.pid}-${Date.now()}`)

    const buffer = encodeUtf8Buffer(req.content, req.hasBom, req.lineEnding)
    await fs.writeFile(tmpPath, buffer)
    await fs.rename(tmpPath, req.path)
    tmpPath = null

    const updatedStat = await fs.stat(req.path)
    return {
      ok: true,
      mtimeMs: updatedStat.mtimeMs,
      size: updatedStat.size
    }
  } catch (err) {
    if (tmpPath) {
      await fs.unlink(tmpPath).catch(() => undefined)
    }
    return { ok: false, ...mapFsError(err) }
  }
}

function normalizeMarkdownName(rawName: string): string | null {
  const trimmed = rawName.trim()
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed === '.' || trimmed === '..') {
    return null
  }
  return isMarkdownFilename(trimmed) ? trimmed : `${trimmed}.md`
}

export async function createMarkdownFile(
  dirPath: string,
  rawName: string
): Promise<ReadDocumentResult> {
  const fileName = normalizeMarkdownName(rawName)
  if (!fileName) {
    return { ok: false, reason: 'error', message: '文件名无效，不能包含路径分隔符或为空' }
  }

  const targetPath = path.join(dirPath, fileName)
  try {
    await fs.access(targetPath)
    return { ok: false, reason: 'error', message: `文件“${fileName}”已存在` }
  } catch {
    // Expected: file does not exist
  }

  try {
    await fs.writeFile(targetPath, '', 'utf8')
    return readDocument(targetPath)
  } catch (err) {
    return { ok: false, ...mapFsError(err) }
  }
}

export async function renameMarkdownFile(
  oldPath: string,
  rawNewName: string
): Promise<{ ok: true; newPath: string; newName: string } | { ok: false; message: string }> {
  const newName = normalizeMarkdownName(rawNewName)
  if (!newName) {
    return { ok: false, message: '文件名无效，不能包含路径分隔符或为空' }
  }

  const newPath = path.join(path.dirname(oldPath), newName)
  if (newPath === oldPath) {
    return { ok: true, newPath, newName }
  }

  try {
    await fs.access(newPath)
    return { ok: false, message: `目标文件“${newName}”已存在` }
  } catch {
    // Expected: target does not exist
  }

  try {
    await fs.rename(oldPath, newPath)
    return { ok: true, newPath, newName }
  } catch (err) {
    return { ok: false, message: mapFsError(err).message }
  }
}

export async function createFolder(
  dirPath: string,
  rawName: string
): Promise<{ ok: true; folderPath: string } | { ok: false; message: string }> {
  const trimmed = rawName.trim()
  if (
    !trimmed ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed === '.' ||
    trimmed === '..'
  ) {
    return { ok: false, message: '文件夹名称无效，不能包含路径分隔符或为空' }
  }

  const folderPath = path.join(dirPath, trimmed)
  try {
    await fs.access(folderPath)
    return { ok: false, message: `文件夹“${trimmed}”已存在` }
  } catch {
    // Expected: does not exist
  }

  try {
    await fs.mkdir(folderPath)
    return { ok: true, folderPath }
  } catch (err) {
    return { ok: false, message: mapFsError(err).message }
  }
}

export async function saveImageAsset(
  currentFilePath: string,
  base64Data: string,
  ext = 'png'
): Promise<{ ok: true; relativePath: string } | { ok: false; message: string }> {
  try {
    const cleanExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png'
    const docDir = path.dirname(currentFilePath)
    const assetsDir = path.join(docDir, 'assets')
    await fs.mkdir(assetsDir, { recursive: true })

    const now = new Date()
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '-',
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0'),
      '-',
      Math.random().toString(36).slice(2, 6)
    ].join('')
    const fileName = `img-${stamp}.${cleanExt}`
    const targetPath = path.join(assetsDir, fileName)

    const buffer = Buffer.from(base64Data, 'base64')
    await fs.writeFile(targetPath, buffer)
    return { ok: true, relativePath: `./assets/${fileName}` }
  } catch (err) {
    return { ok: false, message: mapFsError(err).message }
  }
}
