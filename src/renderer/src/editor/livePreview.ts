import { syntaxTree } from '@codemirror/language'
import { Facet, type Range, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import DOMPurify from 'dompurify'
import katex from 'katex'
import { Marked } from 'marked'
import mermaid from 'mermaid'
import { resolveLocalImageSrc } from '../utils/markdown'

export interface LivePreviewContext {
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

const tableMarked = new Marked({ gfm: true, breaks: false })

class HrWidget extends WidgetType {
  eq(): boolean {
    return true
  }
  toDOM(): HTMLElement {
    const hr = document.createElement('hr')
    hr.className = 'cm-live-hr'
    return hr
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

  toDOM(): HTMLElement {
    const wrap = document.createElement(this.blockMode ? 'div' : 'span')
    wrap.className = this.blockMode ? 'cm-live-image-block' : 'cm-live-image-inline'
    const img = document.createElement('img')
    img.src = resolveLocalImageSrc(this.src, this.filePath)
    img.alt = this.alt
    img.loading = 'lazy'
    img.className = 'cm-live-img'
    wrap.appendChild(img)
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

  toDOM(): HTMLElement {
    const el = document.createElement(this.displayMode ? 'div' : 'span')
    el.className = this.displayMode ? 'cm-live-math-block' : 'cm-live-math-inline'
    el.innerHTML = katex.renderToString(this.tex, {
      displayMode: this.displayMode,
      throwOnError: false
    })
    return el
  }
}

class TableWidget extends WidgetType {
  readonly raw: string
  readonly from: number

  constructor(raw: string, from: number) {
    super()
    this.raw = raw
    this.from = from
  }

  eq(other: TableWidget): boolean {
    return this.raw === other.raw && this.from === other.from
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-live-table-wrap markdown-body'
    wrap.title = '点击编辑表格源码'
    const rawHtml = tableMarked.parse(this.raw) as string
    wrap.innerHTML = DOMPurify.sanitize(rawHtml, {
      USE_PROFILES: { html: true }
    })
    wrap.addEventListener('mousedown', (e) => {
      e.preventDefault()
      view.focus()
      view.dispatch({ selection: { anchor: this.from } })
    })
    return wrap
  }

  ignoreEvent(): boolean {
    return false
  }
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
          }
        })
        .catch((err) => {
          if (canvas.isConnected) {
            const msg = err instanceof Error ? err.message : 'Mermaid 语法错误'
            canvas.innerHTML = `<pre class="mermaid-error">${msg.replace(/</g, '&lt;')}</pre>`
          }
        })
    }

    wrap.appendChild(actions)
    wrap.appendChild(canvas)
    return wrap
  }

  ignoreEvent(): boolean {
    return false
  }
}

function overlaps(selFrom: number, selTo: number, from: number, to: number): boolean {
  return selFrom <= to && selTo >= from
}

function getAlertKindFromText(text: string): string | null {
  const match = text.match(/^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i)
  return match ? match[1].toLowerCase() : null
}

