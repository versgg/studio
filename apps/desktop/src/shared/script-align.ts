// The words a voiceover says, spelled as its script writes them, at the times they were heard:
// a Studio voiceover keeps its script beside it (`.script.txt`) but not when each word is said,
// so it's heard (main/voice-read.ts) and the heard words are lined up with the script. Words the
// transcript server misheard (a brand name, most often) take the script's spelling.

type Word = { text: string; start: number; end: number }

const norm = (w: string) =>
  w
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, '')

/** The script's words (ElevenLabs' [audio tags] left out), with their punctuation. */
export const scriptWords = (script: string) =>
  script
    .replace(/\[[^\]]*\]/g, ' ')
    .split(/\s+/)
    .filter((w) => norm(w))

/**
 * Heard words lined up with the script (the longest run of the same words in order); between two
 * matches, as many heard words as script words are taken as the script's (misheard), one by one.
 * Heard words the script hasn't got stay as heard; script words not heard are left out (no time).
 */
export function alignToScript(heard: Word[], script: string): Word[] {
  const s = scriptWords(script)
  const h = heard.map((w) => norm(w.text))
  const n = h.length
  const m = s.length
  if (!n || !m) return heard
  const sn = s.map(norm)
  // Longest common subsequence of the normalised words.
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = h[i] === sn[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const pairs: [number, number][] = []
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (h[i] === sn[j]) {
      pairs.push([i, j])
      i++
      j++
    } else if (L[i + 1][j] >= L[i][j + 1]) i++
    else j++
  }
  const out = heard.map((w) => ({ ...w }))
  const take = (i: number, j: number) => (out[i].text = s[j])
  for (const [i, j] of pairs) take(i, j)
  // Between matches (and before the first, after the last): equal counts are misheard words.
  const bounds: [number, number][] = [[-1, -1], ...pairs, [n, m]]
  for (let k = 0; k + 1 < bounds.length; k++) {
    const [i0, j0] = bounds[k]
    const [i1, j1] = bounds[k + 1]
    if (i1 - i0 === j1 - j0) for (let d = 1; d < i1 - i0; d++) take(i0 + d, j0 + d)
  }
  return out
}

/** The words a stretch of a file plays (by their middles), as one line of text. */
export function wordsIn(words: Word[], fromS: number, toS: number): Word[] {
  return words.filter((w) => {
    const mid = (w.start + w.end) / 2
    return mid >= fromS && mid < toS
  })
}

/** Words from ElevenLabs' character times (with-timestamps): each word's first and last letters. */
export function wordsOfChars(chars: string[], starts: number[], ends: number[]): Word[] {
  const out: Word[] = []
  let w = ''
  let ws = 0
  let we = 0
  for (let i = 0; i <= chars.length; i++) {
    const ch = i < chars.length ? chars[i] : ' '
    if (/\s/.test(ch)) {
      if (w) out.push({ text: w, start: ws, end: we })
      w = ''
    } else {
      if (!w) ws = starts[i] ?? 0
      w += ch
      we = ends[i] ?? ws
    }
  }
  return out
}
