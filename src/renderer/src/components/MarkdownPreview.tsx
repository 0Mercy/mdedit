import mermaid from 'mermaid'
import {
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type MutableRefObject
} from 'react'

let mermaidInitialized = false
let mermaidCounter = 0

function ensureMermaidInit(): void {
  if (mermaidInitialized) return
  mermaid.initialize({
    startOnLoad: false,
    theme: 'neutral',
    securityLevel: 'strict'
  })
  mermaidInitialized = true
}
import { anchorCandidates, anchorSelector, renderMarkdownBlocks } from '../utils/markdown'
import {
  extractMarkdownLineRange,
  replaceMarkdownLineRange,
  toggleTaskCheckboxInMarkdown
} from '../utils/markdownEdit'

export interface PreviewScrollHandle {
  getPosition: () => { line: number; atBottom: boolean } | undefined
  scrollToLine: (line: number, atBottom: boolean) => void
}

interface MarkdownPreviewProps {
  docKey: string
  content: string
  repository?: string
  filePath: string | null
  onChangeContent?: (nextContent: string) => void
  onSaveContent?: (nextContent: string) => void
  onOpenRelativeLink: (href: string) => void
  onExpandMermaid?: (source: string) => void
  onNotify: (message: string) => void
  scrollHandleRef?: MutableRefObject<PreviewScrollHandle | null>
  onScrollLine?: (line: number, atBottom: boolean) => void
}

interface EditingBlockState {
  startLine: number
  endLine: number
  draft: string
}

interface BlockAnchor {
  line: number
  top: number
}

function collectBlockAnchors(container: HTMLElement): BlockAnchor[] {
  const origin = container.getBoundingClientRect().top + parseFloat(getComputedStyle(container).paddingTop)
  const nodes = container.querySelectorAll<HTMLElement>('.md-block[data-line]')
  const anchors: BlockAnchor[] = []
  for (const [index, node] of nodes.entries()) {
    const line = Number(node.dataset.line)
    if (!Number.isFinite(line)) continue
    const rect = node.getBoundingClientRect()
    const top = rect.top - origin + container.scrollTop
    anchors.push({ line, top })
    // Keep wrapped lines inside their source block. Blank Markdown lines occupy only the gap.
    const after = Number(node.dataset.endLine) + 1
    const next = nodes[index + 1]
    if (!next || after < Number(next.dataset.line)) {
      anchors.push({ line: after, top: top + rect.height })
    }
  }
  return anchors
}

function getPreviewPosition(el: HTMLElement) {
  const maxScroll = el.scrollHeight - el.clientHeight
  if (maxScroll <= 0 || el.scrollTop <= 0) return { line: 1, atBottom: false }
  if (el.scrollTop >= maxScroll - 2) return { line: Number.MAX_SAFE_INTEGER, atBottom: true }

  const anchors = collectBlockAnchors(el)
  if (!anchors.length) return { line: 1, atBottom: false }
  const top = el.scrollTop
  if (top <= anchors[0].top) {
    const ratio = anchors[0].top > 0 ? top / anchors[0].top : 0
    return { line: 1 + ratio * Math.max(0, anchors[0].line - 1), atBottom: false }
  }

  for (let i = 0; i < anchors.length - 1; i++) {
    const cur = anchors[i]
    const next = anchors[i + 1]
    if (top >= cur.top && top <= next.top) {
      // Avoid drifting into the previous line on repeated switches at fractional pixel boundaries.
      if (next.top - top < 3) return { line: next.line, atBottom: false }
      const span = Math.max(1, next.top - cur.top)
      const t = (top - cur.top) / span
      return { line: cur.line + t * (next.line - cur.line), atBottom: false }
    }
  }

  return { line: anchors[anchors.length - 1].line, atBottom: false }
}

