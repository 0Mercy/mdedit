import type { SearchQuery } from '@codemirror/search'
import { Text as DocumentText } from '@codemirror/state'

// Map rendered text back to DOM ranges without modifying the preview's HTML.
// Inline formatting can divide one match across several text nodes.
export function previewMatches(container: HTMLElement, query: SearchQuery): Range[] {
  const nodes: { node: Text; start: number }[] = []
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  let text = ''
  let block: Element | null = null
  for (let current = walker.nextNode(); current; current = walker.nextNode()) {
    const node = current as Text
    const parent = node.parentElement
    if (!parent || !node.length || parent.closest('script, style, .katex-mathml, [hidden]')) continue
    const next = parent.closest('p, li, pre, h1, h2, h3, h4, h5, h6, td, th, summary, .md-block')
    if (block && block !== next) text += '\n'
    block = next
    nodes.push({ node, start: text.length })
    text += node.data
  }
  const ranges: Range[] = []
  const cursor = query.getCursor(DocumentText.of(text.split('\n')))
  let index = 0
  for (let match = cursor.next(); !match.done; match = cursor.next()) {
    const { from, to } = match.value
    if (from === to) continue
    while (index < nodes.length && nodes[index].start + nodes[index].node.length <= from) index++
    const start = nodes[index]
    if (!start || from < start.start) continue
    while (index + 1 < nodes.length && nodes[index + 1].start < to) index++
    const end = nodes[index]
    if (to > end.start + end.node.length) continue
    const range = document.createRange()
    range.setStart(start.node, from - start.start)
    range.setEnd(end.node, to - end.start)
    ranges.push(range)
  }
  return ranges
}

export function revealPreviewMatch(container: HTMLElement, range: Range) {
  for (let el = range.startContainer.parentElement; el && el !== container; el = el.parentElement) {
    if (el instanceof HTMLDetailsElement) el.open = true
  }
  const highlight = new Highlight(range)
  highlight.priority = 1
  CSS.highlights.set('find-current', highlight)
  const rect = range.getBoundingClientRect()
  const bounds = container.getBoundingClientRect()
  if (rect.top < bounds.top + 68 || rect.bottom > bounds.bottom) {
    container.scrollTop += rect.top - bounds.top - bounds.height / 2
  }
}
