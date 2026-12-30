import { syntaxTree } from '@codemirror/language'
import { Facet, type Range, StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import hljs from 'highlight.js'
import katex from 'katex'
import { toggleTaskCheckboxInMarkdown } from '../utils/markdownEdit'
import { githubSyntax } from '../utils/github'
import mermaid from 'mermaid'
import {
  ALERT_LABELS, applyGitHubInline, inlineMathSource, renderGitHubBlock, renderMarkdownBlocks,
  anchorCandidates, anchorSelector, renderSection, resolveLocalImageSrc
} from '../utils/markdown'

export interface LivePreviewContext {
  repository?: string
  enabled: boolean
  filePath: string | null
  onOpenLink?: (href: string) => void
  onExpandMermaid?: (source: string) => void
}

export const livePreviewContextFacet = Facet.define<LivePreviewContext, LivePreviewContext>({
  combine(values) {
    return values[values.length - 1] ?? { enabled: false, filePath: null }
  }
})

let mermaidInitDone = false
let liveMermaidSeq = 0
const mermaidSvgCache = new Map<string, string>()

function ensureMermaidInit(): void {
  if (mermaidInitDone) return
  mermaid.initialize({
    startOnLoad: false,
    theme: 'neutral',
    securityLevel: 'strict'
  })
  mermaidInitDone = true
}

class HrWidget extends WidgetType {
  eq(): boolean {
    return true
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-live-hr-block'
    const hr = document.createElement('hr')
    hr.className = 'cm-live-hr'
    wrap.appendChild(hr)
    enableWidgetSource(wrap, view)
    return wrap
  }
}

class BulletWidget extends WidgetType {
  eq(): boolean {
    return true
  }
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'cm-live-bullet'
    span.textContent = '•'
    return span
  }
}

class TaskCheckboxWidget extends WidgetType {
  readonly checked: boolean
  readonly from: number
  readonly to: number

  constructor(checked: boolean, from: number, to: number) {
    super()
    this.checked = checked
    this.from = from
    this.to = to
  }

  eq(other: TaskCheckboxWidget): boolean {
    return this.checked === other.checked && this.from === other.from && this.to === other.to
  }

  toDOM(view: EditorView): HTMLElement {
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.className = 'cm-live-checkbox'
    input.checked = this.checked
    input.setAttribute('aria-label', this.checked ? '取消完成' : '标记完成')
    input.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const nextText = this.checked ? '[ ]' : '[x]'
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: nextText }
      })
    })
    return input
  }

  ignoreEvent(): boolean {
    return true
  }
}

class ImageWidget extends WidgetType {
  readonly src: string
  readonly alt: string
  readonly filePath: string | null
  readonly blockMode: boolean

  constructor(src: string, alt: string, filePath: string | null, blockMode: boolean) {
    super()
    this.src = src
    this.alt = alt
    this.filePath = filePath
    this.blockMode = blockMode
  }

  eq(other: ImageWidget): boolean {
    return (
      this.src === other.src &&
      this.alt === other.alt &&
      this.filePath === other.filePath &&
      this.blockMode === other.blockMode
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement(this.blockMode ? 'div' : 'span')
    wrap.className = this.blockMode ? 'cm-live-image-block' : 'cm-live-image-inline'
    const img = document.createElement('img')
    img.src = resolveLocalImageSrc(this.src, this.filePath)
    img.alt = this.alt
    img.loading = 'lazy'
    img.className = 'cm-live-img'
    img.addEventListener('load', () => view.requestMeasure(), { once: true })
    img.addEventListener('error', () => view.requestMeasure(), { once: true })
    wrap.appendChild(img)
    enableWidgetSource(wrap, view)
    return wrap
  }
}

class MathWidget extends WidgetType {
  readonly tex: string
  readonly displayMode: boolean

  constructor(tex: string, displayMode: boolean) {
    super()
    this.tex = tex
    this.displayMode = displayMode
  }

