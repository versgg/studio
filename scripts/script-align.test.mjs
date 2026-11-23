// A voiceover's heard words spelled as its script writes them (apps/desktop/src/shared/script-align.ts): node --test scripts/script-align.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { alignToScript, wordsIn, wordsOfChars } from '../apps/desktop/src/shared/script-align.ts'

const heard = (text) => text.split(' ').map((t, i) => ({ text: t, start: i * 0.5, end: i * 0.5 + 0.4 }))

test('a misheard word takes the script’s spelling, at the time it was heard', () => {
  const out = alignToScript(heard('Det här är vår nya mossa. Köp den i dag'), 'Det här är vår nya mössa. Köp den i dag på butiken.')
  assert.equal(out.map((w) => w.text).join(' '), 'Det här är vår nya mössa. Köp den i dag')
  assert.equal(out[4].start, 2)
})

test('words the script hasn’t got stay as heard; words not heard are left out', () => {
  const out = alignToScript(heard('Hej allihop nu kör vi'), 'Hej nu kör vi igen')
  assert.equal(out.map((w) => w.text).join(' '), 'Hej allihop nu kör vi')
})

test('a piece of a cut voiceover says the words whose middles are in it', () => {
  const words = heard('ett två tre fyra fem')
  assert.deepEqual(wordsIn(words, 0.9, 2.1).map((w) => w.text), ['tre', 'fyra'])
})

test('words from ElevenLabs’ character times', () => {
  const chars = [...'Hej då!']
  const starts = chars.map((_, i) => i * 0.1)
  const ends = chars.map((_, i) => i * 0.1 + 0.08)
  assert.deepEqual(wordsOfChars(chars, starts, ends).map((w) => [w.text, w.start, Math.round(w.end * 100) / 100]), [['Hej', 0, 0.28], ['då!', 0.4, 0.68]])
})
