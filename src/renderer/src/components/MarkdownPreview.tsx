import { useEffect, useMemo, useRef, type MouseEvent, type MutableRefObject } from 'react'
import { renderMarkdown, slugifyHeading } from '../utils/markdown'

export interface PreviewScrollHandle {
  scrollToLine: (line: number, atBottom: boolean) => void
}

interface MarkdownPreviewProps {
  content: string
  filePath: string | null
  onOpenRelativeLink: (href: string) => void
  onNotify: (message: string) => void
  scrollHandleRef?: MutableRefObject<PreviewScrollHandle | null>
  onScrollLine?: (line: number, atBottom: boolean) => void
}

interface BlockAnchor {
  line: number
  top: number
}

function collectBlockAnchors(container: HTMLElement): BlockAnchor[] {
  const containerRect = container.getBoundingClientRect()
  const nodes = container.querySelectorAll<HTMLElement>('.md-block[data-line]')
  const anchors: BlockAnchor[] = []
  for (const node of nodes) {
    const line = Number(node.dataset.line)
    if (!Number.isFinite(line)) continue
    const top = node.getBoundingClientRect().top - containerRect.top + container.scrollTop
    anchors.push({ line, top })
  }
  return anchors
}

export function MarkdownPreview({
  content,
  filePath,
  onOpenRelativeLink,
  onNotify,
  scrollHandleRef,
  onScrollLine
}: MarkdownPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!scrollHandleRef) return
    scrollHandleRef.current = {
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

        const last = anchors[anchors.length - 1]
        const remainingTop = Math.max(0, maxScroll - last.top)
        const extraRatio = Math.min(1, (targetLine - last.line) / 20)
        container.scrollTop = last.top + extraRatio * remainingTop
      }
    }
    return () => {
      scrollHandleRef.current = null
    }
  }, [scrollHandleRef])

  const html = useMemo(() => renderMarkdown(content, filePath), [content, filePath])

  const scrollToAnchor = (hash: string) => {
    const container = containerRef.current
    if (!container) return
    const rawId = hash.startsWith('#') ? hash.slice(1) : hash
    let decodedId = rawId
    try {
      decodedId = decodeURIComponent(rawId)
    } catch {
      // Keep rawId if decoding fails
    }

    const candidates = [decodedId, slugifyHeading(decodedId)].filter(Boolean)
    for (const id of candidates) {
      const target = container.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`)
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
    }
    onNotify(`未找到标题锚点：#${decodedId}`)
  }

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null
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

  const handleScroll = () => {
    const el = containerRef.current
    if (!el || !onScrollLine) return
    const maxScroll = el.scrollHeight - el.clientHeight
    if (maxScroll <= 0 || el.scrollTop <= 0) {
      onScrollLine(1, false)
      return
    }
    if (el.scrollTop >= maxScroll - 2) {
      onScrollLine(Number.MAX_SAFE_INTEGER, true)
      return
    }

    const anchors = collectBlockAnchors(el)
    if (anchors.length === 0) return

    const top = el.scrollTop
    if (top <= anchors[0].top) {
      const ratio = anchors[0].top > 0 ? top / anchors[0].top : 0
      onScrollLine(1 + ratio * Math.max(0, anchors[0].line - 1), false)
      return
    }

    for (let i = 0; i < anchors.length - 1; i++) {
      const cur = anchors[i]
      const next = anchors[i + 1]
      if (top >= cur.top && top <= next.top) {
        const span = Math.max(1, next.top - cur.top)
        const t = (top - cur.top) / span
        onScrollLine(cur.line + t * (next.line - cur.line), false)
        return
      }
    }

    const last = anchors[anchors.length - 1]
    const remaining = Math.max(1, maxScroll - last.top)
    const extra = (top - last.top) / remaining
    onScrollLine(last.line + extra * 20, false)
  }

  return (
    <div
      ref={containerRef}
      className="preview-container"
      onClick={handleClick}
      onScroll={handleScroll}
    >
      <article className="markdown-body" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}