function buildLiveDecorations(viewState: EditorView['state']): DecorationSet {
  const ctx = viewState.facet(livePreviewContextFacet)
  if (!ctx.enabled) return Decoration.none

  const doc = viewState.doc
  const sel = viewState.selection.main
  const selStartLine = doc.lineAt(sel.from).number
  const selEndLine = doc.lineAt(sel.to).number

  const decos: Range<Decoration>[] = []
  const replacedRanges: { from: number; to: number }[] = []
  const codeBlockRanges: { from: number; to: number }[] = []

  const isRangeCovered = (from: number, to: number) =>
    replacedRanges.some((r) => from < r.to && to > r.from)

  const addReplace = (from: number, to: number, deco: Decoration) => {
    if (from > to || isRangeCovered(from, to)) return
    replacedRanges.push({ from, to })
    decos.push(deco.range(from, to))
  }

  const lineTouched = (pos: number) => {
    const ln = doc.lineAt(pos).number
    return ln >= selStartLine && ln <= selEndLine
  }

  const linesTouched = (from: number, to: number) => {
    const s = doc.lineAt(from).number
    const e = doc.lineAt(to).number
    return selStartLine <= e && selEndLine >= s
  }

  syntaxTree(viewState).iterate({
    enter(node) {
      const name = node.name

      // Headings
      if (name.startsWith('ATXHeading')) {
        const level = Number(name.slice('ATXHeading'.length)) || 1
        const line = doc.lineAt(node.from)
        decos.push(
          Decoration.line({ class: `cm-live-heading cm-live-h${level}` }).range(line.from)
        )
        const touched = line.number >= selStartLine && line.number <= selEndLine
        if (!touched) {
          const mark = node.node.getChild('HeaderMark')
          if (mark) {
            const hideEnd = Math.min(line.to, mark.to + (doc.sliceString(mark.to, mark.to + 1) === ' ' ? 1 : 0))
            addReplace(mark.from, hideEnd, Decoration.replace({}))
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
          if (ln < selStartLine || ln > selEndLine) {
            const qMatch = l.text.match(/^(\s*>\s?)/)
            if (qMatch) {
              addReplace(l.from, l.from + qMatch[1].length, Decoration.replace({}))
            }
          }
        }
        return
      }

      // Horizontal Rule
      if (name === 'HorizontalRule') {
        if (!linesTouched(node.from, node.to)) {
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
        const touched = overlaps(sel.from, sel.to, node.from, node.to)
        if (!touched) {
          const text = doc.sliceString(node.from, node.to)
          const checked = text.includes('x') || text.includes('X')
          addReplace(
            node.from,
            node.to,
            Decoration.replace({ widget: new TaskCheckboxWidget(checked, node.from, node.to) })
          )
        }
        return false
      }

      // Bullet list marker (hide `- ` on task items when line untouched; replace with bullet dot otherwise)
      if (name === 'ListMark') {
        const parent = node.node.parent
        const isBullet = parent?.parent?.name === 'BulletList'
        if (isBullet && !lineTouched(node.from)) {
          const line = doc.lineAt(node.from)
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
        const lang = infoNode ? doc.sliceString(infoNode.from, infoNode.to).trim().toLowerCase() : ''

        if (lang === 'mermaid') {
          const touched = overlaps(sel.from, sel.to, node.from, node.to)
          if (!touched) {
            const codeTextNode = node.node.getChild('CodeText')
            const code = codeTextNode ? doc.sliceString(codeTextNode.from, codeTextNode.to) : ''
            const editPos = codeTextNode ? codeTextNode.from : node.from
            addReplace(
              node.from,
              node.to,
              Decoration.replace({
                widget: new MermaidWidget(code, editPos, ctx.onExpandMermaid),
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
          if ((ln === startLn || ln === endLn) && (ln < selStartLine || ln > selEndLine)) {
            decos.push(Decoration.mark({ class: 'cm-live-fence-muted' }).range(l.from, l.to))
          }
        }
        return false
      }

      // GFM Table
      if (name === 'Table') {
        codeBlockRanges.push({ from: node.from, to: node.to })
        if (!overlaps(sel.from, sel.to, node.from, node.to)) {
          const raw = doc.sliceString(node.from, node.to)
          addReplace(
            node.from,
            node.to,
            Decoration.replace({ widget: new TableWidget(raw, node.from), block: true })
          )
          return false
        }
        return
      }

      // Images
      if (name === 'Image') {
        const urlNode = node.node.getChild('URL')
        const rawUrl = urlNode ? doc.sliceString(urlNode.from, urlNode.to).trim() : ''
        const rawText = doc.sliceString(node.from, node.to)
        const altMatch = rawText.match(/^!\[([^\]]*)\]/)
        const alt = altMatch ? altMatch[1] : ''
        const line = doc.lineAt(node.from)
        const isStandaloneLine = line.from === node.from && line.to === node.to

        if (rawUrl) {
          if (!overlaps(sel.from, sel.to, node.from, node.to)) {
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
          // Cursor inside image markdown: show image preview right below/after raw text (Winc style)
          decos.push(
            Decoration.widget({
              widget: new ImageWidget(rawUrl, alt, ctx.filePath, true),
              side: 1,
              block: isStandaloneLine
            }).range(node.to)
          )
        }
        return false
      }

      // Inline formatting: Bold, Italic, Strikethrough, InlineCode, Link
      if (name === 'StrongEmphasis') {
        decos.push(Decoration.mark({ class: 'cm-live-bold' }).range(node.from, node.to))
        if (!overlaps(sel.from, sel.to, node.from, node.to)) {
          for (const m of node.node.getChildren('EmphasisMark')) {
            addReplace(m.from, m.to, Decoration.replace({}))
          }
        }
        return
      }

      if (name === 'Emphasis') {
        decos.push(Decoration.mark({ class: 'cm-live-italic' }).range(node.from, node.to))
        if (!overlaps(sel.from, sel.to, node.from, node.to)) {
          for (const m of node.node.getChildren('EmphasisMark')) {
            addReplace(m.from, m.to, Decoration.replace({}))
          }
        }
        return
      }

      if (name === 'Strikethrough') {
        decos.push(Decoration.mark({ class: 'cm-live-strike' }).range(node.from, node.to))
        if (!overlaps(sel.from, sel.to, node.from, node.to)) {
          for (const m of node.node.getChildren('StrikethroughMark')) {
            addReplace(m.from, m.to, Decoration.replace({}))
          }
        }
        return
      }

      if (name === 'InlineCode') {
        codeBlockRanges.push({ from: node.from, to: node.to })
        decos.push(Decoration.mark({ class: 'cm-live-inline-code' }).range(node.from, node.to))
        if (!overlaps(sel.from, sel.to, node.from, node.to)) {
          for (const m of node.node.getChildren('CodeMark')) {
            addReplace(m.from, m.to, Decoration.replace({}))
          }
        }
        return false
      }

      if (name === 'Link') {
        const urlNode = node.node.getChild('URL')
        const url = urlNode ? doc.sliceString(urlNode.from, urlNode.to) : ''
        decos.push(
          Decoration.mark({
            class: 'cm-live-link',
            attributes: url ? { 'data-href': url, title: `${url}（按住 Cmd/Ctrl 点击打开）` } : undefined
          }).range(node.from, node.to)
        )
        if (!overlaps(sel.from, sel.to, node.from, node.to)) {
          for (const m of node.node.getChildren('LinkMark')) {
            // Hide '[', ']', '(', ')' and URL when cursor is outside
            addReplace(m.from, m.to, Decoration.replace({}))
          }
          if (urlNode) {
            addReplace(urlNode.from, urlNode.to, Decoration.replace({}))
          }
        }
        return
      }
    }
  })

  // Scan LaTeX block math ($$...$$) & inline math ($...$) outside code blocks/inline code
  const fullText = doc.toString()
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

    if (!overlaps(sel.from, sel.to, from, to)) {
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
    const tex = im[2].trim()
    if (!tex || insideCode(from, to) || isRangeCovered(from, to)) continue

    if (!overlaps(sel.from, sel.to, from, to)) {
      addReplace(
        from,
        to,
        Decoration.replace({ widget: new MathWidget(tex, false) })
      )
    }
  }

  return Decoration.set(decos, true)
}

export const livePreviewField = StateField.define<DecorationSet>({
  create(state) {
    return buildLiveDecorations(state)
  },
  update(decorations, tr) {
    if (
      tr.docChanged ||
      tr.selection ||
      tr.startState.facet(livePreviewContextFacet) !== tr.state.facet(livePreviewContextFacet)
    ) {
      return buildLiveDecorations(tr.state)
    }
    return decorations
  },
  provide: (field) => EditorView.decorations.from(field)
})
