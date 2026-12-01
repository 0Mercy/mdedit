const TASK_LINE_RE = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\](?:\s|$))/
const FENCE_RE = /^\s*(?:```|~~~)/

/**
 * Toggle the N-th (0-based) GFM task list checkbox in raw Markdown,
 * ignoring lines inside fenced code blocks.
 */
export function toggleTaskCheckboxInMarkdown(content: string, taskIndex: number): string | null {
  if (taskIndex < 0) return null
  const lines = content.split('\n')
  let inFence = false
  let currentTask = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (FENCE_RE.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue

    const match = line.match(TASK_LINE_RE)
    if (!match) continue

    if (currentTask === taskIndex) {
      const nextMark = match[2] === ' ' ? 'x' : ' '
      lines[i] = line.replace(TASK_LINE_RE, `$1${nextMark}$3`)
      return lines.join('\n')
    }
    currentTask++
  }

  return null
}

/**
 * Extract 1-based inclusive line range [startLine, endLine] from Markdown content.
 */
export function extractMarkdownLineRange(
  content: string,
  startLine: number,
  endLine: number
): string {
  const lines = content.split('\n')
  const from = Math.max(0, startLine - 1)
  const to = Math.min(lines.length, Math.max(from + 1, endLine))
  return lines.slice(from, to).join('\n')
}

/**
 * Replace 1-based inclusive line range [startLine, endLine] with replacementText.
 */
export function replaceMarkdownLineRange(
  content: string,
  startLine: number,
  endLine: number,
  replacementText: string
): string {
  const lines = content.split('\n')
  const from = Math.max(0, startLine - 1)
  const count = Math.max(1, endLine - startLine + 1)
  const nextLines = replacementText.split('\n')
  lines.splice(from, count, ...nextLines)
  return lines.join('\n')
}
