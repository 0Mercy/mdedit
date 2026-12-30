import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import type {
  AppSettings,
  FileTreeNode,
  OpenedDocument,
  SidebarTab,
  UpdateStatus,
  ViewMode
} from '../../shared/types'
import { DiagramModal } from './components/DiagramModal'
import { FileTree } from './components/FileTree'
import { FindBar } from './components/FindBar'
import { MarkdownEditor, type EditorScrollHandle } from './components/MarkdownEditor'
import { MarkdownPreview, type PreviewScrollHandle } from './components/MarkdownPreview'
import { Modal } from './components/Modal'
import { Toolbar, viewOptions } from './components/Toolbar'
import { renderMarkdownBlocks } from './utils/markdown'
import { extractOutline } from './utils/outline'
import { viewPreferences } from '../../shared/viewPreferences'

type PendingAction =
  | { type: 'back' }
  | { type: 'open-file' }
  | { type: 'open-os-file'; filePath: string }
  | { type: 'open-folder' }
  | { type: 'open-recent-folder'; dirPath: string }
  | { type: 'open-dropped'; targetPath: string }
  | { type: 'new-file' }
  | { type: 'select-file'; filePath: string }
  | { type: 'open-link'; href: string }
  | { type: 'close-window' }
  | { type: 'install-update' }

interface ToastState {
  id: number
  kind: 'info' | 'error'
  message: string
}