  eq(other: MathWidget): boolean {
    return this.tex === other.tex && this.displayMode === other.displayMode
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement(this.displayMode ? 'div' : 'span')
    el.className = this.displayMode ? 'cm-live-math-block' : 'cm-live-math-inline'
    el.innerHTML = katex.renderToString(this.tex, {
      displayMode: this.displayMode,
      throwOnError: false
    })
    enableWidgetSource(el, view)
    return el
  }
}

// CodeMirror can recycle offscreen widgets. Store disclosure state per document view.
const disclosures = new WeakMap<EditorView, Map<string, boolean>>()

class RenderedBlock extends WidgetType {
  constructor(readonly html: string, readonly className: string, readonly length: number) {
    super()
  }

  eq(other: RenderedBlock): boolean {
    return this.html === other.html && this.className === other.className && this.length === other.length
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = this.className + ' markdown-body'
    wrap.innerHTML = this.html
    const observer = new ResizeObserver(() => view.requestMeasure())
    observer.observe(wrap)
    this.observer = observer
    if (wrap.querySelector('details')) {
      const states = disclosures.get(view) ?? new Map<string, boolean>()
      disclosures.set(view, states)
      // The widget isn't mounted until toDOM returns.
      queueMicrotask(() => {
        if (!wrap.isConnected) return
        const start = view.posAtDOM(wrap)
        wrap.querySelectorAll('details').forEach((details, index) => {
          const key = start + ':' + index + ':' + details.querySelector('summary')?.textContent
          details.open = states.get(key) ?? details.open
          details.addEventListener('toggle', () => {
            states.set(key, details.open)
            view.requestMeasure()
          })
        })
      })
    }
    wrap.addEventListener('click', event => {
      const target = event.target as Element
      if (target instanceof HTMLInputElement && target.type === 'checkbox') {
        const index = Array.from(wrap.querySelectorAll('input[type="checkbox"]')).indexOf(target)
        const start = view.posAtDOM(wrap)
        const doc = view.state.doc
        const before = doc.sliceString(start, start + this.length)
        const updated = toggleTaskCheckboxInMarkdown(before, index)
        if (updated) {
          let offset = 0
          while (offset < before.length && updated[offset] === before[offset]) offset++
          if (offset < before.length) {
            view.dispatch({ changes: { from: start + offset, to: start + offset + 1, insert: updated[offset] } })
          }
        }
        return
      }
      const link = target.closest('a')
      if (!link) return
      event.preventDefault()
      const href = link.getAttribute('href')
      if (href) view.state.facet(livePreviewContextFacet).onOpenLink?.(href)
    })
    enableWidgetSource(wrap, view)
    return wrap
  }

  private observer?: ResizeObserver
  destroy() {
    this.observer?.disconnect()
  }
}

class InlineLabel extends WidgetType {
  constructor(readonly text: string, readonly className: string, readonly href?: string) {
    super()
  }

