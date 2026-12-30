import {
  ChevronDown,
  ChevronRight,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  History,
  ListTree,
  Pencil,
  Trash2,
  X
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FileTreeNode, SidebarTab } from '../../../shared/types'
import type { OutlineItem } from '../utils/outline'

interface FileTreeProps {
  width: number
  rootDir: string | null
  tree: FileTreeNode[]
  activeFilePath: string | null
  onSelectFile: (filePath: string) => void
  onRequestNewFile: () => void
  onRequestNewFolder: () => void
  onRequestRenameFile: (filePath: string, currentName: string) => void
  onRequestDeleteFile: (filePath: string, fileName: string) => void
  recentFolders: string[]
  onOpenRecentFolder: (dirPath: string) => void
  onRemoveRecentFolder: (dirPath: string) => void
  onClearRecentFolders: () => void
  sidebarTab: SidebarTab
  onChangeSidebarTab: (tab: SidebarTab) => void
  outlineItems: OutlineItem[]
  onSelectOutlineLine: (line: number) => void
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
  width,
  rootDir,
  tree,
  activeFilePath,
  onSelectFile,
  onRequestNewFile,
  onRequestNewFolder,
  onRequestRenameFile,
  onRequestDeleteFile,
  recentFolders,
  onOpenRecentFolder,
  onRemoveRecentFolder,
  onClearRecentFolders,
  sidebarTab,
  onChangeSidebarTab,
  outlineItems,
  onSelectOutlineLine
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

  const minOutlineLevel =
    outlineItems.length > 0 ? Math.min(...outlineItems.map((i) => i.level)) : 1

