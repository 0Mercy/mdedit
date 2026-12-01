import DOMPurify from 'dompurify'
import hljs from 'highlight.js'
import { Marked, type Tokens } from 'marked'

const ALERT_LABELS: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution'
}

// Allow only disabled checkbox inputs (from GFM task lists)
DOMPurify.addHook('uponSanitizeElement', (node) => {
  if (node instanceof HTMLInputElement) {
    if (node.getAttribute('type')?.toLowerCase() !== 'checkbox') {
      node.remove()
      return
    }
    node.setAttribute('disabled', '')
  }
})

function getDirName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/')
  const idx = normalized.lastIndexOf('/')
  return idx >= 0 ? filePath.slice(0, idx) : filePath
}

export function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-')
}

function isRemoteOrDataUrl(href: string): boolean {
  return /^(https?:|data:|blob:|mailto:)/i.test(href)
}

export function resolveLocalImageSrc(href: string, currentFilePath: string | null): string {
  if (!href || isRemoteOrDataUrl(href) || href.startsWith('mdedit-local://')) {
    return href
  }
  if (!currentFilePath) {
    return href
  }
  const baseDir = getDirName(currentFilePath)
  return `mdedit-local://asset?base=${encodeURIComponent(baseDir)}&src=${encodeURIComponent(href)}`
}

export function renderMarkdown(content: string, currentFilePath: string | null): string {
  const slugCounts = new Map<string, number>()

  const renderer = new Marked({
    gfm: true,
    breaks: false
  })

  renderer.use({
    renderer: {
      heading({ tokens, depth }: Tokens.Heading): string {
        const innerHtml = this.parser.parseInline(tokens)
        const plainText = tokens.map((t) => ('text' in t ? t.text : '')).join('')
        const baseSlug = slugifyHeading(plainText) || `section-${depth}`
        const count = slugCounts.get(baseSlug) ?? 0
        slugCounts.set(baseSlug, count + 1)
        const id = count === 0 ? baseSlug : `${baseSlug}-${count}`
        return `<h${depth} id="${escapeAttr(id)}">${innerHtml}</h${depth}>\n`
      },
      image({ href, title, text }: Tokens.Image): string {
        const resolved = resolveLocalImageSrc(href, currentFilePath)
        const titleAttr = title ? ` title="${escapeAttr(title)}"` : ''
        return `<img src="${escapeAttr(resolved)}" alt="${escapeAttr(text)}"${titleAttr} loading="lazy" />`
      },
      code({ text, lang }: Tokens.Code): string {
        const language = (lang ?? '').trim().split(/\s+/)[0].toLowerCase()
        if (language && hljs.getLanguage(language)) {
          const highlighted = hljs.highlight(text, { language }).value
          return `<pre><code class="hljs language-${escapeAttr(language)}">${highlighted}</code></pre>\n`
        }
        return `<pre><code class="hljs">${escapeHtml(text)}</code></pre>\n`
      },
      blockquote({ tokens }: Tokens.Blockquote): string {
        const inner = this.parser.parse(tokens)
        const alertMatch = inner.match(
          /^<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:<br\s*\/?>|\r?\n|\s)*([\s\S]*)/i
        )
        if (alertMatch) {
          const kind = alertMatch[1].toLowerCase()
          const label = ALERT_LABELS[kind] ?? alertMatch[1]
          const bodyHtml = `<p>${alertMatch[2]}`.replace(/^<p><\/p>/, '')
          return `<div class="markdown-alert markdown-alert-${kind}"><p class="markdown-alert-title">${label}</p>${bodyHtml}</div>\n`
        }
        return `<blockquote>\n${inner}</blockquote>\n`
      }
    }
  })

  const tokens = renderer.lexer(content)
  let currentLine = 1
  const htmlParts: string[] = []

  for (const token of tokens) {
    const startLine = currentLine
    const lineBreaks = token.raw.match(/\n/g)?.length ?? 0
    currentLine += lineBreaks

    if (token.type === 'space') continue

    const singleList = Object.assign([token], { links: tokens.links })
    const blockHtml = renderer.parser(singleList)
    htmlParts.push(`<div class="md-block" data-line="${startLine}">${blockHtml}</div>`)
  }

  const rawHtml = htmlParts.join('\n')

  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_URI_REGEXP:
      /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|mdedit-local):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'textarea', 'button', 'select'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur']
  })
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeHtml(val: string): string {
  return val.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
