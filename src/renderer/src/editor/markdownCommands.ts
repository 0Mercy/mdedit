import type { Command, EditorView } from '@codemirror/view'

export interface SlashCommand {
  id: string
  label: string
  hint: string
  keywords: string[]
  group: string
  snippet: string
  cursorOffset: number
}

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    id: 'h1',
    label: '一级标题',
    hint: '# 标题',
    keywords: ['h1', 'heading', 'biaoti', '一级标题'],
    group: '文本块',
    snippet: '# ',
    cursorOffset: 2
  },
  {
    id: 'h2',
    label: '二级标题',
    hint: '## 标题',
    keywords: ['h2', 'heading', 'biaoti', '二级标题'],
    group: '文本块',
    snippet: '## ',
    cursorOffset: 3
  },
  {
    id: 'h3',
    label: '三级标题',
    hint: '### 标题',
    keywords: ['h3', 'heading', 'biaoti', '三级标题'],
    group: '文本块',
    snippet: '### ',
    cursorOffset: 4
  },
  {
    id: 'bullet',
    label: '无序列表',
    hint: '- 列表项',
    keywords: ['ul', 'bullet', 'list', 'liebiao', '无序列表'],
    group: '列表',
    snippet: '- ',
    cursorOffset: 2
  },
  {
    id: 'ordered',
    label: '有序列表',
    hint: '1. 列表项',
    keywords: ['ol', 'ordered', 'number', 'list', '有序列表'],
    group: '列表',
    snippet: '1. ',
    cursorOffset: 3
  },
  {
    id: 'task',
    label: '任务列表',
    hint: '- [ ] 待办事项',
    keywords: ['todo', 'task', 'checkbox', 'renwu', '任务'],
    group: '列表',
    snippet: '- [ ] ',
    cursorOffset: 6
  },
  {
    id: 'quote',
    label: '引用',
    hint: '> 引用内容',
    keywords: ['quote', 'blockquote', 'yinyong', '引用'],
    group: '块级元素',
    snippet: '> ',
    cursorOffset: 2
  },
  {
    id: 'code',
    label: '代码块',
    hint: '``` 代码块',
    keywords: ['code', 'fence', 'daima', '代码块'],
    group: '块级元素',
    snippet: '```\n\n```',
    cursorOffset: 4
  },
  {
    id: 'table',
    label: '表格',
    hint: '| 列1 | 列2 |',
    keywords: ['table', 'biaoge', '表格'],
    group: '块级元素',
    snippet: '| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |',
    cursorOffset: 2
  },
  {
    id: 'divider',
    label: '分割线',
    hint: '---',
    keywords: ['hr', 'divider', 'line', 'fengexian', '分割线'],
    group: '块级元素',
    snippet: '---\n',
    cursorOffset: 4
  },
  {
    id: 'note',
    label: '提示块 (Note)',
    hint: '> [!NOTE]',
    keywords: ['note', 'callout', 'alert', 'tishi', '提示'],
    group: '提示块',
    snippet: '> [!NOTE]\n> ',
    cursorOffset: 12
  },
  {
    id: 'tip',
    label: '技巧块 (Tip)',
    hint: '> [!TIP]',
    keywords: ['tip', 'callout', 'alert', 'jiqiao', '技巧'],
    group: '提示块',
    snippet: '> [!TIP]\n> ',
    cursorOffset: 11
  },
  {
    id: 'warning',
    label: '警告块 (Warning)',
    hint: '> [!WARNING]',
    keywords: ['warning', 'callout', 'alert', 'jinggao', '警告'],
    group: '提示块',
    snippet: '> [!WARNING]\n> ',
    cursorOffset: 15
  },
  {
    id: 'math',
    label: '数学公式块',
    hint: '$$ LaTeX $$',
    keywords: ['math', 'latex', 'katex', 'gongshi', '公式'],
    group: '公式与图表',
    snippet: '$$\n\n$$',
    cursorOffset: 3
  },
  {
    id: 'mermaid-flow',
    label: 'Mermaid 流程图',
    hint: 'flowchart TD',
    keywords: ['mermaid', 'flowchart', 'diagram', 'liuchengtu', '流程图'],
    group: '公式与图表',
    snippet: '```mermaid\nflowchart TD\n  A[开始] --> B[结束]\n```',
    cursorOffset: 26
  },
  {
    id: 'mermaid-seq',
    label: 'Mermaid 时序图',
    hint: 'sequenceDiagram',
    keywords: ['mermaid', 'sequence', 'diagram', 'shixutu', '时序图'],
    group: '公式与图表',
    snippet: '```mermaid\nsequenceDiagram\n  用户->>系统: 请求\n  系统-->>用户: 响应\n```',
    cursorOffset: 29
  },
  {
    id: 'link',
    label: '超链接',
    hint: '[文本](https://)',
    keywords: ['link', 'url', 'lianjie', '链接'],
    group: '行内插入',
    snippet: '[链接文本](https://)',
    cursorOffset: 1
  },
  {
    id: 'image',
    label: '本地图片',
    hint: '![描述](./assets/)',
    keywords: ['image', 'img', 'tupian', '图片'],
    group: '行内插入',
    snippet: '![图片描述](./assets/)',
    cursorOffset: 2
  }
]

