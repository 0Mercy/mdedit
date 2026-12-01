import { useCallback, useEffect, useRef, useState } from 'react'
import type { FileTreeNode, OpenedDocument, ViewMode } from '../../shared/types'
import { FileTree } from './components/FileTree'
import { MarkdownEditor } from './components/MarkdownEditor'
import { MarkdownPreview } from './components/MarkdownPreview'
import { Modal } from './components/Modal'
import { Toolbar } from './components/Toolbar'

type PendingAction =
  | { type: 'open-file' }
  | { type: 'open-folder' }
  | { type: 'select-file'; filePath: string }
  | { type: 'open-link'; href: string }
  | { type: 'close-window' }

interface ToastState {
  id: number
  kind: 'info' | 'error'
  message: string
}

export function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [viewMode, setViewMode] = useState<ViewMode>('split')
  const [splitRatio, setSplitRatio] = useState(0.5)
  const [isResizing, setIsResizing] = useState(false)
  const [rootDir, setRootDir] = useState<string | null>(null)
  const [tree, setTree] = useState<FileTreeNode[]>([])

  const [activeDoc, setActiveDoc] = useState<OpenedDocument | null>(null)
  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [loadVersion, setLoadVersion] = useState(0)

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [conflictOpen, setConflictOpen] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  const panesRef = useRef<HTMLDivElement | null>(null)
  const editorScrollerRef = useRef<HTMLElement | null>(null)
  const previewScrollerRef = useRef<HTMLElement | null>(null)
  const suppressEditorScrollUntilRef = useRef(0)
  const suppressPreviewScrollUntilRef = useRef(0)

  const isDirty = activeDoc !== null && content !== savedContent

  const showToast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    const id = Date.now()
    setToast({ id, kind, message })
    toastTimerRef.current = window.setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current))
    }, 3200)
  }, [])

  const applyDocument = useCallback((doc: OpenedDocument) => {
    setActiveDoc(doc)
    setContent(doc.content)
    setSavedContent(doc.content)
    setLoadVersion((v) => v + 1)
  }, [])

  useEffect(() => {
    if (activeDoc) {
      document.title = `${isDirty ? '● ' : ''}${activeDoc.name} - mdedit`
    } else {
      document.title = 'mdedit'
    }
  }, [activeDoc, isDirty])

  const executeSave = useCallback(
    async (force = false): Promise<boolean> => {
      if (!activeDoc) return false
      const res = await window.api.saveFile({
        path: activeDoc.path,
        content,
        hasBom: activeDoc.hasBom,
        lineEnding: activeDoc.lineEnding,
        expectedMtimeMs: activeDoc.mtimeMs,
        force
      })

      if (res.ok) {
        setActiveDoc((prev) =>
          prev ? { ...prev, mtimeMs: res.mtimeMs, size: res.size, content } : null
        )
        setSavedContent(content)
        setConflictOpen(false)
        showToast('已保存', 'info')
        return true
      }

      if (res.reason === 'conflict') {
        setConflictOpen(true)
        return false
      }

      showToast(res.message, 'error')
      return false
    },
    [activeDoc, content, showToast]
  )

  const runActionNow = useCallback(
    async (action: PendingAction) => {
      if (action.type === 'close-window') {
        window.api.confirmCloseResponse(true)
        return
      }

      if (action.type === 'open-file') {
        const res = await window.api.openFileDialog()
        if (!res) return
        setRootDir(res.rootDir)
        setTree(res.tree)
        if (res.result.ok) {
          applyDocument(res.result.document)
        } else {
          showToast(res.result.message, 'error')
        }
        return
      }

      if (action.type === 'open-folder') {
        const res = await window.api.openFolderDialog()
        if (!res) return
        setRootDir(res.rootDir)
        setTree(res.tree)
        setActiveDoc(null)
        setContent('')
        setSavedContent('')
        setLoadVersion((v) => v + 1)
        return
      }

      if (action.type === 'select-file') {
        const res = await window.api.readFile(action.filePath)
        if (res.ok) {
          applyDocument(res.document)
        } else {
          showToast(res.message, 'error')
        }
        return
      }

      if (action.type === 'open-link') {
        if (!activeDoc) return
        const res = await window.api.openRelativeLink(activeDoc.path, action.href, rootDir)
        if (!res.ok) {
          showToast(res.message, 'error')
          return
        }
        if (res.kind === 'markdown') {
          if (res.rootDir && res.tree) {
            setRootDir(res.rootDir)
            setTree(res.tree)
          }
          applyDocument(res.document)
        }
      }
    },
    [activeDoc, applyDocument, rootDir, showToast]
  )

  const requestAction = useCallback(
    (action: PendingAction) => {
      if (action.type === 'select-file' && activeDoc?.path === action.filePath) {
        return
      }
      if (isDirty) {
        setPendingAction(action)
        return
      }
      void runActionNow(action)
    },
    [activeDoc?.path, isDirty, runActionNow]
  )

  const handleRefreshTree = useCallback(async () => {
    if (!rootDir) return
    const nextTree = await window.api.readTree(rootDir)
    setTree(nextTree)
    showToast('目录已刷新', 'info')
  }, [rootDir, showToast])

  // Keyboard shortcut: Ctrl+S / Cmd+S
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (activeDoc && isDirty) {
          void executeSave(false)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeDoc, executeSave, isDirty])

  // Window close interception
  useEffect(() => {
    return window.api.onCloseRequested(() => {
      if (isDirty) {
        setPendingAction({ type: 'close-window' })
      } else {
        window.api.confirmCloseResponse(true)
      }
    })
  }, [isDirty])

  const handleUnsavedSave = async () => {
    const action = pendingAction
    const ok = await executeSave(false)
    if (ok && action) {
      setPendingAction(null)
      await runActionNow(action)
    } else if (!ok) {
      setPendingAction(null)
    }
  }

  const handleUnsavedDiscard = async () => {
    const action = pendingAction
    setPendingAction(null)
    if (action) {
      await runActionNow(action)
    }
  }

  const handleReloadFromDisk = async () => {
    if (!activeDoc) return
    const res = await window.api.readFile(activeDoc.path)
    setConflictOpen(false)
    if (res.ok) {
      applyDocument(res.document)
      showToast('已重新加载磁盘版本', 'info')
    } else {
      showToast(res.message, 'error')
    }
  }

  const handleForceOverwrite = async () => {
    await executeSave(true)
  }

  const handleEditorScrollRatio = useCallback(
    (ratio: number) => {
      if (viewMode !== 'split') return
      if (performance.now() < suppressEditorScrollUntilRef.current) return
      const target = previewScrollerRef.current
      if (!target) return
      const maxScroll = target.scrollHeight - target.clientHeight
      suppressPreviewScrollUntilRef.current = performance.now() + 120
      target.scrollTop = ratio * Math.max(0, maxScroll)
    },
    [viewMode]
  )

  const handlePreviewScrollRatio = useCallback(
    (ratio: number) => {
      if (viewMode !== 'split') return
      if (performance.now() < suppressPreviewScrollUntilRef.current) return
      const target = editorScrollerRef.current
      if (!target) return
      const maxScroll = target.scrollHeight - target.clientHeight
      suppressEditorScrollUntilRef.current = performance.now() + 120
      target.scrollTop = ratio * Math.max(0, maxScroll)
    },
    [viewMode]
  )

  const handleStartResize = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    setIsResizing(true)

    const onMouseMove = (moveEvent: MouseEvent) => {
      const container = panesRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0) return
      const rawRatio = (moveEvent.clientX - rect.left) / rect.width
      const clamped = Math.min(0.8, Math.max(0.2, rawRatio))
      setSplitRatio(clamped)
    }

    const onMouseUp = () => {
      setIsResizing(false)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
  }, [])

  const docKey = activeDoc ? `${activeDoc.path}:${loadVersion}` : 'empty'

  return (
    <div className="app-shell">
      <Toolbar
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onOpenFile={() => requestAction({ type: 'open-file' })}
        onOpenFolder={() => requestAction({ type: 'open-folder' })}
        onRefreshTree={() => void handleRefreshTree()}
        hasRootDir={rootDir !== null}
        fileName={activeDoc?.name ?? null}
        filePath={activeDoc?.path ?? null}
        isDirty={isDirty}
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        onSave={() => void executeSave(false)}
        canSave={activeDoc !== null && isDirty}
      />

      <div className="workspace">
        {sidebarOpen && (
          <FileTree
            rootDir={rootDir}
            tree={tree}
            activeFilePath={activeDoc?.path ?? null}
            onSelectFile={(filePath) => requestAction({ type: 'select-file', filePath })}
          />
        )}

        <main className="content-area">
          {!activeDoc ? (
            <div className="empty-state">
              <div className="empty-card">
                <h1>mdedit</h1>
                <p>简洁轻量的本地 Markdown 查看与编辑器</p>
                <div className="empty-actions">
                  <button
                    type="button"
                    className="pill-btn primary-btn"
                    onClick={() => requestAction({ type: 'open-file' })}
                  >
                    打开文件
                  </button>
                  <button
                    type="button"
                    className="pill-btn"
                    onClick={() => requestAction({ type: 'open-folder' })}
                  >
                    打开文件夹
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div ref={panesRef} className={`panes panes-${viewMode} ${isResizing ? 'is-resizing' : ''}`}>
              {(viewMode === 'split' || viewMode === 'editor') && (
                <section
                  className="pane pane-editor"
                  aria-label="源码编辑"
                  style={
                    viewMode === 'split' ? { flex: `0 0 ${splitRatio * 100}%` } : undefined
                  }
                >
                  <MarkdownEditor
                    docKey={docKey}
                    value={content}
                    onChange={setContent}
                    scrollerRef={editorScrollerRef}
                    onScrollRatio={handleEditorScrollRatio}
                  />
                </section>
              )}

              {viewMode === 'split' && (
                <div
                  className="pane-resizer"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="调整左右栏宽度"
                  title="拖动调整左右栏比例，双击恢复 1:1"
                  onMouseDown={handleStartResize}
                  onDoubleClick={() => setSplitRatio(0.5)}
                />
              )}

              {(viewMode === 'split' || viewMode === 'preview') && (
                <section className="pane pane-preview" aria-label="实时预览">
                  <MarkdownPreview
                    content={content}
                    filePath={activeDoc.path}
                    onOpenRelativeLink={(href) => requestAction({ type: 'open-link', href })}
                    onNotify={(msg) => showToast(msg, 'error')}
                    scrollerRef={previewScrollerRef}
                    onScrollRatio={handlePreviewScrollRatio}
                  />
                </section>
              )}
            </div>
          )}
        </main>
      </div>

      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status">
          {toast.message}
        </div>
      )}

      {pendingAction && (
        <Modal
          title="当前文档有未保存的修改"
          description={`是否在继续操作前保存对“${activeDoc?.name ?? ''}”的修改？`}
        >
          <button type="button" className="pill-btn" onClick={() => setPendingAction(null)}>
            取消
          </button>
          <button type="button" className="pill-btn danger-btn" onClick={() => void handleUnsavedDiscard()}>
            放弃修改
          </button>
          <button type="button" className="pill-btn primary-btn" onClick={() => void handleUnsavedSave()}>
            保存并继续
          </button>
        </Modal>
      )}

      {conflictOpen && (
        <Modal
          title="检测到外部修改冲突"
          description="该文件在磁盘上已被其他程序修改。你可以重新加载磁盘版本（将丢弃当前未保存的编辑），或覆盖保存当前内容。"
        >
          <button type="button" className="pill-btn" onClick={() => setConflictOpen(false)}>
            取消
          </button>
          <button type="button" className="pill-btn" onClick={() => void handleReloadFromDisk()}>
            重新加载
          </button>
          <button type="button" className="pill-btn danger-btn" onClick={() => void handleForceOverwrite()}>
            覆盖保存
          </button>
        </Modal>
      )}
    </div>
  )
}
