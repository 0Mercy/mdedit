import { promises as fs } from 'fs'
import path from 'path'
import type { FileTreeNode } from '../../shared/types'
import { isMarkdownFilename } from './fileService.ts'

const IGNORED_DIRS = new Set(['.git', 'node_modules', '.DS_Store'])

function compareNames(a: string, b: string): number {
  return a.localeCompare(b, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' })
}

export async function buildMarkdownTree(rootDir: string): Promise<FileTreeNode[]> {
  let entries
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true })
  } catch {
    return []
  }

  const dirs: FileTreeNode[] = []
  const files: FileTreeNode[] = []

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue

    const fullPath = path.join(rootDir, entry.name)
    if (entry.isDirectory()) {
      const children = await buildMarkdownTree(fullPath)
      if (children.length > 0) {
        dirs.push({
          name: entry.name,
          path: fullPath,
          type: 'directory',
          children
        })
      }
    } else if (entry.isFile() && isMarkdownFilename(entry.name)) {
      files.push({
        name: entry.name,
        path: fullPath,
        type: 'file'
      })
    }
  }

  dirs.sort((a, b) => compareNames(a.name, b.name))
  files.sort((a, b) => compareNames(a.name, b.name))

  return [...dirs, ...files]
}

// Restore only files present in the freshly scanned tree, never arbitrary settings paths.
export function findTreeFile(tree: FileTreeNode[], targetPath: string): string | undefined {
  for (const node of tree) {
    if (node.type === 'file' && path.relative(targetPath, node.path) === '') return node.path
    if (node.children && isPathInsideRoot(targetPath, node.path)) {
      return findTreeFile(node.children, targetPath)
    }
  }
}

export function isPathInsideRoot(targetPath: string, rootDir: string): boolean {
  const relative = path.relative(path.resolve(rootDir), path.resolve(targetPath))
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}
