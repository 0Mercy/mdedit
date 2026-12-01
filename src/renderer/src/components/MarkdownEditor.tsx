import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view'
import { useEffect, useRef, type MutableRefObject } from 'react'

interface MarkdownEditorProps {
  docKey: string
  value: string
  onChange: (nextValue: string) => void
  scrollerRef?: MutableRefObject<HTMLElement | null>
  onScrollRatio?: (ratio: number) => void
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
  value,
  onChange,
  scrollerRef,
  onScrollRatio
}: MarkdownEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const onScrollRatioRef = useRef(onScrollRatio)
  const latestValueRef = useRef(value)

  onChangeRef.current = onChange
  onScrollRatioRef.current = onScrollRatio
  latestValueRef.current = value

  useEffect(() => {
    if (!containerRef.current) return

    const state = EditorState.create({
      doc: latestValueRef.current,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        markdown(),
        EditorView.lineWrapping,
        lightEditorTheme,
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
    if (scrollerRef) {
      scrollerRef.current = scroller
    }

    const handleScroll = () => {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight
      const ratio = maxScroll > 0 ? scroller.scrollTop / maxScroll : 0
      onScrollRatioRef.current?.(ratio)
    }
    scroller.addEventListener('scroll', handleScroll, { passive: true })

    return () => {
      scroller.removeEventListener('scroll', handleScroll)
      if (scrollerRef) {
        scrollerRef.current = null
      }
      view.destroy()
      viewRef.current = null
    }
  }, [docKey, scrollerRef])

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