export function filterSlashCommands(query: string): SlashCommand[] {
  const q = query.trim().toLowerCase()
  if (!q) return SLASH_COMMANDS
  return SLASH_COMMANDS.filter(
    (cmd) =>
      cmd.label.toLowerCase().includes(q) ||
      cmd.hint.toLowerCase().includes(q) ||
      cmd.keywords.some((kw) => kw.toLowerCase().includes(q))
  )
}

/**
 * Pure line-continuation computation used by Enter key handler.
 * Returns null if normal Enter behavior should apply.
 */
export function computeSmartEnterContinuation(lineText: string): {
  mode: 'continue' | 'exit'
  prefix?: string
} | null {
  // Task list item
  const taskMatch = lineText.match(/^(\s*)([-*+]|(\d+)([.)]))(\s+\[[ xX]\]\s+)(.*)$/)
  if (taskMatch) {
    const [, indent, bullet, numStr, punct, , body] = taskMatch
    if (body.trim() === '') return { mode: 'exit' }
    if (numStr) {
      return { mode: 'continue', prefix: `${indent}${Number(numStr) + 1}${punct ?? '.'} [ ] ` }
    }
    return { mode: 'continue', prefix: `${indent}${bullet} [ ] ` }
  }

  // Ordered list item
  const olMatch = lineText.match(/^(\s*)(\d+)([.)]\s+)(.*)$/)
  if (olMatch) {
    const [, indent, numStr, punct, body] = olMatch
    if (body.trim() === '') return { mode: 'exit' }
    return { mode: 'continue', prefix: `${indent}${Number(numStr) + 1}${punct}` }
  }

  // Bullet list item
  const ulMatch = lineText.match(/^(\s*[-*+]\s+)(.*)$/)
  if (ulMatch) {
    const [, prefix, body] = ulMatch
    if (body.trim() === '') return { mode: 'exit' }
    return { mode: 'continue', prefix }
  }

  // Blockquote line (skip GFM alert header line `> [!NOTE]`)
  const quoteMatch = lineText.match(/^(\s*(?:>\s?)+)(.*)$/)
  if (quoteMatch) {
    const [, prefix, body] = quoteMatch
    if (body.trim() === '') return { mode: 'exit' }
    const normalizedPrefix = prefix.endsWith(' ') ? prefix : `${prefix} `
    return { mode: 'continue', prefix: normalizedPrefix }
  }

  return null
}

export function toggleInlineWrap(view: EditorView, marker: string): boolean {
  const { from, to } = view.state.selection.main
  const doc = view.state.doc
  const len = marker.length
  const selected = doc.sliceString(from, to)

  // Case 1: selection itself includes outer markers
  if (selected.length >= len * 2 && selected.startsWith(marker) && selected.endsWith(marker)) {
    const inner = selected.slice(len, selected.length - len)
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: { anchor: from, head: from + inner.length }
    })
    return true
  }

  // Case 2: markers sit immediately outside selection
  if (from >= len && to + len <= doc.length) {
    const before = doc.sliceString(from - len, from)
    const after = doc.sliceString(to, to + len)
    if (before === marker && after === marker) {
      view.dispatch({
        changes: [
          { from: from - len, to: from, insert: '' },
          { from: to, to: to + len, insert: '' }
        ],
        selection: { anchor: from - len, head: to - len }
      })
      return true
    }
  }

  // Case 3: wrap selection (or insert empty markers and place cursor inside)
  const insert = `${marker}${selected}${marker}`
  view.dispatch({
    changes: { from, to, insert },
    selection: selected
      ? { anchor: from + len, head: from + len + selected.length }
      : { anchor: from + len }
  })
  return true
}