  eq(other: InlineLabel): boolean {
    return this.text === other.text && this.className === other.className && this.href === other.href
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement(this.href ? 'sup' : 'span')
    el.className = this.className
    el.textContent = this.text
    const href = this.href
    if (href) {
      el.title = '跳转到脚注 ' + this.text
      el.addEventListener('click', () => view.state.facet(livePreviewContextFacet).onOpenLink?.(href))
    }
    return el
  }
}

export function jumpToAnchor(view: EditorView, hash: string): boolean {
  const state = view.state
  const ctx = state.facet(livePreviewContextFacet)
  const blocks = renderMarkdownBlocks(state.doc.toString(), ctx.filePath, ctx.repository)
  let target
  let selector = ''
  for (const id of anchorCandidates(hash)) {
    const escaped = id.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    target = blocks.find(block => block.html.includes(` id="${escaped}"`) ||
      block.html.includes(` name="${escaped}"`))
    if (target) {
      selector = anchorSelector(id)
      break
    }
  }
  if (!target) return false
  const position = state.doc.line(target.startLine).from
  view.dispatch({ effects: EditorView.scrollIntoView(position, { y: 'start' }) })
  view.requestMeasure({
    read: () => view.contentDOM.querySelector<HTMLElement>(selector),
    write: element => {
      if (!element) return
      for (let node = element.parentElement; node && node !== view.contentDOM; node = node.parentElement) {
        if (node instanceof HTMLDetailsElement) node.open = true
      }
      element.scrollIntoView({ block: 'nearest' })
    }
  })
  return true
}

// Reuse token offsets as the surrounding document changes. Cache only small snippets.
interface CodeSpan {
  from: number
  to: number
  className: string
}

const highlightedSnippets = new Map<string, CodeSpan[]>()

function highlightCode(text: string, language: string, offset: number, decos: Range<Decoration>[]) {
  if (!language || !hljs.getLanguage(language)) return
  const key = language + '\n' + text
  let spans = highlightedSnippets.get(key)
  if (!spans) {
    spans = codeSpans(text, language)
    if (text.length <= 16384) {
      if (highlightedSnippets.size >= 64) {
        highlightedSnippets.delete(highlightedSnippets.keys().next().value!)
      }
      highlightedSnippets.set(key, spans)
    }
  }
  for (const span of spans) {
    decos.push(Decoration.mark({ class: span.className }).range(offset + span.from, offset + span.to))
  }
}

function codeSpans(text: string, language: string): CodeSpan[] {
  const template = document.createElement('template')
  template.innerHTML = hljs.highlight(text, { language }).value
  const spans: CodeSpan[] = []
  let pos = 0
  function walk(node: Node) {
    const start = pos
    if (node.nodeType === Node.TEXT_NODE) pos += node.textContent?.length ?? 0
    else for (const child of node.childNodes) walk(child)
    if (node instanceof HTMLElement && node.className && pos > start) {
      spans.push({ className: node.className, from: start, to: pos })
    }
  }
  walk(template.content)
  return spans
}

class MermaidWidget extends WidgetType {
  readonly code: string
  readonly editPos: number
  readonly onExpand?: (source: string) => void

  constructor(code: string, editPos: number, onExpand?: (source: string) => void) {
    super()
    this.code = code
    this.editPos = editPos
    this.onExpand = onExpand
  }

  eq(other: MermaidWidget): boolean {
    return this.code === other.code && this.editPos === other.editPos
  }

  toDOM(view: EditorView): HTMLElement {
    const block = document.createElement('div')
    block.className = 'cm-live-mermaid-block'
    const wrap = document.createElement('div')
    wrap.className = 'cm-live-mermaid-wrap'

    const actions = document.createElement('div')
    actions.className = 'cm-live-mermaid-actions'

    const editBtn = document.createElement('button')
    editBtn.type = 'button'
    editBtn.className = 'cm-live-widget-btn'
    editBtn.textContent = '源码'
    editBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      view.focus()
      view.dispatch({ selection: { anchor: this.editPos } })
    })
    actions.appendChild(editBtn)

    if (this.onExpand) {
      const expandBtn = document.createElement('button')
      expandBtn.type = 'button'
      expandBtn.className = 'cm-live-widget-btn'
      expandBtn.textContent = '全屏'
      expandBtn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        e.stopPropagation()
        this.onExpand?.(this.code)
      })
      actions.appendChild(expandBtn)
    }

    const canvas = document.createElement('div')
    canvas.className = 'cm-live-mermaid-canvas'

    const cached = mermaidSvgCache.get(this.code)
    if (cached) {
      canvas.innerHTML = cached
    } else {
      const pre = document.createElement('pre')
      pre.className = 'mermaid-source'
      pre.textContent = this.code
      canvas.appendChild(pre)

      ensureMermaidInit()
      const id = `cm-mermaid-${++liveMermaidSeq}`
      void mermaid
        .render(id, this.code)
        .then(({ svg }) => {
          mermaidSvgCache.set(this.code, svg)
          if (canvas.isConnected) {
            canvas.innerHTML = svg
            view.requestMeasure()
          }
        })
        .catch((err) => {
          if (canvas.isConnected) {
            const msg = err instanceof Error ? err.message : 'Mermaid 语法错误'
            canvas.innerHTML = `<pre class="mermaid-error">${msg.replace(/</g, '&lt;')}</pre>`
            view.requestMeasure()
          }
        })
    }

    wrap.appendChild(actions)
    wrap.appendChild(canvas)
    block.appendChild(wrap)
    return block
  }

  ignoreEvent(): boolean {
    return false
  }
}

