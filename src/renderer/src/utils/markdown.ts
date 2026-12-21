import { githubSyntax, type GitHubBlock, type GitHubInline } from './github'
import DOMPurify from 'dompurify'
import hljs from 'highlight.js'
import katex from 'katex'
import { Marked, type Links, type TokenizerAndRendererExtension, type Tokens } from 'marked'

export interface RenderedMarkdownBlock {
  startLine: number
  endLine: number
  html: string
}

export const ALERT_LABELS: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution'
}

// Allow only checkbox inputs (from GFM task lists)
DOMPurify.addHook('uponSanitizeElement', (node) => {
  if (node instanceof HTMLInputElement) {
    if (node.getAttribute('type')?.toLowerCase() !== 'checkbox') {
      node.remove()
      return
    }
    node.removeAttribute('disabled')
  }
})

const blockMathExtension: TokenizerAndRendererExtension = {
  name: 'blockMath',
  level: 'block',
  start(src: string) {
    return src.indexOf('$$')
  },
  tokenizer(src: string) {
    const match = src.match(/^\$\$\s*\n?([\s\S]+?)\n?\$\$(?:\n+|$)/)
    if (!match) return undefined
    return {
      type: 'blockMath',
      raw: match[0],
      text: match[1].trim()
    }
  },
  renderer(token) {
    const tex = 'text' in token && typeof token.text === 'string' ? token.text : ''
    const rendered = katex.renderToString(tex, {
      displayMode: true,
      throwOnError: false
    })
    return `<div class="katex-block">${rendered}</div>\n`
  }
}

const inlineMathExtension: TokenizerAndRendererExtension = {
  name: 'inlineMath',
  level: 'inline',
  start(src: string) {
    return src.indexOf('$')
  },
  tokenizer(src: string) {
    const match = src.match(/^\$(?!\$)([^$\n]+?)\$(?!\d)/)
    if (!match) return undefined
    const tex = inlineMathSource(match[1])
    if (!tex) return undefined
    return {
      type: 'inlineMath',
      raw: match[0],
      text: tex
    }
  },
  renderer(token) {
    const tex = 'text' in token && typeof token.text === 'string' ? token.text : ''
    return katex.renderToString(tex, {
      displayMode: false,
      throwOnError: false
    })
  }
}

export function inlineMathSource(source: string): string {
  const tex = source.trim()
  return tex.length > 1 && tex.startsWith('`') && tex.endsWith('`') ? tex.slice(1, -1) : tex
}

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

