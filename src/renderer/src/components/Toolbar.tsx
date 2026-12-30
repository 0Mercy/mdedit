import {
  ArrowDownCircle,
  Columns2,
  Eye,
  FileDown,
  FileText,
  FolderOpen,
  PanelLeft,
  Pencil,
  RefreshCw,
  Save,
  Settings,
  Sparkles
} from 'lucide-react'
import type { UpdateStatus, ViewMode } from '../../../shared/types'

export const viewOptions: { mode: ViewMode; label: string; shortLabel?: string; hint: string; icon: typeof Eye }[] = [
  { mode: 'preview', icon: Eye, label: '仅预览', shortLabel: '预览', hint: '阅读排版后的文档' },
  { mode: 'live', icon: Sparkles, label: '实时编辑', shortLabel: '编辑', hint: '直接编辑排版后的正文' },
  { mode: 'split', icon: Columns2, label: '双栏', hint: '同时看源码和预览' },
  { mode: 'editor', icon: Pencil, label: '源码', hint: '编辑 Markdown 源文本' }
]

interface ToolbarProps {
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onOpenFile: () => void
  onOpenFolder: () => void
  onRefreshTree: () => void
  hasRootDir: boolean
  fileName: string | null
  filePath: string | null
  isDirty: boolean
  viewMode: ViewMode
  visibleViewModes: ViewMode[]
  onChangeViewMode: (mode: ViewMode) => void
  onSave: () => void
  canSave: boolean
  onExportPdf: () => void
  canExportPdf: boolean
  onOpenSettings: () => void
  updateStatus: UpdateStatus
  onUpdateAction: () => void
}

export function Toolbar({
  sidebarOpen,
  onToggleSidebar,
  onOpenFile,
  onOpenFolder,
  onRefreshTree,
  hasRootDir,
  fileName,
  filePath,
  isDirty,
  viewMode,
  visibleViewModes,
  onChangeViewMode,
  onSave,
  canSave,
  onExportPdf,
  canExportPdf,
  onOpenSettings,
  updateStatus,
  onUpdateAction
}: ToolbarProps) {
  return (
    <header className="toolbar">
      <div className="toolbar-group">
        <button
          type="button"
          className={`icon-btn ${sidebarOpen ? 'is-active' : ''}`}
          onClick={onToggleSidebar}
          title={sidebarOpen ? '收起目录栏' : '展开目录栏'}
        >
          <PanelLeft size={16} />
        </button>

        <button type="button" className="icon-btn" onClick={onOpenFile} title="打开 Markdown 文件" aria-label="打开文件">
          <FileText size={16} />
        </button>

        <button type="button" className="icon-btn" onClick={onOpenFolder} title="打开文件夹">
          <FolderOpen size={16} />
        </button>

        {hasRootDir && (
          <button
            type="button"
            className="icon-btn"
            onClick={onRefreshTree}
            title="刷新目录"
          >
            <RefreshCw size={15} />
          </button>
        )}
      </div>

      <div className="toolbar-title" title={filePath ?? undefined}>
        {fileName ? (
          <>
            <span className="toolbar-filename">{fileName}</span>
            {isDirty && (
              <span className="dirty-badge" role="status" aria-label="未保存" title="有未保存的修改" />
            )}
          </>
        ) : (
          <span className="toolbar-placeholder">mdedit</span>
        )}
      </div>

      <div className="toolbar-group">
        <div className="segmented" role="group" aria-label="视图模式">
          {viewOptions.filter(item => visibleViewModes.includes(item.mode)).map(({ mode, label, shortLabel, hint, icon: Icon }) => (
            <button
              key={mode}
              type="button"
              className={`seg-btn ${viewMode === mode ? 'is-active' : ''}`}
              onClick={() => onChangeViewMode(mode)}
              aria-pressed={viewMode === mode}
              title={hint}
            >
              <Icon size={14} />
              <span>{shortLabel ?? label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={onSave}
          disabled={!canSave}
          title="保存（Ctrl/Cmd+S）"
          aria-label="保存"
        >
          <Save size={16} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onExportPdf}
          disabled={!canExportPdf}
          title="导出为 PDF"
          aria-label="导出为 PDF"
        >
          <FileDown size={15} />
        </button>

        {(updateStatus.state === 'available' ||
          updateStatus.state === 'downloading' ||
          updateStatus.state === 'downloaded') && (
          <button
            type="button"
            className="pill-btn update-pill-btn"
            onClick={onUpdateAction}
            title={
              updateStatus.state === 'available'
                ? `发现新版本 v${updateStatus.version ?? ''}，点击查看或下载`
                : updateStatus.state === 'downloading'
                  ? '正在下载新版本'
                  : '新版本已下载，点击重启安装'
            }
          >
            <ArrowDownCircle size={14} />
            <span>
              {updateStatus.state === 'available'
                ? `新版 v${updateStatus.version ?? ''}`
                : updateStatus.state === 'downloading'
                  ? `下载中 ${updateStatus.progress ?? 0}%`
                  : '重启安装新版'}
            </span>
          </button>
        )}

        <button
          type="button"
          className="icon-btn settings-btn"
          onClick={onOpenSettings}
          title="设置与检查更新"
        >
          <Settings size={15} />
          {(updateStatus.state === 'available' || updateStatus.state === 'downloaded') && (
            <span className="update-dot" aria-label="有新版本可更新" />
          )}
        </button>
      </div>
    </header>
  )
}
