// Layout of an answer for reading. Two jobs, both display only (grounding runs on the untouched answer first):
//   1. hide card, result and chart ids, which the model is told to write beside every number;
//   2. turn the little markdown a model writes (paragraphs, lists, headings, **bold**, table rows) into blocks.
// Only text is ever hidden: a number chip or a struck piece is kept as it is. Everything stays React text, never HTML.

import { plainKinds } from './cardWords'

const ID = String.raw`[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+:[A-Za-z0-9_:.*-]*[A-Za-z0-9_*]`
const LABELLED = String.raw`(?:cards?|result|chart|source)\b`
const SPACE = String.raw`[ \t\u00a0\u202f]*`
const CITATION = new RegExp(
  SPACE +
    '(?:' +
    [
      // [card ...], [result ...], [race.result:2024_1:VER], and the same in lenticular brackets
      String.raw`\[\s*(?:${LABELLED}|${ID})[^\]\n]{0,300}\]`,
      String.raw`【\s*(?:${LABELLED}|${ID})[^】\n]{0,300}】`,
      // (card race.result:2024_1:VER): ids and separators only, so no sentence in brackets is lost
      String.raw`\(\s*(?:(?:cards?|source)\s*:?\s+)?\x60?${ID}\x60?(?:\s*[,;]\s*(?:cards?\s+)?\x60?${ID}\x60?)*\s*\)`,
      // a bare id in the prose
      String.raw`(?:\b(?:cards?|source)\s*:?\s+)?\x60?\b${ID}\x60?`,
    ].join('|') +
    ')',
  'g',
)

/** [start, end) ranges of `answer` that are citations. */
export function citationSpans(answer: string): [number, number][] {
  return [...answer.matchAll(CITATION)].map((m) => [m.index, m.index + m[0].length])
}

export interface Segment {
  /** Index into the parts the segment came from. */
  part: number
  /** The text to show (a slice of a text part; the whole of any other part). */
  text: string
  bold: boolean
}

export interface Block {
  type: 'p' | 'h' | 'ul' | 'ol'
  /** A paragraph's or heading's lines, or a list's items. */
  lines: Segment[][]
  /** An ordered list's first number. */
  start?: number
}

interface Part {
  kind: string
  text: string
  /** The unit a number chip carries after its text. */
  tail?: string
}

const BULLET = /^\s*(?:[-*•]\s+)/
const NUMBERED = /^\s*(\d{1,2})[.)]\s+/
const HEADING = /^\s*#{1,6}\s+/

/** Split the parts of an answer into lines of segments, citations removed. */
function linesOf(answer: string, parts: readonly Part[]): Segment[][] {
  const spans = citationSpans(answer)
  const lines: Segment[][] = [[]]
  let bold = false
  let at = 0
  parts.forEach((p, part) => {
    const start = at
    at += p.text.length + (p.tail?.length ?? 0)
    if (p.kind !== 'text') {
      if (p.text) lines[lines.length - 1].push({ part, text: p.text, bold })
      return
    }
    let visible = ''
    let from = start
    for (const [a, b] of spans) {
      if (b <= from || a >= at) continue
      visible += answer.slice(from, Math.max(from, a))
      from = Math.min(at, b)
    }
    visible += answer.slice(from, at)
    visible.split('\n').forEach((line, i) => {
      if (i > 0) lines.push([])
      line.split('**').forEach((chunk, j) => {
        if (j > 0) bold = !bold
        const text = plainKinds(chunk.replace(/`/g, ''))
        if (text) lines[lines.length - 1].push({ part, text, bold })
      })
    })
  })
  return lines
}

const strip = (line: Segment[], rx: RegExp): Segment[] => line.map((s, i) => (i === 0 ? { ...s, text: s.text.replace(rx, '') } : s))

export function toBlocks(answer: string, parts: readonly Part[]): Block[] {
  const blocks: Block[] = []
  let open: Block | null = null
  const push = (type: Block['type'], line: Segment[], start?: number) => {
    if (!open || open.type !== type || type === 'h') {
      open = { type, lines: [], ...(start !== undefined ? { start } : {}) }
      blocks.push(open)
    }
    open.lines.push(line)
  }
  for (let line of linesOf(answer, parts)) {
    const flat = line.map((s) => s.text).join('')
    if (!flat.trim()) {
      open = null
      continue
    }
    if (/^\s*\|?[\s:|-]*-{3,}[\s:|-]*$/.test(flat)) continue // a table's divider row
    if (/^\s*\|.*\|\s*$/.test(flat)) {
      line = line.map((s, i) => {
        let text = s.text
        if (i === 0) text = text.replace(/^\s*\|\s*/, '')
        if (i === line.length - 1) text = text.replace(/\s*\|\s*$/, '')
        return { ...s, text: text.replace(/\s*\|\s*/g, ' · ') }
      })
      push('ul', line)
      continue
    }
    const first = line[0].text
    const numbered = NUMBERED.exec(first)
    if (HEADING.test(first)) push('h', strip(line, HEADING))
    else if (BULLET.test(first)) push('ul', strip(line, BULLET))
    else if (numbered) push('ol', strip(line, NUMBERED), Number(numbered[1]))
    else push('p', line)
  }
  return blocks
}
