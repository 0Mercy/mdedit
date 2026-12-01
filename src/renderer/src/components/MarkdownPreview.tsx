import { useEffect, useMemo, useRef, type MouseEvent, type MutableRefObject } from 'react'
import { renderMarkdown, slugifyHeading } from '../utils/markdown'

interface MarkdownPreviewProps {
  content: string
  filePath: string | null
  onOpenRelativeLink: (href: string) => void
  onNotify: (message: string) => void
  scrollerRef?: MutableRefObject<HTMLElement | null>
  onScrollRatio?: (ratio: number) => void
}

export function MarkdownPreview({
  content,
  filePath,
  onOpenRelativeLink,
  onNotify,
  scrollerRef,
  onScrollRatio
}: MarkdownPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!scrollerRef) return
    scrollerRef.current = containerRef.current
    return () => {
      scrollerRef.current = null
    }
  }, [scrollerRef])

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
    if (!el || !onScrollRatio) return
    const maxScroll = el.scrollHeight - el.clientHeight
    const ratio = maxScroll > 0 ? el.scrollTop / maxScroll : 0
    onScrollRatio(ratio)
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
