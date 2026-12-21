import {
  closeSearchPanel, openSearchPanel, replaceAll, replaceNext, SearchQuery, setSearchQuery
} from '@codemirror/search'
import { EditorView } from '@codemirror/view'
import { ArrowDown, ArrowUp, CaseSensitive, ChevronDown, ChevronRight, Regex, Search, WholeWord, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { ViewMode } from '../../../shared/types'
import { previewMatches, revealPreviewMatch } from '../utils/previewSearch'
import type { EditorScrollHandle } from './MarkdownEditor'

interface Props {
  mode: ViewMode
  content: string
  editor: RefObject<EditorScrollHandle | null>
}

interface Match { from: number; to: number }

export function FindBar({ mode, content, editor }: Props) {
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [text, setText] = useState('')
  const [replacement, setReplacement] = useState('')
  const [caseSensitive, setCase] = useState(false)
  const [wholeWord, setWord] = useState(false)
  const [regexp, setRegexp] = useState(false)
  const [count, setCount] = useState(0)
  const [index, setIndex] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const matches = useRef<Match[]>([])
  const ranges = useRef<Range[]>([])
  const startAt = useRef(0)
  const preview = mode === 'preview'
  const query = useMemo(() => new SearchQuery({
    search: text, caseSensitive, wholeWord, regexp, literal: !regexp
  }), [text, caseSensitive, wholeWord, regexp])

  function close() {
    setOpen(false)
    const view = editor.current?.view
    if (view && !view.hasFocus) {
      const { from, to } = view.state.selection.main
      const hit = matches.current[index]
      if (hit && hit.from === from && hit.to === to) view.dispatch({ selection: { anchor: to } })
      view.focus()
    }
  }

  function go(i: number) {
    const list = preview ? ranges.current : matches.current
    if (!list.length) return
    const target = (i + list.length) % list.length
    setIndex(target)
    if (preview) {
      const container = document.querySelector<HTMLElement>('.preview-container')
      if (container) revealPreviewMatch(container, ranges.current[target])
    } else {
      const { from, to } = matches.current[target]
      startAt.current = from
      editor.current?.view.dispatch({
        selection: { anchor: from, head: to },
        effects: EditorView.scrollIntoView(from, { y: 'center' }),
        userEvent: 'select.search'
      })
    }
  }

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('[role="dialog"]')) return
      const key = e.key.toLowerCase()
      const find = (e.ctrlKey || e.metaKey) && key === 'f'
      const replace = (e.ctrlKey && key === 'h') || (find && e.altKey)
      const next = key === 'f3' || ((e.ctrlKey || e.metaKey) && key === 'g' && !e.altKey)
      if (find || replace || (next && !open)) {
        e.preventDefault()
        e.stopPropagation()
        const view = editor.current?.view
        const selection = view?.state.selection.main
        const selected = view?.hasFocus && selection
          ? view.state.sliceDoc(selection.from, selection.to)
          : preview ? window.getSelection()?.toString() : ''
        if (selected && !selected.includes('\n') && selected.length <= 512) setText(selected)
        startAt.current = selection?.from ?? 0
        setExpanded(!preview && replace)
        setOpen(true)
        input.current?.focus()
        input.current?.select()
      } else if (open && (next || key === 'escape')) {
        e.preventDefault()
        e.stopPropagation()
        if (next) go(index + (e.shiftKey ? -1 : 1))
        else close()
      }
    }
    window.addEventListener('keydown', keydown, true)
    return () => window.removeEventListener('keydown', keydown, true)
  }, [open, index, preview, editor])

  useLayoutEffect(() => {
    if (open) {
      input.current?.focus()
      input.current?.select()
    }
  }, [open])

  useEffect(() => {
    if (preview) setExpanded(false)
    const view = editor.current?.view
    if (!open || preview || !view) return
    openSearchPanel(view)
    return () => { if (editor.current?.view === view) closeSearchPanel(view) }
  }, [open, preview, editor])

  useEffect(() => {
    if (!open) {
      matches.current = []
      ranges.current = []
      setCount(0)
      return
    }
    const view = editor.current?.view
    matches.current = []
    ranges.current = []
    if (!preview && view) view.dispatch({ effects: setSearchQuery.of(query) })
    if (!query.valid) {
      setCount(0)
      return
    }
    if (preview) {
      const container = document.querySelector<HTMLElement>('.preview-container')
      if (!container) return
      ranges.current = previewMatches(container, query)
      const all = new Highlight()
      for (const range of ranges.current) all.add(range)
      CSS.highlights.set('find-all', all)
      setCount(ranges.current.length)
      go(0)
      return () => {
        CSS.highlights.delete('find-all')
        CSS.highlights.delete('find-current')
      }
    }
    if (!view) return
    const cursor = query.getCursor(view.state)
    for (let next = cursor.next(); !next.done; next = cursor.next()) {
      matches.current.push({ from: next.value.from, to: next.value.to })
    }
    setCount(matches.current.length)
    // A document edit should refresh results without moving the user's caret.
    const start = view.hasFocus ? view.state.selection.main.from : startAt.current
    const i = Math.max(0, matches.current.findIndex(match => match.from >= start))
    if (view.hasFocus) setIndex(i)
    else go(i)
  }, [open, mode, query, content, editor])

  function replace(all: boolean) {
    const view = editor.current?.view
    const match = matches.current[index]
    if (preview || !view || !match || !query.valid) return
    const change = new SearchQuery({ search: text, caseSensitive, wholeWord, regexp, literal: !regexp, replace: replacement })
    view.dispatch({ effects: setSearchQuery.of(change), selection: { anchor: match.from, head: match.to } })
    if (all) replaceAll(view)
    else replaceNext(view)
    startAt.current = view.state.selection.main.from
    if (!all && view.state.doc.toString() === content) go(index + 1)
  }

  if (!open) return null
  const canReplace = expanded && !preview
  const status = !text ? '' : !query.valid ? '表达式无效' : count ? `${index + 1} / ${count}` : '无结果'
  return (
    <div className="find-bar" role="search" aria-label="文档查找" onKeyDown={e => {
      if (e.nativeEvent.isComposing || e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
      e.preventDefault()
      if (e.target === input.current) go(index + (e.shiftKey ? -1 : 1))
      else replace(e.ctrlKey || e.metaKey)
    }}>
      <div className="find-row">
        {preview ? <Search size={15} /> :
          <button title="切换替换（Ctrl+H / ⌥⌘F）" aria-label="切换替换" aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>
            {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>}
        <div className="find-field">
          <input ref={input} aria-label="查找" placeholder="查找" spellCheck={false} value={text}
            onChange={e => setText(e.target.value)} />
          <button title="区分大小写" aria-label="区分大小写" aria-pressed={caseSensitive} onClick={() => setCase(!caseSensitive)}><CaseSensitive size={17} /></button>
          <button title="全字匹配" aria-label="全字匹配" aria-pressed={wholeWord} onClick={() => setWord(!wholeWord)}><WholeWord size={16} /></button>
          <button title="正则表达式" aria-label="正则表达式" aria-pressed={regexp} onClick={() => setRegexp(!regexp)}><Regex size={15} /></button>
        </div>
        <span className="find-count" aria-live="polite">{status}</span>
        <button disabled={!count} title="上一个（Shift+Enter）" aria-label="上一个" onClick={() => go(index - 1)}><ArrowUp size={16} /></button>
        <button disabled={!count} title="下一个（Enter）" aria-label="下一个" onClick={() => go(index + 1)}><ArrowDown size={16} /></button>
        <button title="关闭（Esc）" aria-label="关闭查找" onClick={close}><X size={16} /></button>
      </div>
      {canReplace && <div className="find-row replace-row">
        <div className="find-field">
          <input aria-label="替换为" placeholder="替换为" spellCheck={false} value={replacement}
            onChange={e => setReplacement(e.target.value)} />
        </div>
        <button disabled={!count} onClick={() => replace(false)}>替换</button>
        <button disabled={!count} onClick={() => replace(true)}>全部替换</button>
      </div>}
    </div>
  )
}
