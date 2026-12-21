import { nameToEmoji } from 'gemoji'
import { Marked, type Links } from 'marked'

export interface GitHubBlock {
  from: number
  to: number
  body: string
  summary?: string
  open?: boolean
  note?: string
}

export interface GitHubInline {
  from: number
  to: number
  text: string
  href?: string
  id?: string
  autolink?: boolean
  emoji?: boolean
}

export function githubSyntax(source: string, repository?: string) {
  const blocks: GitHubBlock[] = []
  const inline: GitHubInline[] = []
  // Keep references available across disclosure, footnote and table boundaries.
  const links: Links = /^ {0,3}\[(?!\^)[^\]\n]+\]:/m.test(source)
    ? new Marked().lexer(source).links
    : Object.create(null)
  const notes = new Map<string, { number: number; references: number }>()
  const lines = source.split('\n')
  let offset = 0
  let fence = ''
  let detailsStart = -1
  let depth = 0
  const excluded: { from: number; to: number }[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const from = offset
    offset += line.length + 1
    if (fence) {
      const end = line.match(/^ {0,3}(`+|~+)\s*$/)
      if (end?.[1].startsWith(fence)) fence = ''
      excluded.push({ from, to: offset })
      continue
    }
    const start = line.match(/^ {0,3}(`{3,}|~{3,})/)
    if (start) {
      fence = start[1]
      excluded.push({ from, to: offset })
      continue
    }
    if (!depth && /^ {0,3}<details(?:\s|>)/i.test(line)) detailsStart = from
    if (detailsStart >= 0) {
      for (const tag of line.matchAll(/<\/?details\b[^>]*>/gi)) {
        depth += tag[0][1] === '/' ? -1 : 1
      }
      if (depth <= 0) {
        const raw = source.slice(detailsStart, offset - 1)
        const match = raw.match(/^\s*<details\b([^>]*)>([\s\S]*)<\/details>\s*$/i)
        if (match) {
          const summary = match[2].match(/^\s*<summary\b[^>]*>([\s\S]*?)<\/summary>/i)
          blocks.push({ from: detailsStart, to: offset - 1, open: /\bopen\b/i.test(match[1]),
            summary: summary?.[1] ?? '详情', body: match[2].slice(summary?.[0].length ?? 0).trim() })
        }
        depth = 0
        detailsStart = -1
      }
      continue
    }
    if (/^(?: {4}|\t)/.test(line) && (i === 0 || !lines[i - 1].trim() ||
        excluded.at(-1)?.to === from)) {
      excluded.push({ from, to: offset })
      continue
    }
    const def = line.match(/^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/)
    if (def && !notes.has(def[1])) {
      let body = def[2]
      while (i + 1 < lines.length) {
        const next = lines[i + 1]
        if (!/^(?: {2,}|\t)/.test(next) &&
            !(next === '' && /^(?: {2,}|\t)/.test(lines[i + 2] ?? ''))) break
        body += '\n' + next.replace(/^(?: {2,4}|\t)/, '')
        offset += next.length + 1
        i++
      }
      notes.set(def[1], { number: 0, references: 0 })
      blocks.push({ from, to: offset - 1, note: def[1], body })
    }
  }

  const skip = [...excluded, ...blocks].sort((a, b) => a.from - b.from)
  let number = 0
  for (const { match, from } of inlineMatches(source, skip)) {
    const [raw, , label, emoji, user, team, repo, issue] = match
    const item = { from, to: from + raw.length, text: raw }
    if (label) {
      const note = notes.get(label)
      if (!note) continue
      if (!note.number) note.number = ++number
      note.references++
      inline.push({ ...item, text: String(note.number), id: `fnref-${note.number}-${note.references}`, href: '#fn-' + note.number })
    } else if (emoji && Object.hasOwn(nameToEmoji, emoji)) {
      inline.push({ ...item, text: nameToEmoji[emoji], emoji: true })
    } else if (user) {
      inline.push({ ...item, href: 'https://github.com/' + (team ? `orgs/${user}/teams/${team}` : user) })
    } else if (issue && (repo || repository)) {
      inline.push({ ...item, href: `https://github.com/${repo ?? repository}/issues/${issue}` })
    } else if (/^(?:https?:\/\/|www\.)/i.test(raw) || /^[\w.+-]+@/.test(raw)) {
      let text = raw.replace(/[.,:;!?。，；！？”]+$/, '')
      const extra = text.split(')').length - text.split('(').length
      if (extra > 0) text = text.slice(0, text.length - Math.min(extra, text.match(/\)+$/)?.[0].length ?? 0))
      const href = /^www\./i.test(text) ? 'http://' + text : /^https?:/i.test(text) ? text : 'mailto:' + text
      inline.push({ from, to: from + text.length, text, href, autolink: true })
    }
  }
  for (const note of notes.values()) if (!note.number) note.number = ++number
  return { blocks, inline, notes, links }
}

// Scan only ordinary text. Delimiters inside a fence must never swallow a later reference.
function* inlineMatches(source: string, skip: { from: number; to: number }[]) {
  const pattern = new RegExp([
    /\\.|(`+)[^\n]*?\1/.source,
    /<!--[^]*?-->|<(?:code|pre|a)\b[^>]*>[^]*?<\/(?:code|pre|a)>|<[^>\n]+>/.source,
    /!?\[[^\[\]\n]*\]\([^\n]*?\)|\$\$[^]*?\$\$|\$[^$\n]+\$/.source,
    /\[\^([^\]\s]+)\]|:([\w+-]+):/.source,
    /(?<![\w@./])@([a-z\d][a-z\d-]{0,38})(?:\/([\w-]+))?(?![\w-])/.source,
    /(?<![\w/])(?:(?:([a-z\d-]+\/[\w.-]+))?#|GH-)([1-9]\d*)\b/.source,
    /(?:https?:\/\/|www\.)[^\s<>"`]+|(?<![\w.+-])[\w.+-]+@[\w.-]+\.[a-z]{2,}/.source
  ].join('|'), 'gi')
  let start = 0
  for (const { from, to } of [...skip, { from: source.length, to: source.length }]) {
    if (from > start) {
      for (const match of source.slice(start, from).matchAll(pattern)) {
        yield { match, from: start + match.index }
      }
    }
    start = Math.max(start, to)
  }
}