export function insertMarkdownLink(view: EditorView): boolean {
  const { from, to } = view.state.selection.main
  const selected = view.state.doc.sliceString(from, to)
  if (selected) {
    const insert = `[${selected}](https://)`
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + selected.length + 3, head: from + insert.length - 1 }
    })
  } else {
    const insert = '[](https://)'
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + 1 }
    })
  }
  return true
}

export function setHeadingLevel(view: EditorView, level: 0 | 1 | 2 | 3 | 4 | 5 | 6): boolean {
  const { from, to } = view.state.selection.main
  const doc = view.state.doc
  const line = doc.lineAt(from)
  const endLine = doc.lineAt(to)
  const changes: { from: number; to: number; insert: string }[] = []

  for (let ln = line.number; ln <= endLine.number; ln++) {
    const l = doc.line(ln)
    const match = l.text.match(/^(#{1,6})\s+/)
    const existingLevel = match ? match[1].length : 0
    const prefixLen = match ? match[0].length : 0

    if (level === 0 || existingLevel === level) {
      if (prefixLen > 0) {
        changes.push({ from: l.from, to: l.from + prefixLen, insert: '' })
      }
    } else {
      changes.push({
        from: l.from,
        to: l.from + prefixLen,
        insert: `${'#'.repeat(level)} `
      })
    }
  }

  if (changes.length > 0) {
    view.dispatch({ changes })
  }
  return true
}

export function toggleTaskOnCurrentLine(view: EditorView): boolean {
  const { from } = view.state.selection.main
  const line = view.state.doc.lineAt(from)

  const taskMatch = line.text.match(/^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\](?:\s|$))/)
  if (taskMatch) {
    const markPos = line.from + taskMatch[1].length
    const nextMark = taskMatch[2] === ' ' ? 'x' : ' '
    view.dispatch({
      changes: { from: markPos, to: markPos + 1, insert: nextMark }
    })
    return true
  }

  const listMatch = line.text.match(/^(\s*(?:[-*+]|\d+[.)])\s+)/)
  if (listMatch) {
    const insertPos = line.from + listMatch[1].length
    view.dispatch({
      changes: { from: insertPos, to: insertPos, insert: '[ ] ' }
    })
    return true
  }

  view.dispatch({
    changes: { from: line.from, to: line.from, insert: '- [ ] ' }
  })
  return true
}

export const handleSmartEnter: Command = (view) => {
  const sel = view.state.selection.main
  if (!sel.empty) return false

  const line = view.state.doc.lineAt(sel.head)
  // Only apply smart continuation when cursor is at/after the line prefix
  const result = computeSmartEnterContinuation(line.text)
  if (!result) return false

  if (result.mode === 'exit') {
    view.dispatch({
      changes: { from: line.from, to: line.to, insert: '' },
      selection: { anchor: line.from }
    })
    return true
  }

  if (result.prefix) {
    const afterCursor = view.state.doc.sliceString(sel.head, line.to)
    // If cursor is inside prefix before text, don't split weirdly—just check cursor >= line.from + 2
    if (sel.head === line.from) return false
    const insert = `\n${result.prefix}`
    view.dispatch({
      changes: { from: sel.head, to: sel.head, insert },
      selection: { anchor: sel.head + insert.length }
    })
    void afterCursor
    return true
  }

  return false
}

export function indentListCommand(outdent: boolean): Command {
  return (view) => {
    const sel = view.state.selection.main
    const doc = view.state.doc
    const startLine = doc.lineAt(sel.from).number
    const endLine = doc.lineAt(sel.to).number

    const changes: { from: number; to: number; insert: string }[] = []
    let anyListLine = false

    for (let ln = startLine; ln <= endLine; ln++) {
      const l = doc.line(ln)
      if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(l.text)) {
        anyListLine = true
        if (outdent) {
          const spaces = l.text.match(/^ {1,2}/)?.[0].length ?? 0
          if (spaces > 0) {
            changes.push({ from: l.from, to: l.from + spaces, insert: '' })
          }
        } else {
          changes.push({ from: l.from, to: l.from, insert: '  ' })
        }
      }
    }

    if (!anyListLine) return false
    if (changes.length > 0) {
      view.dispatch({ changes })
    }
    return true
  }
}
