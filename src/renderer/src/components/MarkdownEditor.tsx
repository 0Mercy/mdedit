import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { EditorState } from '@codemirror/state'
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view'
import { useEffect, useRef, type MutableRefObject } from 'react'

export interface EditorScrollHandle {
  scrollToLine: (line: number, atBottom: boolean) => void
}

interface MarkdownEditorProps {
  docKey: string
  filePath?: string | null
  value: string
  onChange: (nextValue: string) => void
  onNotify?: (message: string) => void
  scrollHandleRef?: MutableRefObject<EditorScrollHandle | null>
  onScrollLine?: (line: number, atBottom: boolean) => void
}

const lightEditorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: '#ffffff',
    color: '#1d1d1f',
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
    caretColor: '#1d1d1f'
  },
  '.cm-gutters': {
    backgroundColor: '#ffffff',
    color: '#a1a1aa',
    border: 'none',
    paddingLeft: '8px'
  },
  '.cm-activeLine': {
    backgroundColor: '#f5f6f8'
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: '#52525b'
  },
  '&.cm-focused': {
    outline: 'none'
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: '#dceafe !important'
  }
})

export function MarkdownEditor({
  docKey,
  filePath,
  value,
  onChange,
  onNotify,
  scrollHandleRef,
  onScrollLine
}: MarkdownEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const onNotifyRef = useRef(onNotify)
  const filePathRef = useRef(filePath)
  const onScrollLineRef = useRef(onScrollLine)
  const latestValueRef = useRef(value)

  onChangeRef.current = onChange
  onNotifyRef.current = onNotify
  filePathRef.current = filePath
  onScrollLineRef.current = onScrollLine
  latestValueRef.current = value

  useEffect(() => {
    if (!containerRef.current) return

    const state = EditorState.create({
      doc: latestValueRef.current,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        markdown(),
        EditorView.lineWrapping,
        lightEditorTheme,
        EditorView.domEventHandlers({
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
        })
      ]
    })

    const view = new EditorView({
      state,
      parent: containerRef.current
    })

    viewRef.current = view
    const scroller = view.scrollDOM

    if (scrollHandleRef) {
      scrollHandleRef.current = {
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
      const maxScroll = scroller.scrollHeight - scroller.clientHeight
      if (maxScroll <= 0 || scroller.scrollTop <= 0) {
        onScrollLineRef.current?.(1, false)
        return
      }
      if (scroller.scrollTop >= maxScroll - 2) {
        onScrollLineRef.current?.(view.state.doc.lines, true)
        return
      }
      const block = view.lineBlockAtHeight(scroller.scrollTop)
      const lineNumber = view.state.doc.lineAt(block.from).number
      const frac = block.height > 0 ? Math.max(0, Math.min(1, (scroller.scrollTop - block.top) / block.height)) : 0
      onScrollLineRef.current?.(lineNumber + frac, false)
    }
    scroller.addEventListener('scroll', handleScroll, { passive: true })

    return () => {
      scroller.removeEventListener('scroll', handleScroll)
      if (scrollHandleRef) {
        scrollHandleRef.current = null
      }
      view.destroy()
      viewRef.current = null
    }
  }, [docKey, scrollHandleRef])

  // Sync external reloads (e.g. conflict reload) without recreating EditorView if docKey is unchanged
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

  return <div ref={containerRef} className="editor-container" />
}