const focusChanged = StateEffect.define<boolean>()

function editWidgetSource(view: EditorView, position: number): void {
  view.focus()
  view.dispatch({ selection: { anchor: position } })
}

function enableWidgetSource(wrap: HTMLElement, view: EditorView): void {
  wrap.title = '双击编辑源码'
  wrap.addEventListener('dblclick', (event) => {
    if ((event.target as Element).closest('a, summary, input')) return
    event.preventDefault()
    event.stopPropagation()
    editWidgetSource(view, view.posAtDOM(wrap) + 1)
  })
}

function getAlertKindFromText(text: string): string | null {
  const match = text.match(/^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i)
  return match ? match[1].toLowerCase() : null
}

function buildLiveDecorations(viewState: EditorView['state'], focused: boolean) {
  const ctx = viewState.facet(livePreviewContextFacet)
  if (!ctx.enabled) return { decorations: Decoration.none, atoms: Decoration.none, sourceRanges: [] }

  const doc = viewState.doc
  const sel = viewState.selection.main
  const sourceRanges: { from: number; to: number; destination?: boolean }[] = []
  const showSource = (from: number, to: number, destination = false) => {
    sourceRanges.push({ from, to, destination })
    return sourceIsActive(sel, focused, from, to, destination)
  }

  const decos: Range<Decoration>[] = []
  const atoms: Range<Decoration>[] = []
  const replacedRanges: { from: number; to: number }[] = []
  const codeBlockRanges: { from: number; to: number }[] = []

  const isRangeCovered = (from: number, to: number) =>
    replacedRanges.some((r) => from < r.to && to > r.from)

  const addReplace = (from: number, to: number, deco: Decoration) => {
    if (from > to || isRangeCovered(from, to)) return
    replacedRanges.push({ from, to })
    const range = deco.range(from, to)
    decos.push(range)
    atoms.push(range)
  }

  const fullText = doc.toString()
  const syntax = githubSyntax(fullText, ctx.repository)
  function referenceTarget(raw: string): string {
    const label = raw.match(/^!?\[([\s\S]*?)\](?:\[([^\]]*)\])?$/)
    if (!label) return ''
    const key = (label[2] || label[1]).trim().replace(/\s+/g, ' ').toLowerCase()
    return syntax.links[key]?.href ?? ''
  }
  for (const block of syntax.blocks) {
    codeBlockRanges.push(block)
    if (!showSource(block.from, block.to)) {
      const html = renderGitHubBlock(block, syntax.notes, ctx.filePath, ctx.repository, syntax.links)
      addReplace(block.from, block.to, Decoration.replace({
        widget: new RenderedBlock(html, 'cm-github-block', block.to - block.from), block: true
      }))
    }
  }

  let blockIndex = 0
  const inlineTags: { name: string; from: number; to: number; parent?: number }[] = []
  syntaxTree(viewState).iterate({
    enter(node) {
      const name = node.name
      while (blockIndex < syntax.blocks.length && syntax.blocks[blockIndex].to <= node.from) blockIndex++
      const block = syntax.blocks[blockIndex]
      if (block && node.from >= block.from && node.to <= block.to && name !== 'Document') return false

      // Headings
      if (name.startsWith('SetextHeading')) {
        const mark = node.node.getChild('HeaderMark')
        if (!mark) return
        const level = name.slice(-1)
        const underline = doc.lineAt(mark.from)
        for (let n = doc.lineAt(node.from).number; n < underline.number; n++) {
          decos.push(Decoration.line({ class: `cm-live-heading cm-live-h${level}` }).range(doc.line(n).from))
        }
        addReplace(underline.from - 1, underline.to, Decoration.replace({}))
        return
      }
      if (name.startsWith('ATXHeading')) {
        const level = Number(name.slice('ATXHeading'.length)) || 1
        const line = doc.lineAt(node.from)
        decos.push(
          Decoration.line({ class: `cm-live-heading cm-live-h${level}` }).range(line.from)
        )
        const marks = node.node.getChildren('HeaderMark')
        for (const [index, mark] of marks.entries()) {
          if (index === 0) {
            const spaces = doc.sliceString(mark.to, line.to).match(/^[ \t]*/)?.[0].length ?? 0
            addReplace(mark.from, mark.to + spaces, Decoration.replace({}))
          } else {
            const spaces = doc.sliceString(line.from, mark.from).match(/[ \t]*$/)?.[0].length ?? 0
            addReplace(mark.from - spaces, line.to, Decoration.replace({}))
          }
        }
        return
      }

      // Blockquotes & GitHub Alerts
      if (name === 'Blockquote') {
        const startLn = doc.lineAt(node.from).number
        const endLn = doc.lineAt(node.to).number
        const firstLineText = doc.line(startLn).text
        const alertKind = getAlertKindFromText(firstLineText)
        const quoteClass = alertKind
          ? `cm-live-quote cm-live-alert cm-live-alert-${alertKind}`
          : 'cm-live-quote'

        for (let ln = startLn; ln <= endLn; ln++) {
          const l = doc.line(ln)
          decos.push(Decoration.line({ class: quoteClass }).range(l.from))
          if (alertKind && ln === startLn) {
            const marker = l.text.match(/^\s*>\s*\[!\w+\]/)!
            addReplace(l.from, l.from + marker[0].length, Decoration.replace({
              widget: new InlineLabel(ALERT_LABELS[alertKind], 'markdown-alert-title')
            }))
            continue
          }
          const qMatch = l.text.match(/^([ \t]*(?:>[ \t]?)+)/)
          if (qMatch) addReplace(l.from, l.from + qMatch[1].length, Decoration.replace({}))
        }
        return
      }

      // Horizontal Rule
      if (name === 'HorizontalRule') {
        if (!showSource(node.from, node.to)) {
          addReplace(
            node.from,
            node.to,
            Decoration.replace({ widget: new HrWidget(), block: true })
          )
        }
        return false
      }

      // Task List Checkbox
      if (name === 'TaskMarker') {
        const text = doc.sliceString(node.from, node.to)
        const checked = /x/i.test(text)
        addReplace(
          node.from,
          node.to,
          Decoration.replace({ widget: new TaskCheckboxWidget(checked, node.from, node.to) })
        )
        return false
      }

      if (name === 'ListMark') {
        const parent = node.node.parent
        const isBullet = parent?.parent?.name === 'BulletList'
        const line = doc.lineAt(node.from)
        const prefix = doc.sliceString(line.from, node.from)
        // Hang wrapped text under the item. Keep the original whitespace editable,
        // and let block quotes and other compound prefixes use their own layout.
        if (/^ *$/.test(prefix)) {
          let level = 0
          for (let ancestor = parent?.parent; ancestor; ancestor = ancestor.parent) {
            if (ancestor.name === 'ListItem') level++
          }
          const extraDigits = isBullet ? 0 : Math.max(0, node.to - node.from - 2)
          const style = [
            `--list-level: ${level}`,
            `--list-marker: calc(var(--list-indent) + ${extraDigits}ch)`,
            `--list-spaces: ${prefix.length * 0.25}em`
          ].join(';')
          decos.push(Decoration.line({ class: 'cm-live-list', attributes: { style } }).range(line.from))
        }
        if (isBullet) {
          const hasTask = /^\s*[-*+]\s+\[[ xX]\]/.test(line.text)
          const afterSpace = doc.sliceString(node.to, node.to + 1) === ' ' ? 1 : 0
          if (hasTask) {
            addReplace(node.from, node.to + afterSpace, Decoration.replace({}))
          } else {
            addReplace(node.from, node.to, Decoration.replace({ widget: new BulletWidget() }))
          }
        }
        return false
      }

      // Fenced Code Blocks (including Mermaid)
      if (name === 'FencedCode') {
        codeBlockRanges.push({ from: node.from, to: node.to })
        const infoNode = node.node.getChild('CodeInfo')
        const lang = infoNode ? doc.sliceString(infoNode.from, infoNode.to).trim().toLowerCase().split(/\s+/)[0] : ''

        if (lang === 'mermaid' || lang === 'math') {
          if (!showSource(node.from, node.to)) {
            const codeTextNode = node.node.getChild('CodeText')
            const code = codeTextNode ? doc.sliceString(codeTextNode.from, codeTextNode.to) : ''
            const editPos = codeTextNode ? codeTextNode.from : node.from
            addReplace(
              node.from,
              node.to,
              Decoration.replace({
                widget: lang === 'math' ? new MathWidget(code, true)
                  : new MermaidWidget(code, editPos, ctx.onExpandMermaid),
                block: true
              })
            )
            return false
          }
        }

        const startLn = doc.lineAt(node.from).number
        const endLn = doc.lineAt(node.to).number
        for (let ln = startLn; ln <= endLn; ln++) {
          const l = doc.line(ln)
          decos.push(Decoration.line({ class: 'cm-live-codeblock' }).range(l.from))
        }
        if (lang !== 'mermaid' && lang !== 'math') {
          for (const code of node.node.getChildren('CodeText')) {
            highlightCode(doc.sliceString(code.from, code.to), lang, code.from, decos)
          }
          for (const mark of node.node.getChildren('CodeMark')) {
            const fence = doc.lineAt(mark.from)
            addReplace(mark.from, fence.to, Decoration.replace({}))
          }
        }
        return false
      }

      // GFM Table
      if (name === 'Table') {
        codeBlockRanges.push({ from: node.from, to: node.to })
        if (!showSource(node.from, node.to)) {
          const raw = doc.sliceString(node.from, node.to)
          const text = applyGitHubInline(raw, syntax.inline, node.from)
          addReplace(
            node.from,
            node.to,
            Decoration.replace({ widget: new RenderedBlock(
              renderSection(text, ctx.filePath, new Map(), syntax.links).map(b => b.html).join(''),
              'cm-live-table-wrap', raw.length
            ), block: true })
          )
          return false
        }
        return
      }

      // Images
      if (name === 'Image') {
        const urlNode = node.node.getChild('URL')
        const rawText = doc.sliceString(node.from, node.to)
        const rawUrl = urlNode ? doc.sliceString(urlNode.from, urlNode.to).trim() : referenceTarget(rawText)
        const altMatch = rawText.match(/^!\[([^\]]*)\]/)
        const alt = altMatch ? altMatch[1] : ''
        const line = doc.lineAt(node.from)
        const isStandaloneLine = line.from === node.from && line.to === node.to

        if (rawUrl) {
          if (!showSource(node.from, node.to)) {
            addReplace(
              node.from,
              node.to,
              Decoration.replace({
                widget: new ImageWidget(rawUrl, alt, ctx.filePath, isStandaloneLine),
                block: isStandaloneLine
              })
            )
            return false
          }

        }
        return false
      }

      // Only paired, attribute-free formatting tags may become editor marks.
      if (name === 'HTMLTag') {
        const tag = doc.sliceString(node.from, node.to).match(/^<(\/?)(sub|sup|kbd|ins|del|b|i|strong|em)>$/i)
        if (!tag) return false
        const tagName = tag[2].toLowerCase()
        const parent = node.node.parent?.from
        if (!tag[1]) {
          inlineTags.push({ name: tagName, parent, from: node.from, to: node.to })
        } else {
          const start = inlineTags.at(-1)
          if (start && start.name === tagName && start.parent === parent) {
            inlineTags.pop()
            if (start.to < node.from) {
              addReplace(start.from, start.to, Decoration.replace({}))
              decos.push(Decoration.mark({ tagName }).range(start.to, node.from))
              addReplace(node.from, node.to, Decoration.replace({}))
            }
          }
        }
        return false
      }
      if (name === 'Comment' || name === 'CommentBlock') {
        if (doc.sliceString(node.from, node.to).trimEnd().endsWith('-->') && !showSource(node.from, node.to)) {
          addReplace(node.from, node.to, Decoration.replace({}))
        }
        return false
      }

      // Inline formatting: Bold, Italic, Strikethrough, InlineCode, Link
      if (name === 'StrongEmphasis') {
        decos.push(Decoration.mark({ class: 'cm-live-bold' }).range(node.from, node.to))
        for (const m of node.node.getChildren('EmphasisMark')) {
          addReplace(m.from, m.to, Decoration.replace({}))
        }
        return
      }

      if (name === 'Emphasis') {
        decos.push(Decoration.mark({ class: 'cm-live-italic' }).range(node.from, node.to))
        for (const m of node.node.getChildren('EmphasisMark')) {
          addReplace(m.from, m.to, Decoration.replace({}))
        }
        return
      }

      if (name === 'Strikethrough') {
        decos.push(Decoration.mark({ class: 'cm-live-strike' }).range(node.from, node.to))
        for (const m of node.node.getChildren('StrikethroughMark')) {
          addReplace(m.from, m.to, Decoration.replace({}))
        }
        return
      }

      if (name === 'InlineCode') {
        if (fullText[node.from - 1] === '$' && fullText[node.to] === '$' &&
            fullText[node.from - 2] !== '\\' && fullText[node.from - 2] !== '$' &&
            !/\d/.test(fullText[node.to + 1] ?? '') && !/[\n$]/.test(fullText.slice(node.from, node.to))) return false
        codeBlockRanges.push({ from: node.from, to: node.to })
        decos.push(Decoration.mark({ class: 'cm-live-inline-code' }).range(node.from, node.to))
        for (const m of node.node.getChildren('CodeMark')) {
          addReplace(m.from, m.to, Decoration.replace({}))
        }
        return false
      }

      if (name === 'Autolink') {
        const label = doc.sliceString(node.from + 1, node.to - 1)
        const href = label.includes('@') && !label.includes(':') ? 'mailto:' + label : label
        addReplace(node.from, node.from + 1, Decoration.replace({}))
        addReplace(node.to - 1, node.to, Decoration.replace({}))
        decos.push(Decoration.mark({ class: 'cm-live-link', attributes: { 'data-href': href } }).range(node.from, node.to))
        return false
      }
      if (name === 'Link') {
        // Lezer may parse a defined footnote as a reference-style link.
        if (doc.sliceString(node.from, node.from + 2) === '[^') return false
        const urlNode = node.node.getChild('URL')
        const url = urlNode ? doc.sliceString(urlNode.from, urlNode.to) : referenceTarget(doc.sliceString(node.from, node.to))
        if (!urlNode && !url) return
        decos.push(
          Decoration.mark({
            class: 'cm-live-link',
            attributes: url ? {
              'data-href': url,
              title: url.startsWith('#') ? `${url}（单击跳转）` : `${url}（按住 Cmd/Ctrl 点击打开）`
            } : undefined
          }).range(node.from, node.to)
        )
        // Keep the label editable in place. Link insertion can explicitly select the URL.
        const marks = node.node.getChildren('LinkMark')
        const labelEnd = marks[1]
        if (!(urlNode && showSource(urlNode.from, urlNode.to, true)) && marks[0] && labelEnd) {
          addReplace(marks[0].from, marks[0].to, Decoration.replace({}))
          addReplace(labelEnd.from, node.to, Decoration.replace({}))
        }
        return
      }
    }
  })

  // Scan LaTeX block math ($$...$$) & inline math ($...$) outside code blocks/inline code
  const insideCode = (from: number, to: number) =>
    codeBlockRanges.some((r) => from < r.to && to > r.from)

  const blockMathRe = /(?:^|\n)(\$\$\s*\n?([\s\S]+?)\n?\$\$)(?=\n|$)/g
  let bm: RegExpExecArray | null
  while ((bm = blockMathRe.exec(fullText)) !== null) {
    const offset = bm[0].startsWith('\n') ? 1 : 0
    const from = bm.index + offset
    const to = from + bm[1].length
    const tex = bm[2].trim()
    if (!tex || insideCode(from, to) || isRangeCovered(from, to)) continue

    if (!showSource(from, to)) {
      addReplace(
        from,
        to,
        Decoration.replace({ widget: new MathWidget(tex, true), block: true })
      )
    }
  }

  const inlineMathRe = /(^|[^\\$])\$(?!\$)([^$\n]+?)\$(?!\d)/g
  let im: RegExpExecArray | null
  while ((im = inlineMathRe.exec(fullText)) !== null) {
    const from = im.index + im[1].length
    const to = im.index + im[0].length
    const tex = inlineMathSource(im[2])
    if (!tex || insideCode(from, to) || isRangeCovered(from, to)) continue

    if (!showSource(from, to)) {
      addReplace(
        from,
        to,
        Decoration.replace({ widget: new MathWidget(tex, false) })
      )
    }
  }

  for (const item of syntax.inline) {
    const { from, to, text, href } = item
    if (insideCode(from, to) || isRangeCovered(from, to)) continue
    if (item.id || item.emoji) {
      const widget = new InlineLabel(text, item.id ? 'gh-ref cm-live-link' : 'gh-emoji', href)
      addReplace(from, to, Decoration.replace({ widget }))
    } else if (href) {
      decos.push(Decoration.mark({
        class: 'cm-live-link', attributes: { 'data-href': href, title: href + '（按住 Cmd/Ctrl 点击打开）' }
      }).range(from, to))
    }
  }

  return {
    decorations: Decoration.set(decos, true),
    atoms: Decoration.set(atoms, true),
    sourceRanges
  }
}