export function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [sidebarWidth, setSidebarWidth] = useState(248)
  const [isSidebarResizing, setIsSidebarResizing] = useState(false)
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('files')
  const [viewMode, setViewMode] = useState<ViewMode>('preview')
  const [splitRatio, setSplitRatio] = useState(0.5)
  const [isResizing, setIsResizing] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)
  const [rootDir, setRootDir] = useState<string | null>(null)
  const [tree, setTree] = useState<FileTreeNode[]>([])

  const [activeDoc, setActiveDoc] = useState<OpenedDocument | null>(null)
  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [loadVersion, setLoadVersion] = useState(0)

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [conflictOpen, setConflictOpen] = useState(false)
  const [externalModifiedDoc, setExternalModifiedDoc] = useState<OpenedDocument | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [updateAvailablePromptOpen, setUpdateAvailablePromptOpen] = useState(false)
  const [expandedMermaid, setExpandedMermaid] = useState<string | null>(null)
  const [newFileModal, setNewFileModal] = useState<{ open: boolean; name: string }>({
    open: false,
    name: ''
  })
  const [newFolderModal, setNewFolderModal] = useState<{ open: boolean; name: string }>({
    open: false,
    name: ''
  })
  const [renameModal, setRenameModal] = useState<{
    oldPath: string
    name: string
  } | null>(null)
  const [deleteModal, setDeleteModal] = useState<{
    filePath: string
    name: string
  } | null>(null)
  const [settings, setSettings] = useState<AppSettings>({
    autoUpdateEnabled: false,
    outlineDefaultOpen: false,
    ...viewPreferences(),
    appVersion: '0.1.6',
    recentFolders: [],
    uiState: { sidebarOpen: true, sidebarWidth: 248, viewMode: 'preview', splitRatio: 0.5 }
  })
  const uiHydratedRef = useRef(false)
  const workspaceRef = useRef<HTMLDivElement | null>(null)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: 'idle' })
  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  const editorScrollHandleRef = useRef<EditorScrollHandle | null>(null)
  const previewScrollHandleRef = useRef<PreviewScrollHandle | null>(null)
  const resizingSplitRef = useRef(false)
  const suppressEditorScrollUntilRef = useRef(0)
  const suppressPreviewScrollUntilRef = useRef(0)

  const undoStackRef = useRef<string[]>([])
  const redoStackRef = useRef<string[]>([])
  const lastEditTimeRef = useRef(0)
  const contentRef = useRef(content)
  contentRef.current = content
  const savedContentRef = useRef(savedContent)
  savedContentRef.current = savedContent
  const activeDocRef = useRef(activeDoc)
  activeDocRef.current = activeDoc
  const rootDirRef = useRef(rootDir)
  rootDirRef.current = rootDir
  const backStack = useRef<{ path: string; root: string }[]>([])
  const backingUp = useRef(false)
  const lastBackInput = useRef({ native: false, time: -Infinity })

  const rememberCurrent = useCallback(() => {
    const path = activeDocRef.current?.path
    const root = rootDirRef.current
    if (!path || !root) return
    backStack.current.push({ path, root })
    if (backStack.current.length > 100) backStack.current.shift()
  }, [])

  const isDirty = activeDoc !== null && content !== savedContent

  const showToast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    const id = Date.now()
    setToast({ id, kind, message })
    toastTimerRef.current = window.setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current))
    }, kind === 'info' ? 1200 : 3200)
  }, [])

  const applyDocument = useCallback(
    (doc: OpenedDocument, fromHistory = false) => {
      if (!fromHistory && activeDocRef.current?.path !== doc.path) rememberCurrent()
      setActiveDoc(doc)
      setContent(doc.content)
      setSavedContent(doc.content)
      undoStackRef.current = []
      redoStackRef.current = []
      lastEditTimeRef.current = 0
      setLoadVersion((v) => v + 1)
      if (settings.outlineDefaultOpen) {
        setSidebarTab('outline')
      }
    },
    [settings.outlineDefaultOpen, rememberCurrent]
  )

  const updateContentWithHistory = useCallback((nextContent: string, coalesce = false) => {
    const prevContent = contentRef.current
    if (nextContent === prevContent) return

    const now = Date.now()
    const shouldCoalesce =
      coalesce &&
      undoStackRef.current.length > 0 &&
      now - lastEditTimeRef.current < 500

    if (!shouldCoalesce) {
      undoStackRef.current.push(prevContent)
      if (undoStackRef.current.length > 100) {
        undoStackRef.current.shift()
      }
    }
    lastEditTimeRef.current = now
    redoStackRef.current = []
    setContent(nextContent)
  }, [])

  const handleUndo = useCallback(() => {
    const prev = undoStackRef.current.pop()
    if (prev === undefined) return
    redoStackRef.current.push(contentRef.current)
    setContent(prev)
  }, [])

  const handleRedo = useCallback(() => {
    const next = redoStackRef.current.pop()
    if (next === undefined) return
    undoStackRef.current.push(contentRef.current)
    setContent(next)
  }, [])

  useEffect(() => {
    if (activeDoc) {
      document.title = `${isDirty ? '● ' : ''}${activeDoc.name} - mdedit`
    } else {
      document.title = 'mdedit'
    }
  }, [activeDoc, isDirty])

  const executeSave = useCallback(
    async (force = false, overrideContent?: string): Promise<boolean> => {
      if (!activeDoc) return false
      const targetContent = overrideContent ?? content
      const res = await window.api.saveFile({
        path: activeDoc.path,
        content: targetContent,
        hasBom: activeDoc.hasBom,
        lineEnding: activeDoc.lineEnding,
        expectedMtimeMs: activeDoc.mtimeMs,
        force
      })

      if (res.ok) {
        setActiveDoc((prev) =>
          prev
            ? { ...prev, mtimeMs: res.mtimeMs, size: res.size, content: targetContent }
            : null
        )
        setSavedContent(targetContent)
        setConflictOpen(false)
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

      if (action.type === 'install-update') {
        await window.api.installUpdate()
        return
      }

      if (action.type === 'back') {
        if (backingUp.current) return
        backingUp.current = true
        const original = activeDocRef.current?.path
        const before = contentRef.current
        try {
          while (backStack.current.length) {
            const entry = backStack.current.at(-1)!
            const result = await window.api.readFile(entry.path)
            const tree = result.ok && entry.root !== rootDir
              ? await window.api.readTree(entry.root) : null
            if (original !== activeDocRef.current?.path || before !== contentRef.current ||
                entry !== backStack.current.at(-1)) return
            backStack.current.pop()
            if (!result.ok || entry.path === original) continue
            if (tree) {
              setRootDir(entry.root)
              setTree(tree)
            }
            applyDocument(result.document, true)
            return
          }
          showToast('上一个文件已移动或无法读取', 'info')
        } finally {
          backingUp.current = false
        }
        return
      }

      if (action.type === 'open-file') {
        const res = await window.api.openFileDialog()
        if (!res) return
        setRootDir(res.rootDir)
        setTree(res.tree)
        void window.api.getSettings().then(setSettings)
        if (res.result.ok) {
          applyDocument(res.result.document)
        } else {
          showToast(res.result.message, 'error')
        }
        return
      }

      if (action.type === 'open-os-file') {
        const res = await window.api.openFileByPath(action.filePath)
        setRootDir(res.rootDir)
        setTree(res.tree)
        void window.api.getSettings().then(setSettings)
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
        rememberCurrent()
        setRootDir(res.rootDir)
        setTree(res.tree)
        setActiveDoc(null)
        setContent('')
        setSavedContent('')
        setLoadVersion((v) => v + 1)
        void window.api.getSettings().then(setSettings)
        return
      }

      if (action.type === 'open-recent-folder') {
        const res = await window.api.openRecentFolder(action.dirPath)
        if (!res.ok) {
          showToast(res.message, 'error')
          return
        }
        setSettings((prev) => ({ ...prev, recentFolders: res.recentFolders }))
        setRootDir(res.rootDir)
        setTree(res.tree)
        if (res.document) {
          applyDocument(res.document)
          return
        }
        rememberCurrent()
        setSidebarOpen(true)
        setSidebarTab('files')
        setActiveDoc(null)
        setContent('')
        setSavedContent('')
        setLoadVersion((v) => v + 1)
        return
      }

      if (action.type === 'open-dropped') {
        const res = await window.api.openDroppedPath(action.targetPath)
        if (!res.ok) {
          showToast(res.message, 'error')
          return
        }
        setRootDir(res.rootDir)
        setTree(res.tree)
        setSettings((prev) => ({ ...prev, recentFolders: res.recentFolders }))
        if (res.kind === 'folder') {
          rememberCurrent()
          setActiveDoc(null)
          setContent('')
          setSavedContent('')
          setLoadVersion((v) => v + 1)
        } else if (res.result.ok) {
          applyDocument(res.result.document)
        } else {
          showToast(res.result.message, 'error')
        }
        return
      }

      if (action.type === 'new-file') {
        setNewFileModal({ open: true, name: '' })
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
            void window.api.getSettings().then(setSettings)
          }
          applyDocument(res.document)
        }
      }
    },
    [activeDoc, applyDocument, rememberCurrent, rootDir, showToast]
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

  useEffect(() => {
    const back = (native: boolean) => {
      // One physical press can deliver both a mouse event and a system back command.
      const now = performance.now()
      if (lastBackInput.current.native !== native && now - lastBackInput.current.time < 250) return
      lastBackInput.current = { native, time: now }
      if (backingUp.current || !backStack.current.length || document.querySelector('[role="dialog"]')) return
      requestAction({ type: 'back' })
    }
    const sideButton = (event: MouseEvent) => {
      if (event.button !== 3) return
      event.preventDefault()
      event.stopPropagation()
      if (event.type === 'mousedown') back(false)
    }
    const unsubscribe = window.api.onNavigateBack(() => back(true))
    window.addEventListener('mousedown', sideButton, true)
    window.addEventListener('mouseup', sideButton, true)
    return () => {
      unsubscribe()
      window.removeEventListener('mousedown', sideButton, true)
      window.removeEventListener('mouseup', sideButton, true)
    }
  }, [requestAction])

  const handleRefreshTree = useCallback(async () => {
    if (!rootDir) return
    const nextTree = await window.api.readTree(rootDir)
    setTree(nextTree)
    showToast('目录已刷新', 'info')
  }, [rootDir, showToast])

  // Keyboard shortcuts: Ctrl+S / Cmd+S, and document-level Undo/Redo outside active inputs
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey
      if (!mod) return
      const key = event.key.toLowerCase()

      if (key === 's') {
        event.preventDefault()
        if (activeDoc && isDirty) {
          void executeSave(false)
        }
        return
      }

      const activeEl = document.activeElement
      const insideNativeInput =
        activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement
      const insideCodeMirror = activeEl?.closest('.cm-editor') !== null

      if (insideNativeInput || insideCodeMirror) {
        return
      }

      if (key === 'z' && !event.shiftKey) {
        event.preventDefault()
        handleUndo()
      } else if ((key === 'z' && event.shiftKey) || (event.ctrlKey && key === 'y')) {
        event.preventDefault()
        handleRedo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeDoc, executeSave, handleRedo, handleUndo, isDirty])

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

  // Settings & auto-updater subscription
  useEffect(() => {
    void window.api.getSettings().then((loaded) => {
      setSettings(loaded)
      setSidebarOpen(loaded.uiState.sidebarOpen)
      setSidebarWidth(loaded.uiState.sidebarWidth)
      setViewMode(loaded.defaultViewMode)
      setSplitRatio(loaded.uiState.splitRatio)
      if (loaded.outlineDefaultOpen) {
        setSidebarTab('outline')
      }
      uiHydratedRef.current = true
    })
    return window.api.onUpdateStatus((status) => {
      setUpdateStatus(status)
      if (status.state === 'available') {
        setUpdateAvailablePromptOpen(true)
      } else if (status.state === 'downloaded') {
        setUpdateAvailablePromptOpen(false)
        showToast(`新版本 v${status.version ?? ''} 已下载，可在右上角设置中重启安装`, 'info')
      }
    })
  }, [showToast])

  // Persist UI layout state (sidebarOpen, sidebarWidth, viewMode, splitRatio)
  useEffect(() => {
    if (!uiHydratedRef.current) return
    const timer = window.setTimeout(() => {
      void window.api.saveUiState({ sidebarOpen, sidebarWidth, viewMode, splitRatio })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [sidebarOpen, sidebarWidth, splitRatio, viewMode])

  // Open file passed from OS (file association / double-click)
  useEffect(() => {
    void window.api.consumePendingOpenFile().then((filePath) => {
      if (filePath) {
        requestAction({ type: 'open-os-file', filePath })
      }
    })
    return window.api.onOpenFileFromOs((filePath) => {
      requestAction({ type: 'open-os-file', filePath })
    })
  }, [requestAction])

  // Track the active path, including nested files and renames, without recording every save.
  useEffect(() => {
    if (!rootDir || !activeDoc?.path) return
    void window.api.rememberRecentFile(rootDir, activeDoc.path).catch(() => {
      showToast('无法记录此目录上次打开的文件', 'error')
    })
  }, [rootDir, activeDoc?.path, showToast])

  // Watch currently open file & root folder for external changes
  useEffect(() => {
    void window.api.setWatchedTargets(
      activeDoc?.path ?? null,
      activeDoc?.mtimeMs ?? null,
      rootDir
    )
  }, [activeDoc?.path, activeDoc?.mtimeMs, rootDir])

  useEffect(() => {
    const offFile = window.api.onExternalFileChanged((event) => {
      const currentDoc = activeDocRef.current
      if (!currentDoc || currentDoc.path !== event.path) return

      if (event.kind === 'deleted') {
        showToast('当前文件已在外部被删除或移动（编辑内容已保留）', 'error')
        return
      }

      const incoming = event.document
      if (incoming.content === contentRef.current) {
        setActiveDoc((prev) =>
          prev && prev.path === incoming.path
            ? { ...prev, mtimeMs: incoming.mtimeMs, size: incoming.size }
            : prev
        )
        setSavedContent(incoming.content)
        return
      }

      const currentlyDirty = contentRef.current !== savedContentRef.current
      if (!currentlyDirty) {
        undoStackRef.current.push(contentRef.current)
        if (undoStackRef.current.length > 100) undoStackRef.current.shift()
        redoStackRef.current = []
        setActiveDoc(incoming)
        setContent(incoming.content)
        setSavedContent(incoming.content)
        setExternalModifiedDoc(null)
        showToast('检测到外部修改，已自动刷新', 'info')
      } else {
        setExternalModifiedDoc(incoming)
      }
    })

    const offTree = window.api.onExternalTreeChanged((event) => {
      if (rootDirRef.current === event.rootDir) {
        setTree(event.tree)
      }
    })

    return () => {
      offFile()
      offTree()
    }
  }, [showToast])

  const handleToggleAutoUpdate = async (enabled: boolean) => {
    const updated = await window.api.setAutoUpdate(enabled)
    setSettings(updated)
  }

  const handleToggleOutlineDefault = async (enabled: boolean) => {
    const updated = await window.api.setOutlineDefaultOpen(enabled)
    setSettings(updated)
    setSidebarTab(enabled ? 'outline' : 'files')
  }

  const changeViewPreferences = async (visible: ViewMode[], preferred?: ViewMode) => {
    try {
      const updated = await window.api.setViewPreferences(visible, preferred ?? settings.defaultViewMode)
      setSettings(updated)
      if (preferred || !updated.visibleViewModes.includes(viewMode)) changeViewMode(updated.defaultViewMode)
    } catch {
      showToast('无法保存视图设置', 'error')
    }
  }

  const handleCreateNewFile = async () => {
    if (!rootDir) return
    const res = await window.api.createMarkdownFile(rootDir, newFileModal.name)
    if (!res.ok) {
      showToast(res.message, 'error')
      return
    }
    setNewFileModal({ open: false, name: '' })
    setTree(res.tree)
    setSidebarTab('files')
    applyDocument(res.document)
    showToast(`已创建 ${res.document.name}`, 'info')
  }

  const handleCreateNewFolder = async () => {
    if (!rootDir) return
    const res = await window.api.createFolder(rootDir, newFolderModal.name)
    if (!res.ok) {
      showToast(res.message, 'error')
      return
    }
    const createdName = newFolderModal.name.trim()
    setNewFolderModal({ open: false, name: '' })
    setTree(res.tree)
    showToast(`已创建文件夹“${createdName}”（在其中新建或放入 .md 文件后将显示）`, 'info')
  }

  const handleExportPdf = async () => {
    if (!activeDoc) return
    const previewEl = document.querySelector<HTMLElement>('.preview-container .markdown-body')
    const bodyHtml = previewEl
      ? previewEl.innerHTML
      : renderMarkdownBlocks(content, activeDoc.path, activeDoc.repository)
          .map((b) => `<div class="md-block">${b.html}</div>`)
          .join('\n')

    let cssText = ''
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          cssText += `${rule.cssText}\n`
        }
      } catch {
        // Ignore cross-origin stylesheets if any
      }
    }

    const defaultPdfPath = activeDoc.path.replace(/\.(md|markdown)$/i, '.pdf')
    const res = await window.api.exportPdf(bodyHtml, cssText, defaultPdfPath)
    if (res.ok) {
      showToast('已导出 PDF', 'info')
    } else if (!res.canceled && res.message) {
      showToast(res.message, 'error')
    }
  }

  const handleConfirmRename = async () => {
    if (!renameModal || !rootDir) return
    const res = await window.api.renameMarkdownFile(renameModal.oldPath, renameModal.name, rootDir)
    if (!res.ok) {
      showToast(res.message, 'error')
      return
    }
    setRenameModal(null)
    setTree(res.tree)
    for (const entry of backStack.current) {
      if (entry.path === res.oldPath) entry.path = res.newPath
    }
    if (activeDoc?.path === res.oldPath) {
      setActiveDoc((prev) =>
        prev ? { ...prev, path: res.newPath, name: res.newName } : null
      )
    }
    showToast(`已重命名为 ${res.newName}`, 'info')
  }

  const handleConfirmDelete = async () => {
    if (!deleteModal || !rootDir) return
    const res = await window.api.deleteMarkdownFile(deleteModal.filePath, rootDir)
    if (!res.ok) {
      showToast(res.message, 'error')
      return
    }
    const deletedPath = res.deletedPath
    backStack.current = backStack.current.filter(entry => entry.path !== deletedPath)
    setDeleteModal(null)
    setTree(res.tree)
    if (activeDoc?.path === deletedPath) {
      setActiveDoc(null)
      setContent('')
      setSavedContent('')
      undoStackRef.current = []
      redoStackRef.current = []
      setLoadVersion((v) => v + 1)
    }
    showToast('已移至回收站', 'info')
  }

  const outlineItems = useMemo(() => extractOutline(content), [content])

  const handleSelectOutlineLine = useCallback((line: number) => {
    suppressEditorScrollUntilRef.current = performance.now() + 150
    suppressPreviewScrollUntilRef.current = performance.now() + 150
    editorScrollHandleRef.current?.scrollToLine(line, false)
    previewScrollHandleRef.current?.scrollToLine(line, false)
  }, [])

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      if (!isDragOver) setIsDragOver(true)
    }
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setIsDragOver(false)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragOver(false)
    const file = event.dataTransfer?.files?.[0]
    if (!file) return
    const targetPath = window.api.getPathForDroppedFile(file)
    if (targetPath) {
      requestAction({ type: 'open-dropped', targetPath })
    }
  }

  const handleRemoveRecentFolder = async (dirPath: string) => {
    const recentFolders = await window.api.removeRecentFolder(dirPath)
    setSettings((prev) => ({ ...prev, recentFolders }))
  }

  const handleClearRecentFolders = async () => {
    const recentFolders = await window.api.clearRecentFolders()
    setSettings((prev) => ({ ...prev, recentFolders }))
  }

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

  const handleEditorScrollLine = useCallback(
    (line: number, atBottom: boolean) => {
      if (viewMode !== 'split' || resizingSplitRef.current) return
      if (performance.now() < suppressEditorScrollUntilRef.current) return
      const target = previewScrollHandleRef.current
      if (!target) return
      suppressPreviewScrollUntilRef.current = performance.now() + 120
      target.scrollToLine(line, atBottom)
    },
    [viewMode]
  )

  const handlePreviewScrollLine = useCallback(
    (line: number, atBottom: boolean) => {
      if (viewMode !== 'split' || resizingSplitRef.current) return
      if (performance.now() < suppressPreviewScrollUntilRef.current) return
      const target = editorScrollHandleRef.current
      if (!target) return
      suppressEditorScrollUntilRef.current = performance.now() + 120
      target.scrollToLine(line, atBottom)
    },
    [viewMode]
  )

  const handleStartResize = useCallback((event: React.MouseEvent<HTMLDivElement>, sidebar = false) => {
    if (event.button !== 0) return
    const divider = event.currentTarget
    const left = divider.previousElementSibling
    const right = divider.nextElementSibling
    if (!left || !right) return
    event.preventDefault()
    // Measure only the two panes, excluding the divider and its overlap on either side.
    const startX = event.clientX
    const startWidth = left.getBoundingClientRect().width
    const available = startWidth + right.getBoundingClientRect().width
    if (!available) return
    const setDragging = sidebar ? setIsSidebarResizing : setIsResizing
    const maxSidebar = Math.min(640, Math.max(280, (workspaceRef.current?.clientWidth ?? available) * 0.55))
    const editor = editorScrollHandleRef.current
    const preview = previewScrollHandleRef.current
    const anchor = editor && preview ? editor.getPosition() : null
    resizingSplitRef.current = !!anchor
    let moved = false
    setDragging(true)

    const onMouseMove = (moveEvent: MouseEvent) => {
      moved = true
      const width = startWidth + (moveEvent.clientX - startX)
      if (sidebar) {
        setSidebarWidth(Math.round(Math.min(maxSidebar, Math.max(180, width))))
      } else {
        setSplitRatio(Math.min(0.8, Math.max(0.2, width / available)))
      }
    }

    const stopDragging = () => {
      setDragging(false)
      resizingSplitRef.current = false
      if (moved && anchor && editor && preview) {
        // Reflow first, then correct CodeMirror's estimated heights once it measures the target.
        const restore = () => {
          if (resizingSplitRef.current || editorScrollHandleRef.current !== editor ||
              previewScrollHandleRef.current !== preview) return
          suppressEditorScrollUntilRef.current = suppressPreviewScrollUntilRef.current = performance.now() + 120
          editor.scrollToLine(anchor.line, anchor.atBottom)
          preview.scrollToLine(anchor.line, anchor.atBottom)
        }
        suppressEditorScrollUntilRef.current = suppressPreviewScrollUntilRef.current = performance.now() + 120
        requestAnimationFrame(() => {
          if (editorScrollHandleRef.current !== editor) return
          editor.remeasure()
          requestAnimationFrame(() => {
            restore()
            requestAnimationFrame(restore)
          })
        })
      }
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('blur', stopDragging)
    }
    const onMouseUp = (upEvent: MouseEvent) => {
      if (moved || upEvent.clientX !== startX) onMouseMove(upEvent)
      stopDragging()
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('blur', stopDragging)
  }, [])

  const handleAutoFitSidebar = useCallback(() => {
    const workspace = workspaceRef.current
    const sidebar = workspace?.querySelector<HTMLElement>('.sidebar')
    if (!workspace || !sidebar) return

    const sidebarRect = sidebar.getBoundingClientRect()
    const labels = sidebar.querySelectorAll<HTMLElement>(
      '.tree-label, .outline-label, .recent-name'
    )
    let neededWidth = 220

    for (const label of labels) {
      const labelLeft = label.getBoundingClientRect().left - sidebarRect.left
      const rightBuffer = label.classList.contains('tree-label') ? 56 : 32
      const candidate = Math.ceil(labelLeft + label.scrollWidth + rightBuffer)
      if (candidate > neededWidth) {
        neededWidth = candidate
      }
    }

    const maxW = Math.min(640, Math.max(280, workspace.getBoundingClientRect().width * 0.6))
    setSidebarWidth(Math.min(maxW, Math.max(200, neededWidth)))
  }, [])

  const docKey = activeDoc ? `${activeDoc.path}:${loadVersion}` : 'empty'

  const pendingPosition = useRef<{ docKey: string; line: number; atBottom: boolean } | null>(null)
  const changeViewMode = (next: ViewMode) => {
    if (next === viewMode) return
    const source = viewMode === 'preview' ? previewScrollHandleRef.current : editorScrollHandleRef.current
    const position = source?.getPosition()
    pendingPosition.current = position ? { docKey, ...position } : null
    setViewMode(next)
  }

  useEffect(() => {
    const position = pendingPosition.current
    pendingPosition.current = null
    if (!position || position.docKey !== docKey) return
    const editor = editorScrollHandleRef.current
    const preview = previewScrollHandleRef.current
    const suppressSync = () => {
      suppressEditorScrollUntilRef.current = suppressPreviewScrollUntilRef.current = performance.now() + 120
    }
    suppressSync()
    preview?.scrollToLine(position.line, position.atBottom)
    if (!editor) return

    // Wrapped lines can change height across several CodeMirror viewport measurements.
    editor.remeasure(position.line)
    const controller = new AbortController()
    const deadline = performance.now() + 350
    let frame = 0
    const stop = () => {
      cancelAnimationFrame(frame)
      controller.abort()
    }
    const restore = () => {
      if (editorScrollHandleRef.current !== editor) return stop()
      suppressSync()
      editor.scrollToLine(position.line, position.atBottom)
      if (performance.now() < deadline) frame = requestAnimationFrame(restore)
      else stop()
    }
    frame = requestAnimationFrame(restore)
    for (const event of ['wheel', 'pointerdown', 'keydown']) {
      window.addEventListener(event, stop, { passive: true, signal: controller.signal })
    }
    return stop
  }, [docKey, viewMode])

  return (
    <div
      className="app-shell"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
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
        visibleViewModes={settings.visibleViewModes}
        onChangeViewMode={changeViewMode}
        onSave={() => void executeSave(false)}
        canSave={activeDoc !== null && isDirty}
        onExportPdf={() => void handleExportPdf()}
        canExportPdf={activeDoc !== null}
        onOpenSettings={() => setSettingsOpen(true)}
        updateStatus={updateStatus}
        onUpdateAction={() => {
          if (updateStatus.state === 'downloaded') {
            requestAction({ type: 'install-update' })
          } else if (updateStatus.state === 'available') {
            setUpdateAvailablePromptOpen(true)
          } else {
            setSettingsOpen(true)
          }
        }}
      />

      <div
        ref={workspaceRef}
        className={`workspace ${isSidebarResizing ? 'is-sidebar-resizing' : ''}`}
      >
        {sidebarOpen && (
          <>
            <FileTree
              width={sidebarWidth}
              rootDir={rootDir}
              tree={tree}
              activeFilePath={activeDoc?.path ?? null}
              onSelectFile={(filePath) => requestAction({ type: 'select-file', filePath })}
              onRequestNewFile={() => requestAction({ type: 'new-file' })}
              onRequestNewFolder={() => setNewFolderModal({ open: true, name: '' })}
              onRequestRenameFile={(filePath, currentName) =>
                setRenameModal({ oldPath: filePath, name: currentName })
              }
              onRequestDeleteFile={(filePath, fileName) =>
                setDeleteModal({ filePath, name: fileName })
              }
              recentFolders={settings.recentFolders}
              onOpenRecentFolder={(dirPath) => requestAction({ type: 'open-recent-folder', dirPath })}
              onRemoveRecentFolder={(dirPath) => void handleRemoveRecentFolder(dirPath)}
              onClearRecentFolders={() => void handleClearRecentFolders()}
              sidebarTab={sidebarTab}
              onChangeSidebarTab={setSidebarTab}
              outlineItems={outlineItems}
              onSelectOutlineLine={handleSelectOutlineLine}
            />
            <div
              className="sidebar-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="调整左侧目录栏宽度"
              title="拖动调整目录栏宽度，双击自动适配最长文件名"
              onMouseDown={(event) => handleStartResize(event, true)}
              onDoubleClick={handleAutoFitSidebar}
            />
          </>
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

                {settings.recentFolders.length > 0 && (
                  <div className="empty-recent">
                    <div className="empty-recent-title">最近打开的目录</div>
                    <ul className="empty-recent-list">
                      {settings.recentFolders.slice(0, 5).map((dir) => (
                        <li key={dir}>
                          <button
                            type="button"
                            className="empty-recent-btn"
                            onClick={() =>
                              requestAction({ type: 'open-recent-folder', dirPath: dir })
                            }
                            title={dir}
                          >
                            <span className="empty-recent-name">
                              {dir.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? dir}
                            </span>
                            <span className="empty-recent-path">{dir}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className={`panes panes-${viewMode} ${isResizing ? 'is-resizing' : ''}`}>
              {(viewMode === 'split' || viewMode === 'editor' || viewMode === 'live') && (
                <section
                  className="pane pane-editor"
                  aria-label={viewMode === 'live' ? '实时编辑' : '源码编辑'}
                  style={
                    viewMode === 'split' ? { flexGrow: splitRatio } : undefined
                  }
                >
                  <MarkdownEditor
                    docKey={docKey}
                    filePath={activeDoc.path}
                    repository={activeDoc.repository}
                    value={content}
                    liveMode={viewMode === 'live'}
                    onChange={(next) => updateContentWithHistory(next, true)}
                    onNotify={(msg) => showToast(msg, 'error')}
                    onOpenLink={(href) => {
                      if (/^(https?:|mailto:)/i.test(href)) {
                        void window.api.openExternalUrl(href)
                      } else if (!href.startsWith('#')) {
                        requestAction({ type: 'open-link', href })
                      }
                    }}
                    onExpandMermaid={(source) => setExpandedMermaid(source)}
                    scrollHandleRef={editorScrollHandleRef}
                    onScrollLine={handleEditorScrollLine}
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
                <section
                  className="pane pane-preview"
                  aria-label={viewMode === 'preview' ? '仅预览' : '实时预览'}
                  style={viewMode === 'split' ? { flexGrow: 1 - splitRatio } : undefined}
                >
                  <MarkdownPreview
                    docKey={docKey}
                    content={content}
                    filePath={activeDoc.path}
                    repository={activeDoc.repository}
                    onChangeContent={viewMode === 'split' ? (next) => updateContentWithHistory(next, false) : undefined}
                    onSaveContent={viewMode === 'split' ? (nextContent) => {
                      updateContentWithHistory(nextContent, false)
                      void executeSave(false, nextContent)
                    } : undefined}
                    onOpenRelativeLink={(href) => requestAction({ type: 'open-link', href })}
                    onExpandMermaid={(source) => setExpandedMermaid(source)}
                    onNotify={(msg) => showToast(msg, 'error')}
                    scrollHandleRef={previewScrollHandleRef}
                    onScrollLine={handlePreviewScrollLine}
                  />
                </section>
              )}
              <FindBar key={docKey} mode={viewMode} content={content} editor={editorScrollHandleRef} />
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

      {externalModifiedDoc && (
        <Modal
          title="检测到文件在外部被修改"
          description={`“${externalModifiedDoc.name}”在磁盘上的内容已变更，且你当前有未保存的编辑。是否重新加载磁盘最新版本？`}
        >
          <button
            type="button"
            className="pill-btn"
            onClick={() => setExternalModifiedDoc(null)}
          >
            保留当前编辑
          </button>
          <button
            type="button"
            className="pill-btn primary-btn"
            onClick={() => {
              const nextDoc = externalModifiedDoc
              setExternalModifiedDoc(null)
              applyDocument(nextDoc)
              showToast('已重新加载磁盘最新版本', 'info')
            }}
          >
            重新加载最新版本
          </button>
        </Modal>
      )}

      {settingsOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="settings-title">
          <div className="modal-card">
            <h2 id="settings-title" className="modal-title">
              设置与更新
            </h2>
            <p className="modal-desc">当前版本：v{settings.appVersion}</p>

            <label className="setting-row">
              <div className="setting-info">
                <span className="setting-label">启动时自动检查更新</span>
                <span className="setting-hint">启动应用时从 GitHub Releases 检查新版本并提示</span>
              </div>
              <input
                type="checkbox"
                className="toggle-input"
                checked={settings.autoUpdateEnabled}
                onChange={(e) => void handleToggleAutoUpdate(e.target.checked)}
              />
            </label>

            <label className="setting-row">
              <div className="setting-info">
                <span className="setting-label">默认开启文档大纲</span>
                <span className="setting-hint">启动或打开文档时自动切换左侧栏到大纲视图</span>
              </div>
              <input
                type="checkbox"
                className="toggle-input"
                checked={settings.outlineDefaultOpen}
                onChange={(e) => void handleToggleOutlineDefault(e.target.checked)}
              />
            </label>

            <fieldset className="view-mode-settings">
              <legend className="setting-label">视图设置</legend>
              <div className="view-mode-grid setting-hint">
                <span>至少保留一个视图</span>
                <span>顶部显示</span>
                <span>默认打开</span>
              </div>
              <div className="view-mode-options">
                {viewOptions.map(({ mode, label, hint }) => {
                  const visible = settings.visibleViewModes
                  const checked = visible.includes(mode)
                  return (
                    <div key={mode} className="view-mode-grid view-mode-option">
                      <label className="setting-info" htmlFor={`show-${mode}`}>
                        <span className="setting-label">{label}</span>
                        <span className="setting-hint">{hint}</span>
                      </label>
                      <input
                        id={`show-${mode}`}
                        type="checkbox"
                        className="toggle-input"
                        aria-label={`顶部显示${label}`}
                        checked={checked}
                        disabled={checked && visible.length === 1}
                        onChange={() => void changeViewPreferences(
                          checked ? visible.filter(item => item !== mode) : [...visible, mode]
                        )}
                      />
                      <input
                        type="radio"
                        name="default-view-mode"
                        aria-label={`默认打开${label}`}
                        disabled={!checked}
                        checked={settings.defaultViewMode === mode}
                        onChange={() => void changeViewPreferences(visible, mode)}
                      />
                    </div>
                  )
                })}
              </div>
            </fieldset>

            {updateStatus.message && (
              <div className={`update-status update-${updateStatus.state}`}>
                {updateStatus.message}
              </div>
            )}

            <div className="modal-actions">
              <button type="button" className="pill-btn" onClick={() => setSettingsOpen(false)}>
                关闭
              </button>
              {updateStatus.state === 'downloaded' ? (
                <button
                  type="button"
                  className="pill-btn primary-btn"
                  onClick={() => {
                    setSettingsOpen(false)
                    requestAction({ type: 'install-update' })
                  }}
                >
                  立即重启安装
                </button>
              ) : updateStatus.state === 'available' ? (
                <button
                  type="button"
                  className="pill-btn primary-btn"
                  onClick={() => void window.api.downloadUpdate()}
                >
                  立即下载新版本
                </button>
              ) : (
                <button
                  type="button"
                  className="pill-btn primary-btn"
                  disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
                  onClick={() => void window.api.checkForUpdates()}
                >
                  {updateStatus.state === 'checking'
                    ? '检查中…'
                    : updateStatus.state === 'downloading'
                      ? `下载中 ${updateStatus.progress ?? 0}%`
                      : '立即检查更新'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {newFileModal.open && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h2 className="modal-title">新建 Markdown 文件</h2>
            <p className="modal-desc">将在当前根目录创建（未填写扩展名时自动补全 .md）。</p>
            <input
              type="text"
              className="modal-input"
              placeholder="例如：读书笔记.md"
              autoFocus
              value={newFileModal.name}
              onChange={(e) => setNewFileModal({ open: true, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateNewFile()
                if (e.key === 'Escape') setNewFileModal({ open: false, name: '' })
              }}
            />
            <div className="modal-actions">
              <button
                type="button"
                className="pill-btn"
                onClick={() => setNewFileModal({ open: false, name: '' })}
              >
                取消
              </button>
              <button
                type="button"
                className="pill-btn primary-btn"
                onClick={() => void handleCreateNewFile()}
              >
                创建
              </button>
            </div>
          </div>
        </div>
      )}

      {newFolderModal.open && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h2 className="modal-title">新建文件夹</h2>
            <p className="modal-desc">将在当前根目录创建子文件夹。</p>
            <input
              type="text"
              className="modal-input"
              placeholder="例如：章节笔记"
              autoFocus
              value={newFolderModal.name}
              onChange={(e) => setNewFolderModal({ open: true, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateNewFolder()
                if (e.key === 'Escape') setNewFolderModal({ open: false, name: '' })
              }}
            />
            <div className="modal-actions">
              <button
                type="button"
                className="pill-btn"
                onClick={() => setNewFolderModal({ open: false, name: '' })}
              >
                取消
              </button>
              <button
                type="button"
                className="pill-btn primary-btn"
                onClick={() => void handleCreateNewFolder()}
              >
                创建
              </button>
            </div>
          </div>
        </div>
      )}

      {renameModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h2 className="modal-title">重命名文件</h2>
            <p className="modal-desc">请输入新的文件名：</p>
            <input
              type="text"
              className="modal-input"
              autoFocus
              value={renameModal.name}
              onChange={(e) => setRenameModal({ ...renameModal, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleConfirmRename()
                if (e.key === 'Escape') setRenameModal(null)
              }}
            />
            <div className="modal-actions">
              <button type="button" className="pill-btn" onClick={() => setRenameModal(null)}>
                取消
              </button>
              <button
                type="button"
                className="pill-btn primary-btn"
                onClick={() => void handleConfirmRename()}
              >
                确定
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteModal && (
        <Modal
          title="删除文件"
          description={`确定要将“${deleteModal.name}”移至回收站吗？`}
        >
          <button type="button" className="pill-btn" onClick={() => setDeleteModal(null)}>
            取消
          </button>
          <button
            type="button"
            className="pill-btn danger-btn"
            onClick={() => void handleConfirmDelete()}
          >
            移至回收站
          </button>
        </Modal>
      )}

      {updateAvailablePromptOpen && updateStatus.state === 'available' && !settingsOpen && (
        <Modal
          title={`发现新版本 v${updateStatus.version ?? ''}`}
          description="检测到 GitHub Releases 有新版本可用，是否立即下载更新包？"
        >
          <button
            type="button"
            className="pill-btn"
            onClick={() => setUpdateAvailablePromptOpen(false)}
          >
            稍后
          </button>
          <button
            type="button"
            className="pill-btn primary-btn"
            onClick={() => {
              setUpdateAvailablePromptOpen(false)
              setSettingsOpen(true)
              void window.api.downloadUpdate()
            }}
          >
            立即下载
          </button>
        </Modal>
      )}

      {expandedMermaid !== null && (
        <DiagramModal source={expandedMermaid} onClose={() => setExpandedMermaid(null)} />
      )}

      {isDragOver && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-card">松开鼠标打开 Markdown 文件或文件夹</div>
        </div>
      )}
    </div>
  )
}
