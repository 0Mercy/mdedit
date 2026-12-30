import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view'
import { GFM } from '@lezer/markdown'
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { jumpToAnchor, livePreviewContextFacet, livePreviewField } from '../editor/livePreview'
import {
  filterSlashCommands,
  handleSmartEnter,
  indentListCommand,
  insertMarkdownLink,
  setHeadingLevel,
  toggleInlineWrap,
  toggleTaskOnCurrentLine,
  type SlashCommand
} from '../editor/markdownCommands'

export interface EditorScrollHandle {
  view: EditorView
  scrollToLine: (line: number, atBottom: boolean) => void
  getPosition: () => { line: number; atBottom: boolean }
  remeasure: (targetLine?: number) => void
}

interface MarkdownEditorProps {
  docKey: string
  repository?: string
  filePath?: string | null
  value: string
  liveMode?: boolean
  onChange: (nextValue: string) => void
  onNotify?: (message: string) => void
  onOpenLink?: (href: string) => void
  onExpandMermaid?: (source: string) => void
  scrollHandleRef?: MutableRefObject<EditorScrollHandle | null>
  onScrollLine?: (line: number, atBottom: boolean) => void
}

interface SlashMenuState {
  from: number
  query: string
  left: number
  top: number
  selectedIndex: number
}

interface SelectionToolbarState {
  left: number
  top: number
}

const baseEditorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--reading-color)',
    fontSize: '14px'
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily:
      '"JetBrains Mono", "Cascadia Mono", "Consolas", "SFMono-Regular", Menlo, Monaco, monospace',
    lineHeight: '1.65',
    padding: '16px 0'
  },
  '.cm-content': {
    padding: '0 20px',
    caretColor: 'var(--reading-color)'
  },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-muted)',
    border: 'none',
    paddingLeft: '8px'
  },
  '.cm-activeLine': {
    backgroundColor: 'var(--bg-subtle)'
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: 'var(--accent)'
  },
  '&.cm-focused': {
    outline: 'none'
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: '#dceafe !important'
  }
})

const liveEditorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--reading-color)',
    fontSize: 'var(--reading-size)'
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif',
    lineHeight: 'var(--reading-leading)',
    padding: '24px 0 64px'
  },
  '.cm-content': {
    maxWidth: 'calc(var(--reading-width) + 2 * var(--reading-gutter))',
    margin: '0 auto',
    padding: '0 var(--reading-gutter)',
    caretColor: 'var(--reading-color)'
  },
  '.cm-line': {
    paddingInline: '0'
  },
  '&.cm-focused': {
    outline: 'none'
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: '#dceafe !important'
  }
})

function detectSlashTrigger(state: EditorState): { from: number; query: string } | null {
  const sel = state.selection.main
  if (!sel.empty) return null
  const line = state.doc.lineAt(sel.head)
  const before = state.doc.sliceString(line.from, sel.head)
  const match = before.match(/(?:^|\s)\/([^\s/]*)$/)
  if (!match) return null
  const slashIndex = before.lastIndexOf('/')
  return {
    from: line.from + slashIndex,
    query: match[1] ?? ''
  }
}