function sourceIsActive(
  selection: EditorView['state']['selection']['main'],
  focused: boolean,
  from: number,
  to: number,
  destination = false
): boolean {
  if (!focused) return false
  if (destination) return selection.from >= from && selection.to <= to
  return selection.empty && selection.head > from && selection.head < to
}

export const livePreviewField = StateField.define<
  ReturnType<typeof buildLiveDecorations> & { focused: boolean }
>({
  create(state) {
    return { ...buildLiveDecorations(state, false), focused: false }
  },
  update(current, tr) {
    let focused = current.focused
    for (const effect of tr.effects) {
      if (effect.is(focusChanged)) focused = effect.value
    }
    const contextChanged =
      tr.startState.facet(livePreviewContextFacet) !== tr.state.facet(livePreviewContextFacet)
    const sourceChanged = (tr.selection || focused !== current.focused) &&
      current.sourceRanges.some(({ from, to, destination }) =>
        sourceIsActive(tr.startState.selection.main, current.focused, from, to, destination) !==
        sourceIsActive(tr.state.selection.main, focused, from, to, destination)
      )
    if (tr.docChanged || contextChanged || sourceChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state)) {
      return { ...buildLiveDecorations(tr.state, focused), focused }
    }
    return focused === current.focused ? current : { ...current, focused }
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field).atoms),
    EditorView.focusChangeEffect.of((_state, focused) => focusChanged.of(focused))
  ]
})
