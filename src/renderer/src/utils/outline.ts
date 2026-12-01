export interface OutlineItem {
  level: number
  text: string
  line: number
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*$/
const FENCE_RE = /^\s*(?:```|~~~)/

/**
 * Extract ATX headings (# to ######) with 1-based line numbers,
 * skipping lines inside fenced code blocks.
 */
export function extractOutline(content: string): OutlineItem[] {
  const lines = content.split('\n')
  const items: OutlineItem[] = []
  let inFence = false

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (FENCE_RE.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue

    const match = line.match(HEADING_RE)
    if (!match) continue

    const cleanText = match[2]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[`*_~]/g, '')
      .trim()

    if (cleanText) {
      items.push({
        level: match[1].length,
        text: cleanText,
        line: i + 1
      })
    }
  }

  return items
}