  return (
    <aside className="sidebar" style={{ width }}>
      <div className="sidebar-header">
        <div className="sidebar-tabs" role="tablist" aria-label="侧边栏视图">
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === 'files'}
            aria-label="文件"
            title={rootDir ?? '文件'}
            className={`sidebar-tab ${sidebarTab === 'files' ? 'is-active' : ''}`}
            onClick={() => onChangeSidebarTab('files')}
          >
            <Folder size={13} />
            <span className="sidebar-tab-label" title={rootDir ?? undefined}>
              {rootDir ? getBaseName(rootDir) : '目录'}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === 'outline'}
            aria-label="大纲"
            title="大纲"
            className={`sidebar-tab ${sidebarTab === 'outline' ? 'is-active' : ''}`}
            onClick={() => onChangeSidebarTab('outline')}
          >
            <ListTree size={13} />
            <span className="sidebar-tab-label">大纲</span>
          </button>
        </div>

        {sidebarTab === 'files' && rootDir && (
          <div className="sidebar-actions">
            <button
              type="button"
              className="sidebar-action-btn"
              onClick={onRequestNewFile}
              title="新建 Markdown 文件"
              aria-label="新建 Markdown 文件"
            >
              <FilePlus size={14} />
            </button>
            <button
              type="button"
              className="sidebar-action-btn"
              onClick={onRequestNewFolder}
              title="新建文件夹"
              aria-label="新建文件夹"
            >
              <FolderPlus size={14} />
            </button>
          </div>
        )}
      </div>

      {sidebarTab === 'outline' ? (
        <div className="sidebar-body">
          {!activeFilePath ? (
            <div className="sidebar-empty">
              <p>尚未打开文档</p>
              <p className="sidebar-hint">打开 Markdown 文件后可在此查看标题大纲。</p>
            </div>
          ) : outlineItems.length === 0 ? (
            <div className="sidebar-empty">
              <p>当前文档暂无标题</p>
              <p className="sidebar-hint">使用 #、## 等标题语法后会自动生成大纲。</p>
            </div>
          ) : (
            <ul className="outline-list">
              {outlineItems.map((item, idx) => (
                <li key={`${item.line}-${idx}`}>
                  <button
                    type="button"
                    className="outline-row"
                    style={{ paddingLeft: 10 + (item.level - minOutlineLevel) * 14 }}
                    onClick={() => onSelectOutlineLine(item.line)}
                    title={`第 ${item.line} 行：${item.text}`}
                  >
                    <span className="outline-level">H{item.level}</span>
                    <span className="outline-label">{item.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <>
          <div className="sidebar-body">
            {!rootDir ? (
              <div className="sidebar-empty">
                <p>尚未打开文件或文件夹</p>
                <p className="sidebar-hint">
                  点击上方“打开文件”或“打开文件夹”，或直接将文件拖入窗口。
                </p>
              </div>
            ) : tree.length === 0 ? (
              <div className="sidebar-empty">
                <p>当前目录下没有 Markdown 文件</p>
                <p className="sidebar-hint">点击右上角 + 可新建一个 Markdown 文档。</p>
              </div>
            ) : (
              <ul className="tree-list" role="tree">
                {tree.map((node) => (
                  <TreeNodeItem
                    key={node.path}
                    node={node}
                    expanded={expanded}
                    activeFilePath={activeFilePath}
                    onToggleDir={toggleDir}
                    onSelectFile={onSelectFile}
                    onRequestRenameFile={onRequestRenameFile}
                    onRequestDeleteFile={onRequestDeleteFile}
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
                        <Folder size={15} className="tree-icon tree-folder-icon" />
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
        </>
      )}
    </aside>
  )
}

function MarkdownFileIcon() {
  return (
    <svg className="tree-icon markdown-file-icon" width="17" height="17" viewBox="0 0 20 20"
      fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 1.75h7l4.5 4.5V16.5A1.75 1.75 0 0 1 14.75 18.25H5a1.75 1.75 0 0 1-1.75-1.75v-13A1.75 1.75 0 0 1 5 1.75Z"
        fill="currentColor" fillOpacity=".08" />
      <path d="M12 2v4.25h4.25M6.75 14.5V9l3.1 3.4L13 9v5.5" strokeLinecap="round" />
    </svg>
  )
}

interface TreeNodeItemProps {
  node: FileTreeNode
  expanded: Set<string>
  activeFilePath: string | null
  onToggleDir: (dirPath: string) => void
  onSelectFile: (filePath: string) => void
  onRequestRenameFile: (filePath: string, currentName: string) => void
  onRequestDeleteFile: (filePath: string, fileName: string) => void
}

function TreeNodeItem({
  node,
  expanded,
  activeFilePath,
  onToggleDir,
  onSelectFile,
  onRequestRenameFile,
  onRequestDeleteFile
}: TreeNodeItemProps) {
  if (node.type === 'directory') {
    const isOpen = expanded.has(node.path)
    return (
      <li role="treeitem" aria-expanded={isOpen}>
        <button
          type="button"
          className="tree-row tree-dir"
          onClick={() => onToggleDir(node.path)}
          title={node.path}
        >
          <span className="tree-chevron">
            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
          <span className="tree-icon tree-folder-icon">
            {isOpen ? <FolderOpen size={17} /> : <Folder size={17} />}
          </span>
          <span className="tree-label">{node.name}</span>
        </button>

        {isOpen && node.children && node.children.length > 0 && (
          <ul className="tree-list" role="group">
            {node.children.map((child) => (
              <TreeNodeItem
                key={child.path}
                node={child}
                expanded={expanded}
                activeFilePath={activeFilePath}
                onToggleDir={onToggleDir}
                onSelectFile={onSelectFile}
                onRequestRenameFile={onRequestRenameFile}
                onRequestDeleteFile={onRequestDeleteFile}
              />
            ))}
          </ul>
        )}
      </li>
    )
  }

  const isActive = node.path === activeFilePath
  return (
    <li role="treeitem" aria-selected={isActive} className="tree-file-item">
      <button
        type="button"
        className={`tree-row tree-file ${isActive ? 'is-active' : ''}`}
        onClick={() => onSelectFile(node.path)}
        title={node.path}
      >
        <MarkdownFileIcon />
        <span className="tree-label">{node.name}</span>
      </button>

      <span className="tree-file-actions">
        <button
          type="button"
          className="tree-file-action-btn"
          onClick={(e) => {
            e.stopPropagation()
            onRequestRenameFile(node.path, node.name)
          }}
          title="重命名"
          aria-label={`重命名 ${node.name}`}
        >
          <Pencil size={12} />
        </button>
        <button
          type="button"
          className="tree-file-action-btn danger"
          onClick={(e) => {
            e.stopPropagation()
            onRequestDeleteFile(node.path, node.name)
          }}
          title="删除（移至回收站）"
          aria-label={`删除 ${node.name}`}
        >
          <Trash2 size={12} />
        </button>
      </span>
    </li>
  )
}
