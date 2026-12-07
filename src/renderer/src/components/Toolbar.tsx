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

        <button type="button" className="pill-btn" onClick={onOpenFile} title="打开 Markdown 文件">
          <FileText size={15} />
          <span>打开文件</span>
        </button>

        <button type="button" className="pill-btn" onClick={onOpenFolder} title="打开文件夹">
          <FolderOpen size={15} />
          <span>打开文件夹</span>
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
              <span className="dirty-badge" title="有未保存的修改">
                未保存
              </span>
            )}
            {filePath && <span className="toolbar-filepath">{filePath}</span>}
          </>
        ) : (
          <span className="toolbar-placeholder">mdedit · 本地 Markdown 查看与编辑器</span>
        )}
      </div>

      <div className="toolbar-group">
        <div className="segmented" role="group" aria-label="视图模式">
          <button
            type="button"
            className={`seg-btn ${viewMode === 'preview' ? 'is-active' : ''}`}
            onClick={() => onChangeViewMode('preview')}
            title="仅预览"
          >
            <Eye size={14} />
            <span>仅预览</span>
          </button>
          <button
            type="button"
            className={`seg-btn ${viewMode === 'live' ? 'is-active' : ''}`}
            onClick={() => onChangeViewMode('live')}
            title="实时编辑（所见即所得，光标处显露源码）"
          >
            <Sparkles size={14} />
            <span>实时编辑</span>
          </button>
          <button
            type="button"
            className={`seg-btn ${viewMode === 'split' ? 'is-active' : ''}`}
            onClick={() => onChangeViewMode('split')}
            title="双栏视图"
          >
            <Columns2 size={14} />
            <span>双栏</span>
          </button>
          <button
            type="button"
            className={`seg-btn ${viewMode === 'editor' ? 'is-active' : ''}`}
            onClick={() => onChangeViewMode('editor')}
            title="仅源码"
          >
            <Pencil size={14} />
            <span>源码</span>
          </button>
        </div>

        <button
          type="button"
          className={`pill-btn primary-btn ${canSave ? '' : 'is-disabled'}`}
          onClick={onSave}
          disabled={!canSave}
          title="保存 (Ctrl+S)"
        >
          <Save size={15} />
          <span>保存</span>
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