export function MarkdownPreview({
  docKey,
  content,
  filePath,
  repository,
  onChangeContent,
  onSaveContent,
  onOpenRelativeLink,
  onExpandMermaid,
  onNotify,
  scrollHandleRef,
  onScrollLine
}: MarkdownPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [editing, setEditing] = useState<EditingBlockState | null>(null)
  const editable = Boolean(onChangeContent)

  const blocks = useMemo(() => renderMarkdownBlocks(content, filePath, repository), [content, filePath, repository])

  const disclosures = useMemo(() => new Map<string, boolean>(), [docKey])
  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach(input => {
      input.disabled = !editable
    })
    const controller = new AbortController()
    container.querySelectorAll('details').forEach((details, index) => {
      const key = index + ':' + details.querySelector('summary')?.textContent
      details.open = disclosures.get(key) ?? details.open
      details.addEventListener('toggle', () => disclosures.set(key, details.open), {
        signal: controller.signal
      })
    })
    return () => controller.abort()
  }, [blocks, editing, disclosures, editable])

  // Render Mermaid diagrams after DOM blocks update
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const nodes = Array.from(
      container.querySelectorAll<HTMLElement>('.mermaid-block[data-mermaid]')
    )
    if (nodes.length === 0) return

    ensureMermaidInit()
    let cancelled = false

    void (async () => {
      for (const node of nodes) {
        if (cancelled) return
        const code = node.dataset.mermaid ?? ''
        if (!code.trim()) continue
        const id = `mdedit-mermaid-${++mermaidCounter}`
        try {
          const { svg } = await mermaid.render(id, code)
          if (!cancelled) {
            node.innerHTML = svg
            node.classList.add('is-rendered')
            if (onExpandMermaid) {
              const btn = document.createElement('button')
              btn.type = 'button'
              btn.className = 'cm-live-widget-btn preview-mermaid-expand'
              btn.textContent = '全屏'
              btn.addEventListener('click', (e) => {
                e.stopPropagation()
                onExpandMermaid(code)
              })
              btn.addEventListener('dblclick', (e) => {
                e.stopPropagation()
              })
              node.appendChild(btn)
            }
          }
        } catch (err) {
          if (!cancelled) {
            const msg = err instanceof Error ? err.message : 'Mermaid 语法错误'
            node.innerHTML = `<pre class="mermaid-error">${msg.replace(/</g, '&lt;')}</pre>`
          }
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [blocks, editing, onExpandMermaid])

  // Reset inline edit state when switching documents
  useEffect(() => {
    setEditing(null)
  }, [docKey, editable])

  // Auto-focus and auto-size inline textarea when entering edit mode
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.focus()
    el.style.height = 'auto'
    el.style.height = `${Math.max(44, el.scrollHeight)}px`
  }, [editing?.startLine, editing?.endLine])

  useEffect(() => {
    if (!scrollHandleRef) return
    scrollHandleRef.current = {
      getPosition: () => containerRef.current ? getPreviewPosition(containerRef.current) : undefined,
      scrollToLine: (targetLine: number, atBottom: boolean) => {
        const container = containerRef.current
        if (!container) return
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight)
        if (atBottom) {
          container.scrollTop = maxScroll
          return
        }
        if (targetLine <= 1) {
          container.scrollTop = 0
          return
        }
        const anchors = collectBlockAnchors(container)
        if (anchors.length === 0) return

        if (targetLine <= anchors[0].line) {
          const ratio = Math.max(0, (targetLine - 1) / Math.max(1, anchors[0].line - 1))
          container.scrollTop = ratio * anchors[0].top
          return
        }

        for (let i = 0; i < anchors.length - 1; i++) {
          const cur = anchors[i]
          const next = anchors[i + 1]
          if (targetLine >= cur.line && targetLine <= next.line) {
            const span = Math.max(1, next.line - cur.line)
            const t = (targetLine - cur.line) / span
            container.scrollTop = cur.top + t * (next.top - cur.top)
            return
          }
        }

        container.scrollTop = maxScroll
      }
    }
    return () => {
      scrollHandleRef.current = null
    }
  }, [scrollHandleRef])

  const scrollToAnchor = (hash: string) => {
    const container = containerRef.current
    if (!container) return
    const candidates = anchorCandidates(hash)
    for (const id of candidates) {
      const target = container.querySelector<HTMLElement>(anchorSelector(id))
      if (target) {
        for (let node = target.parentElement; node && node !== container; node = node.parentElement) {
          if (node instanceof HTMLDetailsElement) node.open = true
        }
        target.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
    }
    onNotify(`未找到标题锚点：${hash}`)
  }

  const commitEditing = (andSave = false) => {
    if (!editing || !onChangeContent) {
      setEditing(null)
      return
    }
    const nextContent = replaceMarkdownLineRange(
      content,
      editing.startLine,
      editing.endLine,
      editing.draft
    )
    setEditing(null)
    if (nextContent !== content) {
      onChangeContent(nextContent)
    }
    if (andSave && onSaveContent) {
      onSaveContent(nextContent)
    }
  }

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null

    // Interactive GFM task list checkbox toggle
    if (target instanceof HTMLInputElement && target.type === 'checkbox') {
      if (!onChangeContent) return
      const container = containerRef.current
      if (!container) return
      const allCheckboxes = Array.from(
        container.querySelectorAll<HTMLInputElement>('.markdown-body input[type="checkbox"]')
      )
      const taskIndex = allCheckboxes.indexOf(target)
      if (taskIndex >= 0) {
        const nextContent = toggleTaskCheckboxInMarkdown(content, taskIndex)
        if (nextContent !== null) {
          onChangeContent(nextContent)
        }
      }
      return
    }

    const anchor = target?.closest('a')
    if (!anchor) return

    const href = anchor.getAttribute('href')
    if (!href) return

    event.preventDefault()

    if (href.startsWith('#')) {
      scrollToAnchor(href)
      return
    }

    if (/^(https?:|mailto:)/i.test(href)) {
      void window.api.openExternalUrl(href)
      return
    }

    onOpenRelativeLink(href)
  }

  const handleDoubleClickBlock = (startLine: number, endLine: number, event: MouseEvent) => {
    if (!onChangeContent) return
    const target = event.target as HTMLElement | null
    if (target?.closest('a') || target instanceof HTMLInputElement) return

    const draft = extractMarkdownLineRange(content, startLine, endLine)
    setEditing({ startLine, endLine, draft })
  }

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      setEditing(null)
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault()
      commitEditing(false)
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      event.stopPropagation()
      commitEditing(true)
    }
  }

  const handleScroll = () => {
    if (!containerRef.current || !onScrollLine) return
    const { line, atBottom } = getPreviewPosition(containerRef.current)
    onScrollLine(line, atBottom)
  }

  return (
    <div
      ref={containerRef}
      className="preview-container"
      onClick={handleClick}
      onScroll={handleScroll}
    >
      <article className="markdown-body">
        {blocks.length === 0 ? (
          !editable ? (
            <div className="preview-empty-hint">文档为空</div>
          ) : editing ? (
            <div className="md-block md-block-editing" data-line={1} data-end-line={1}>
              <textarea
                ref={textareaRef}
                className="preview-inline-textarea"
                value={editing.draft}
                onChange={(e) => {
                  const el = e.currentTarget
                  el.style.height = 'auto'
                  el.style.height = `${Math.max(44, el.scrollHeight)}px`
                  setEditing({ ...editing, draft: el.value })
                }}
                onBlur={() => commitEditing(false)}
                onKeyDown={handleTextareaKeyDown}
              />
              <div className="preview-inline-hint">Ctrl+Enter 完成 · Esc 取消 · Ctrl+S 保存</div>
            </div>
          ) : (
            <div
              className="preview-empty-hint"
              onDoubleClick={() => setEditing({ startLine: 1, endLine: 1, draft: '' })}
            >
              文档为空，双击此处开始编写 Markdown…
            </div>
          )
        ) : (
          blocks.map((block) => {
            const isEditingThis =
              editing !== null &&
              editing.startLine === block.startLine &&
              editing.endLine === block.endLine

            if (editable && isEditingThis) {
              return (
                <div
                  key={`${block.startLine}-${block.endLine}`}
                  className="md-block md-block-editing"
                  data-line={block.startLine}
                  data-end-line={block.endLine}
                >
                  <textarea
                    ref={textareaRef}
                    className="preview-inline-textarea"
                    value={editing.draft}
                    onChange={(e) => {
                      const el = e.currentTarget
                      el.style.height = 'auto'
                      el.style.height = `${Math.max(44, el.scrollHeight)}px`
                      setEditing({ ...editing, draft: el.value })
                    }}
                    onBlur={() => commitEditing(false)}
                    onKeyDown={handleTextareaKeyDown}
                  />
                  <div className="preview-inline-hint">
                    Ctrl+Enter 完成 · Esc 取消 · Ctrl+S 保存
                  </div>
                </div>
              )
            }

            return (
              <div
                key={`${block.startLine}-${block.endLine}`}
                className={editable ? 'md-block md-block-editable' : 'md-block'}
                data-line={block.startLine}
                data-end-line={block.endLine}
                title={editable ? '双击编辑此段落' : undefined}
                onDoubleClick={editable ? (e) => handleDoubleClickBlock(block.startLine, block.endLine, e) : undefined}
                dangerouslySetInnerHTML={{ __html: block.html }}
              />
            )
          })
        )}
      </article>
    </div>
  )
}
