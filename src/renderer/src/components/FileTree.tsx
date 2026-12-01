import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen, History, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FileTreeNode } from '../../../shared/types'

interface FileTreeProps {
  rootDir: string | null
  tree: FileTreeNode[]
  activeFilePath: string | null
  onSelectFile: (filePath: string) => void
  recentFolders: string[]
  onOpenRecentFolder: (dirPath: string) => void
  onRemoveRecentFolder: (dirPath: string) => void
  onClearRecentFolders: () => void
}

function getBaseName(dirPath: string): string {
  const normalized = dirPath.replace(/\\/g, '/').replace(/\/+$/, '')
  const idx = normalized.lastIndexOf('/')
  return idx >= 0 ? normalized.slice(idx + 1) : normalized
}

function collectAncestorDirs(
  nodes: FileTreeNode[],
  targetPath: string,
  ancestors: string[] = []
): string[] | null {
  for (const node of nodes) {
    if (node.type === 'file' && node.path === targetPath) {
      return ancestors
    }
    if (node.type === 'directory' && node.children) {
      const found = collectAncestorDirs(node.children, targetPath, [...ancestors, node.path])
      if (found) return found
    }
  }
  return null
}

export function FileTree({
  rootDir,
  tree,
  activeFilePath,
  onSelectFile,
  recentFolders,
  onOpenRecentFolder,
  onRemoveRecentFolder,
  onClearRecentFolders
}: FileTreeProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!activeFilePath || tree.length === 0) return
    const ancestors = collectAncestorDirs(tree, activeFilePath)
    if (ancestors && ancestors.length > 0) {
      setExpanded((prev) => {
        const next = new Set(prev)
        for (const dir of ancestors) {
          next.add(dir)
        }
        return next
      })
    }
  }, [activeFilePath, tree])

  const toggleDir = (dirPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(dirPath)) {
        next.delete(dirPath)
      } else {
        next.add(dirPath)
      }
      return next
    })
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-title" title={rootDir ?? undefined}>
          {rootDir ? getBaseName(rootDir) : '目录'}
        </span>
      </div>

      <div className="sidebar-body">
        {!rootDir ? (
          <div className="sidebar-empty">
            <p>尚未打开文件或文件夹</p>
            <p className="sidebar-hint">点击上方“打开文件”或“打开文件夹”开始浏览本地 Markdown 文档。</p>
          </div>
        ) : tree.length === 0 ? (
          <div className="sidebar-empty">
            <p>当前目录下没有 Markdown 文件</p>
          </div>
        ) : (
          <ul className="tree-list" role="tree">
            {tree.map((node) => (
              <TreeNodeItem
                key={node.path}
                node={node}
                depth={0}
                expanded={expanded}
                activeFilePath={activeFilePath}
                onToggleDir={toggleDir}
                onSelectFile={onSelectFile}
              />
            ))}
          </ul>
        )}
      </div>

      {recentFolders.length > 0 && (
        <div className="recent-section">
          <div className="recent-header">
            <span className="recent-title">
              <History size={12} />
              <span>最近目录</span>
            </span>
            <button
              type="button"
              className="recent-clear-btn"
              onClick={onClearRecentFolders}
              title="清空最近目录"
            >
              清空
            </button>
          </div>
          <ul className="recent-list">
            {recentFolders.map((dir) => {
              const isCurrent = dir === rootDir
              return (
                <li key={dir} className="recent-item">
                  <button
                    type="button"
                    className={`recent-row ${isCurrent ? 'is-current' : ''}`}
                    onClick={() => onOpenRecentFolder(dir)}
                    title={dir}
                  >
                    <Folder size={13} className="tree-icon" />
                    <span className="recent-name">{getBaseName(dir)}</span>
                  </button>
                  <button
                    type="button"
                    className="recent-remove-btn"
                    onClick={() => onRemoveRecentFolder(dir)}
                    title="从历史中移除"
                    aria-label={`移除 ${getBaseName(dir)}`}
                  >
                    <X size={12} />
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </aside>
  )
}

interface TreeNodeItemProps {
  node: FileTreeNode
  depth: number
  expanded: Set<string>
  activeFilePath: string | null
  onToggleDir: (dirPath: string) => void
  onSelectFile: (filePath: string) => void
}

function TreeNodeItem({
  node,
  depth,
  expanded,
  activeFilePath,
  onToggleDir,
  onSelectFile
}: TreeNodeItemProps) {
  const paddingLeft = 10 + depth * 14

  if (node.type === 'directory') {
    const isOpen = expanded.has(node.path)
    return (
      <li role="treeitem" aria-expanded={isOpen}>
        <button
          type="button"
          className="tree-row tree-dir"
          style={{ paddingLeft }}
          onClick={() => onToggleDir(node.path)}
          title={node.path}
        >
          <span className="tree-chevron">
            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
          <span className="tree-icon">
            {isOpen ? <FolderOpen size={14} /> : <Folder size={14} />}
          </span>
          <span className="tree-label">{node.name}</span>
        </button>

        {isOpen && node.children && node.children.length > 0 && (
          <ul className="tree-list" role="group">
            {node.children.map((child) => (
              <TreeNodeItem
                key={child.path}
                node={child}
                depth={depth + 1}
                expanded={expanded}
                activeFilePath={activeFilePath}
                onToggleDir={onToggleDir}
                onSelectFile={onSelectFile}
              />
            ))}
          </ul>
        )}
      </li>
    )
  }

  const isActive = node.path === activeFilePath
  return (
    <li role="treeitem" aria-selected={isActive}>
      <button
        type="button"
        className={`tree-row tree-file ${isActive ? 'is-active' : ''}`}
        style={{ paddingLeft: paddingLeft + 18 }}
        onClick={() => onSelectFile(node.path)}
        title={node.path}
      >
        <span className="tree-icon">
          <FileText size={14} />
        </span>
        <span className="tree-label">{node.name}</span>
      </button>
    </li>
  )
}