export function anchorCandidates(hash: string): string[] {
  const raw = hash.replace(/^#/, '')
  let id = raw
  try { id = decodeURIComponent(raw) } catch { /* literal percent sign */ }
  const slug = slugifyHeading(id)
  return [...new Set([id, slug, slug.replace(/-{2,}/g, '-')].filter(Boolean))]
}

export function anchorSelector(id: string): string {
  const value = CSS.escape(id)
  return `[id="${value}"], a[name="${value}"]`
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

// Live tables share the document's link destinations and footnote numbering.
export function applyGitHubInline(content: string, inline: GitHubInline[], start = 0): string {
  let pos = 0
  let text = ''
  for (const item of inline) {
    if (item.autolink || item.from < start || item.to > start + content.length) continue
    text += content.slice(pos, item.from - start)
    if (item.id) {
      text += `<sup id="${item.id}"><a href="${item.href}">${item.text}</a></sup>`
    } else if (item.emoji) {
      text += item.text
    } else {
      text += `<a href="${escapeAttr(item.href!)}">${escapeHtml(item.text)}</a>`
    }
    pos = item.to - start
  }
  return text + content.slice(pos)
}

export function renderMarkdownBlocks(
  content: string,
  currentFilePath: string | null,
  repository?: string,
  parentLinks?: Links
): RenderedMarkdownBlock[] {
  const syntax = githubSyntax(content, repository)
  const links = parentLinks ? { ...parentLinks, ...syntax.links } : syntax.links
  const result: RenderedMarkdownBlock[] = []
  const slugs = new Map<string, number>()
  let pos = 0
  let line = 1
  let index = 0
  function renderUntil(end: number) {
    if (pos === end) return
    const first = index
    while (index < syntax.inline.length && syntax.inline[index].from < end) index++
    const text = applyGitHubInline(content.slice(pos, end), syntax.inline.slice(first, index), pos)
    for (const block of renderSection(text, currentFilePath, slugs, links)) {
      result.push({ ...block, startLine: line + block.startLine - 1, endLine: line + block.endLine - 1 })
    }
    line += text.split('\n').length - 1
    pos = end
  }
  for (const block of syntax.blocks) {
    renderUntil(block.from)
    const startLine = line
    line += content.slice(block.from, block.to).split('\n').length - 1
    result.push({ startLine, endLine: line, html: renderGitHubBlock(block, syntax.notes, currentFilePath, repository, links) })
    pos = block.to
  }
  renderUntil(content.length)
  return result
}

export function renderGitHubBlock(
  block: GitHubBlock,
  notes: ReturnType<typeof githubSyntax>['notes'],
  filePath: string | null,
  repository: string | undefined,
  links: Links
): string {
  const body = renderMarkdownBlocks(block.body, filePath, repository, links).map(b => b.html).join('')
  if (block.note) {
    const { number, references } = notes.get(block.note)!
    const links = Array.from({ length: references }, (_, i) =>
      `<a href="#fnref-${number}-${i + 1}" aria-label="返回引用 ${i + 1}">↩${references > 1 ? i + 1 : ''}</a>`
    ).join(' ')
    return `<div class="gh-note" id="fn-${number}"><strong>${number}.</strong><div>${body}</div>${links}</div>`
  }
  const summary = new Marked().parseInline(block.summary ?? '') as string
  return `<details${block.open ? ' open' : ''}><summary>${DOMPurify.sanitize(summary, {
    ALLOWED_TAGS: ['strong', 'em', 'code', 'b', 'i', 's'], ALLOWED_ATTR: []
  })}</summary>${body}</details>`
}

export function renderSection(
  content: string,
  currentFilePath: string | null,
  slugCounts: Map<string, number>,
  links: Links
): RenderedMarkdownBlock[] {

  const renderer = new Marked({
    gfm: true,
    breaks: false
  })

  renderer.use({
    extensions: [blockMathExtension, inlineMathExtension],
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
        if (language === 'math') {
          const rendered = katex.renderToString(text, { displayMode: true, throwOnError: false })
          return `<div class="katex-block">${rendered}</div>\n`
        }
        if (language === 'mermaid') {
          return `<div class="mermaid-block" data-mermaid="${escapeAttr(text)}"><pre class="mermaid-source">${escapeHtml(text)}</pre></div>\n`
        }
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

  const lexer = new renderer.Lexer(renderer.defaults)
  Object.assign(lexer.tokens.links, links)
  const tokens = lexer.lex(content)
  let currentLine = 1
  let cursor = 0
  const blocks: RenderedMarkdownBlock[] = []

  for (const token of tokens) {
    // Reference definitions are consumed by Marked without emitting a token.
    if (!content.startsWith(token.raw, cursor)) {
      const next = content.indexOf(token.raw, cursor)
      if (next >= 0) {
        currentLine += content.slice(cursor, next).split('\n').length - 1
        cursor = next
      }
    }
    cursor += token.raw.length
    const startLine = currentLine
    const lineBreaks = token.raw.match(/\n/g)?.length ?? 0
    currentLine += lineBreaks

    if (token.type === 'space') continue

    const trimmedRaw = token.raw.replace(/\n+$/, '')
    const blockLines = trimmedRaw.length > 0 ? trimmedRaw.split('\n').length : 1
    const endLine = startLine + blockLines - 1

    const singleList = Object.assign([token], { links: tokens.links })
    const rawBlockHtml = renderer.parser(singleList)
    const sanitized = DOMPurify.sanitize(rawBlockHtml, {
      USE_PROFILES: { html: true, mathMl: true },
      ALLOWED_URI_REGEXP:
        /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|mdedit-local):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
      FORBID_TAGS: [
        'script',
        'style',
        'iframe',
        'object',
        'embed',
        'form',
        'textarea',
        'button',
        'select'
      ],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur']
    })

    blocks.push({ startLine, endLine, html: sanitized })
  }

  return blocks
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
