import { useMemo, useRef, type MouseEvent } from 'react'
import { renderMarkdown, slugifyHeading } from '../utils/markdown'

interface MarkdownPreviewProps {
  content: string
  filePath: string | null
  onOpenRelativeLink: (href: string) => void
  onNotify: (message: string) => void
}

export function MarkdownPreview({
  content,
  filePath,
  onOpenRelativeLink,
  onNotify
}: MarkdownPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)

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

  return (
    <div ref={containerRef} className="preview-container" onClick={handleClick}>
      <article className="markdown-body" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}
