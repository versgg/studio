// Words a dub says in place of others (the Dub tab's "Swap words"): a clip made for one shop,
// dubbed for another, says and writes the new shop's name wherever the old one was. Claude is
// told each pair (`swapPrompt`), and its answer is put right here whatever it wrote
// (`swapTranslations`), so the result never rests on the model doing as told.
//
// How a name is found (`swapWords`): as a whole word, however it's capitalised, also inside a
// longer name ("Morrowby First Spoon"), with a genitive ending kept ("Morrowbys", "Morrowby's"),
// and a name of several words however they're joined ("First Spoon", "First-Spoon",
// "FirstSpoon", or over two lines). A match in capitals gives the new name in capitals (a
// title), unless the old name was typed in capitals itself. A new name already in the text is
// never changed by another pair, so swapping twice is the same as once, and a pair whose new
// name holds the old one ("Morrowby" → "Morrowby Nordic") doesn't grow.
//
// No imports: scripts/swap-words.test.mjs runs this file as it is.

export type WordSwap = { from: string; to: string }

const tidy = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** The list as typed, tidied: trimmed, no empty halves, no pair that changes nothing, each old name once (the first). */
export function cleanSwaps(swaps?: WordSwap[] | null): WordSwap[] {
  const out: WordSwap[] = []
  for (const s of swaps ?? []) {
    const from = tidy(s?.from)
    const to = tidy(s?.to)
    if (!from || !to || from === to) continue
    if (out.some((o) => o.from.toLowerCase() === from.toLowerCase())) continue
    out.push({ from, to })
  }
  return out
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
/** What may stand between a name's words: spaces, line breaks, hyphens, or nothing. */
const JOIN = '[\\s\\-\\u2010-\\u2015]*'
const body = (name: string) =>
  name
    .split(/[\s\-‐-―]+/)
    .filter(Boolean)
    .map(esc)
    .join(JOIN)
const EDGE = '[\\p{L}\\p{N}_]'
const capitals = (s: string) => s === s.toUpperCase() && s !== s.toLowerCase()

/** `text` with every old name replaced by its new one. */
export function swapWords(text: string, swaps?: WordSwap[] | null): string {
  const pairs = cleanSwaps(swaps)
  if (!pairs.length || !text) return text
  // Every new name is in the pattern too, matched and left as it is; longer names first.
  const names = [...pairs.map((p) => ({ name: p.to, pair: null as WordSwap | null })), ...pairs.map((p) => ({ name: p.from, pair: p as WordSwap | null }))]
    .filter((n) => body(n.name))
    .sort((a, b) => b.name.length - a.name.length || Number(!!a.pair) - Number(!!b.pair))
  if (!names.length) return text
  const re = new RegExp(`(?<!${EDGE})(?:${names.map((n) => `(${body(n.name)})`).join('|')})((?:['’:]?s)?)(?!${EDGE})`, 'giu')
  return text.replace(re, (whole: string, ...groups: unknown[]) => {
    const i = names.findIndex((_, k) => groups[k] !== undefined)
    const pair = names[i]?.pair
    if (!pair) return whole
    const found = String(groups[i])
    const ending = String(groups[names.length] ?? '')
    return (capitals(found) && !capitals(pair.from) ? pair.to.toUpperCase() : pair.to) + ending
  })
}

/** The line that tells Claude the pairs ('' with none). It goes beside the rule to keep names, and wins over it for these. */
export function swapPrompt(swaps?: WordSwap[] | null): string {
  const pairs = cleanSwaps(swaps)
  if (!pairs.length) return ''
  return (
    `Names changed for this version, in every translation: use ${pairs.map((p) => `${JSON.stringify(p.to)} in place of ${JSON.stringify(p.from)}`).join('; ')}. ` +
    'Do it wherever the old name appears, however it is spelled or capitalised and also inside a longer name, and fit the sentence around the new name. ' +
    'For these names this comes before the rule to keep brand and product names; every other name is kept as that rule says.'
  )
}

/**
 * Claude's translations with every old name replaced: what a dub says (its sentences) and what
 * it draws (texts edited in; filmed text and pieces of another text aren't drawn, so they stay).
 * A translation written in the review (`edited`) stays exactly as written. Items that don't
 * change come back as the same objects.
 */
export function swapTranslations<T extends { translation: string; kind?: string; edited?: boolean }>(items: T[], swaps?: WordSwap[] | null): T[] {
  const pairs = cleanSwaps(swaps)
  if (!pairs.length) return items
  return items.map((x) => {
    if (x.edited || (x.kind && x.kind !== 'edit')) return x
    const translation = swapWords(x.translation, pairs)
    return translation === x.translation ? x : { ...x, translation }
  })
}