export function MarkdownEditor({
  docKey,
  repository,
  filePath,
  value,
  liveMode = false,
  onChange,
  onNotify,
  onOpenLink,
  onExpandMermaid,
  scrollHandleRef,
  onScrollLine
}: MarkdownEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)

  const onChangeRef = useRef(onChange)
  const onNotifyRef = useRef(onNotify)
  const onOpenLinkRef = useRef(onOpenLink)
  const onExpandMermaidRef = useRef(onExpandMermaid)
  const filePathRef = useRef(filePath)
  const liveModeRef = useRef(liveMode)
  const onScrollLineRef = useRef(onScrollLine)
  const latestValueRef = useRef(value)

  onChangeRef.current = onChange
  onNotifyRef.current = onNotify
  onOpenLinkRef.current = (href) => {
    if (href.startsWith('#') && viewRef.current) {
      if (!jumpToAnchor(viewRef.current, href)) onNotifyRef.current?.('未找到锚点 ' + href)
    } else onOpenLink?.(href)
  }
  onExpandMermaidRef.current = onExpandMermaid
  filePathRef.current = filePath
  liveModeRef.current = liveMode
  onScrollLineRef.current = onScrollLine
  latestValueRef.current = value

  const liveContextCompartment = useMemo(() => new Compartment(), [])
  const themeCompartment = useMemo(() => new Compartment(), [])
  const gutterCompartment = useMemo(() => new Compartment(), [])

  const [slashMenu, setSlashMenu] = useState<SlashMenuState | null>(null)
  const slashMenuRef = useRef<SlashMenuState | null>(null)
  slashMenuRef.current = slashMenu

  const [selectionToolbar, setSelectionToolbar] = useState<SelectionToolbarState | null>(null)

  const slashItems = useMemo(
    () => (slashMenu ? filterSlashCommands(slashMenu.query) : []),
    [slashMenu]
  )
  const slashItemsRef = useRef<SlashCommand[]>([])
  slashItemsRef.current = slashItems

  const applySlashCommand = (cmd: SlashCommand) => {
    const view = viewRef.current
    const menu = slashMenuRef.current
    if (!view || !menu) return
    const head = view.state.selection.main.head
    view.dispatch({
      changes: { from: menu.from, to: head, insert: cmd.snippet },
      selection: { anchor: menu.from + cmd.cursorOffset }
    })
    setSlashMenu(null)
    view.focus()
  }

  const updateFloatingWidgets = (view: EditorView) => {
    if (!liveModeRef.current || !view.hasFocus) {
      setSlashMenu(null)
      setSelectionToolbar(null)
      return
    }

    const hostRect = containerRef.current?.getBoundingClientRect()
    if (!hostRect) return

    // Slash menu detection
    const trigger = detectSlashTrigger(view.state)
    if (trigger) {
      const coords = view.coordsAtPos(view.state.selection.main.head)
      if (coords) {
        const left = Math.min(Math.max(12, coords.left - hostRect.left), Math.max(12, hostRect.width - 250))
        const top = Math.min(coords.bottom - hostRect.top + 6, Math.max(12, hostRect.height - 280))
        setSlashMenu((prev) => ({
          from: trigger.from,
          query: trigger.query,
          left,
          top,
          selectedIndex: prev && prev.from === trigger.from ? prev.selectedIndex : 0
        }))
        setSelectionToolbar(null)
        return
      }
    }
    setSlashMenu(null)

    // Selection formatting toolbar
    const sel = view.state.selection.main
    if (!sel.empty && sel.to - sel.from >= 1 && sel.to - sel.from <= 2000) {
      const coords = view.coordsAtPos(sel.from)
      if (coords) {
        const left = Math.min(
          Math.max(12, coords.left - hostRect.left),
          Math.max(12, hostRect.width - 330)
        )
        const top = Math.max(8, coords.top - hostRect.top - 42)
        setSelectionToolbar({ left, top })
        return
      }
    }
    setSelectionToolbar(null)
  }

  useEffect(() => {
    if (!containerRef.current) return

    const markdownFormattingKeymap = Prec.highest(
      keymap.of([
        {
          key: 'ArrowDown',
          run: () => {
            const menu = slashMenuRef.current
            const items = slashItemsRef.current
            if (!menu || items.length === 0) return false
            setSlashMenu({ ...menu, selectedIndex: (menu.selectedIndex + 1) % items.length })
            return true
          }
        },
        {
          key: 'ArrowUp',
          run: () => {
            const menu = slashMenuRef.current
            const items = slashItemsRef.current
            if (!menu || items.length === 0) return false
            setSlashMenu({
              ...menu,
              selectedIndex: (menu.selectedIndex - 1 + items.length) % items.length
            })
            return true
          }
        },
        {
          key: 'Enter',
          run: (view) => {
            const menu = slashMenuRef.current
            const items = slashItemsRef.current
            if (menu && items.length > 0) {
              const chosen = items[Math.min(menu.selectedIndex, items.length - 1)]
              if (chosen) {
                const head = view.state.selection.main.head
                view.dispatch({
                  changes: { from: menu.from, to: head, insert: chosen.snippet },
                  selection: { anchor: menu.from + chosen.cursorOffset }
                })
                setSlashMenu(null)
                return true
              }
            }
            return handleSmartEnter(view)
          }
        },
        {
          key: 'Escape',
          run: () => {
            if (slashMenuRef.current) {
              setSlashMenu(null)
              return true
            }
            return false
          }
        },
        { key: 'Tab', run: indentListCommand(false) },
        { key: 'Shift-Tab', run: indentListCommand(true) },
        { key: 'Mod-b', run: (v) => toggleInlineWrap(v, '**') },
        { key: 'Mod-i', run: (v) => toggleInlineWrap(v, '*') },
        { key: 'Mod-e', run: (v) => toggleInlineWrap(v, '`') },
        { key: 'Mod-Shift-x', run: (v) => toggleInlineWrap(v, '~~') },
        { key: 'Mod-k', run: insertMarkdownLink },
        { key: 'Mod-1', run: (v) => setHeadingLevel(v, 1) },
        { key: 'Mod-2', run: (v) => setHeadingLevel(v, 2) },
        { key: 'Mod-3', run: (v) => setHeadingLevel(v, 3) },
        { key: 'Mod-0', run: (v) => setHeadingLevel(v, 0) },
        { key: 'Mod-Enter', run: toggleTaskOnCurrentLine }
      ])
    )

    let selectingWithMouse = false
    let floatingFrame = 0
    const scheduleFloatingWidgets = (view: EditorView) => {
      cancelAnimationFrame(floatingFrame)
      if (!selectingWithMouse) {
        floatingFrame = requestAnimationFrame(() => updateFloatingWidgets(view))
      }
    }

    const state = EditorState.create({
      doc: latestValueRef.current,
      extensions: [
        gutterCompartment.of(liveModeRef.current ? drawSelection() : [lineNumbers(), highlightActiveLine()]),
        highlightSelectionMatches(),
        // Keep CodeMirror's viewport match decorations. FindBar owns the visible controls.
        search({ createPanel: () => ({ dom: Object.assign(document.createElement('div'), { hidden: true }) }) }),
        history(),
        markdownFormattingKeymap,
        keymap.of([...defaultKeymap, ...historyKeymap,
          ...searchKeymap.filter(binding => ['Mod-d', 'Mod-Shift-l', 'Mod-Alt-g'].includes(binding.key ?? '')),
          indentWithTab]),
        markdown({ extensions: GFM }),
        EditorView.lineWrapping,
        themeCompartment.of(liveModeRef.current ? liveEditorTheme : baseEditorTheme),
        liveContextCompartment.of([]),
        livePreviewField,
        EditorView.domEventHandlers({
          click(event, editorView) {
            // Wait until mouseup so dragging across a link still selects text.
            if (!liveModeRef.current || event.button !== 0 || event.metaKey || event.ctrlKey ||
                event.shiftKey || event.altKey || !editorView.state.selection.main.empty) return false
            const link = (event.target as Element | null)?.closest<HTMLElement>('.cm-live-link[data-href]')
            const href = link?.dataset.href
            if (!href?.startsWith('#')) return false
            event.preventDefault()
            onOpenLinkRef.current?.(href)
            return true
          },
          mousedown(event) {
            if (!liveModeRef.current) return false
            if (!(event.metaKey || event.ctrlKey)) return false
            const target = event.target as HTMLElement | null
            const linkEl = target?.closest<HTMLElement>('.cm-live-link[data-href]')
            const href = linkEl?.dataset.href
            if (href && onOpenLinkRef.current) {
              event.preventDefault()
              onOpenLinkRef.current(href)
              return true
            }
            return false
          },
          paste(event, editorView) {
            const items = event.clipboardData?.items
            if (!items) return false
            for (const item of Array.from(items)) {
              if (!item.type.startsWith('image/')) continue
              const activePath = filePathRef.current
              if (!activePath) return false
              const file = item.getAsFile()
              if (!file) continue

              event.preventDefault()
              const ext = item.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
              void file.arrayBuffer().then(async (buf) => {
                const bytes = new Uint8Array(buf)
                let binary = ''
                const chunkSize = 0x8000
                for (let i = 0; i < bytes.length; i += chunkSize) {
                  binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
                }
                const base64 = btoa(binary)
                const res = await window.api.saveClipboardImage(activePath, base64, ext)
                if (!res.ok) {
                  onNotifyRef.current?.(res.message)
                  return
                }
                const insertText = `![image](${res.relativePath})`
                const { from, to } = editorView.state.selection.main
                editorView.dispatch({
                  changes: { from, to, insert: insertText },
                  selection: { anchor: from + insertText.length }
                })
              })
              return true
            }
            return false
          }
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString())
          }
          if (update.docChanged || update.selectionSet || update.focusChanged) {
            scheduleFloatingWidgets(update.view)
          }
        })
      ]
    })

    const view = new EditorView({
      state,
      parent: containerRef.current
    })

    viewRef.current = view
    const scroller = view.scrollDOM
    const beginMouseSelection = (event: MouseEvent) => {
      if (event.button !== 0 || !liveModeRef.current) return
      selectingWithMouse = true
      cancelAnimationFrame(floatingFrame)
      setSelectionToolbar(null)
    }
    const endMouseSelection = () => {
      if (!selectingWithMouse) return
      selectingWithMouse = false
      scheduleFloatingWidgets(view)
    }
    view.contentDOM.addEventListener('mousedown', beginMouseSelection)
    window.addEventListener('mouseup', endMouseSelection)
    window.addEventListener('blur', endMouseSelection)

    const getPosition = () => {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight
      if (maxScroll <= 0 || scroller.scrollTop <= 0) return { line: 1, atBottom: false }
      if (scroller.scrollTop >= maxScroll - 2) return { line: view.state.doc.lines, atBottom: true }
      const block = view.lineBlockAtHeight(scroller.scrollTop)
      const lineNumber = view.state.doc.lineAt(block.from).number
      const frac =
        block.height > 0 ? Math.max(0, Math.min(1, (scroller.scrollTop - block.top) / block.height)) : 0
      return { line: lineNumber + frac, atBottom: false }
    }

    if (scrollHandleRef) {
      scrollHandleRef.current = {
        view,
        getPosition,
        remeasure: (targetLine) => {
          if (targetLine !== undefined) {
            const doc = view.state.doc
            const line = doc.line(Math.max(1, Math.min(doc.lines, Math.floor(targetLine))))
            view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'start' }) })
          }
          view.requestMeasure()
        },
        scrollToLine: (targetLine: number, atBottom: boolean) => {
          if (atBottom) {
            scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
            return
          }
          if (targetLine <= 1) {
            scroller.scrollTop = 0
            return
          }
          const totalLines = view.state.doc.lines
          const clampedLine = Math.min(totalLines, Math.max(1, Math.floor(targetLine)))
          const frac = targetLine - clampedLine
          const lineInfo = view.state.doc.line(clampedLine)
          const block = view.lineBlockAt(lineInfo.from)
          scroller.scrollTop = block.top + frac * block.height
        }
      }
    }

    const handleScroll = () => {
      setSelectionToolbar(null)
      const { line, atBottom } = getPosition()
      onScrollLineRef.current?.(line, atBottom)
    }
    scroller.addEventListener('scroll', handleScroll, { passive: true })

    return () => {
      scroller.removeEventListener('scroll', handleScroll)
      view.contentDOM.removeEventListener('mousedown', beginMouseSelection)
      window.removeEventListener('mouseup', endMouseSelection)
      window.removeEventListener('blur', endMouseSelection)
      cancelAnimationFrame(floatingFrame)
      if (scrollHandleRef) {
        scrollHandleRef.current = null
      }
      setSlashMenu(null)
      setSelectionToolbar(null)
      view.destroy()
      viewRef.current = null
    }
  }, [docKey, gutterCompartment, liveContextCompartment, scrollHandleRef, themeCompartment])

  // Reconfigure liveMode & filePath dynamically without resetting undo history
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: [
        gutterCompartment.reconfigure(liveMode ? drawSelection() : [lineNumbers(), highlightActiveLine()]),
        themeCompartment.reconfigure(liveMode ? liveEditorTheme : baseEditorTheme)
      ]
    })
    if (liveMode) {
      // Measure the base font before applying variable-height headings and widgets.
      // Otherwise the first font measurement can replace their heights with single-line estimates.
      view.lineBlockAtHeight(0)
    } else {
      setSlashMenu(null)
      setSelectionToolbar(null)
    }
    view.dispatch({
      effects: liveContextCompartment.reconfigure(
        livePreviewContextFacet.of({
          repository,
          enabled: liveMode,
          filePath: filePath ?? null,
          onOpenLink: (href) => onOpenLinkRef.current?.(href),
          onExpandMermaid: (source) => onExpandMermaidRef.current?.(source)
        })
      )
    })
  }, [docKey, repository, filePath, gutterCompartment, liveContextCompartment, liveMode, themeCompartment])

  // Sync external updates (e.g. undo/redo, preview checkbox, external watch)
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const currentDoc = view.state.doc.toString()
    if (currentDoc !== value) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: value }
      })
    }
  }, [value])

  const runToolbarAction = (fn: (view: EditorView) => void) => {
    const view = viewRef.current
    if (!view) return
    fn(view)
    view.focus()
  }

  return (
    <div className={`editor-shell ${liveMode ? 'is-live-mode' : ''}`}>
      <div ref={containerRef} className="editor-container" />

      {liveMode && selectionToolbar && (
        <div
          className="selection-toolbar"
          style={{ left: selectionToolbar.left, top: selectionToolbar.top }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="sel-tool-btn"
            onClick={() => runToolbarAction((v) => setHeadingLevel(v, 1))}
            title="一级标题 (Cmd/Ctrl+1)"
          >
            H1
          </button>
          <button
            type="button"
            className="sel-tool-btn"
            onClick={() => runToolbarAction((v) => setHeadingLevel(v, 2))}
            title="二级标题 (Cmd/Ctrl+2)"
          >
            H2
          </button>
          <button
            type="button"
            className="sel-tool-btn"
            onClick={() => runToolbarAction((v) => setHeadingLevel(v, 3))}
            title="三级标题 (Cmd/Ctrl+3)"
          >
            H3
          </button>
          <span className="sel-tool-sep" />
          <button
            type="button"
            className="sel-tool-btn"
            onClick={() => runToolbarAction((v) => toggleInlineWrap(v, '**'))}
            title="加粗 (Cmd/Ctrl+B)"
          >
            <strong>B</strong>
          </button>
          <button
            type="button"
            className="sel-tool-btn"
            onClick={() => runToolbarAction((v) => toggleInlineWrap(v, '*'))}
            title="斜体 (Cmd/Ctrl+I)"
          >
            <em>I</em>
          </button>
          <button
            type="button"
            className="sel-tool-btn"
            onClick={() => runToolbarAction((v) => toggleInlineWrap(v, '~~'))}
            title="删除线 (Cmd/Ctrl+Shift+X)"
          >
            <s>S</s>
          </button>
          <button
            type="button"
            className="sel-tool-btn"
            onClick={() => runToolbarAction((v) => toggleInlineWrap(v, '`'))}
            title="行内代码 (Cmd/Ctrl+E)"
          >
            {'</>'}
          </button>
          <button
            type="button"
            className="sel-tool-btn"
            onClick={() => runToolbarAction((v) => toggleInlineWrap(v, '$'))}
            title="行内公式"
          >
            $x$
          </button>
          <button
            type="button"
            className="sel-tool-btn"
            onClick={() => runToolbarAction((v) => insertMarkdownLink(v))}
            title="链接 (Cmd/Ctrl+K)"
          >
            链接
          </button>
        </div>
      )}

      {liveMode && slashMenu && slashItems.length > 0 && (
        <div
          className="slash-menu"
          style={{ left: slashMenu.left, top: slashMenu.top }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {slashItems.map((cmd, index) => (
            <button
              key={cmd.id}
              type="button"
              className={`slash-item ${index === slashMenu.selectedIndex ? 'is-selected' : ''}`}
              onClick={() => applySlashCommand(cmd)}
            >
              <span className="slash-item-label">{cmd.label}</span>
              <span className="slash-item-hint">{cmd.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
