// A dub says one name in place of another, every time (apps/desktop/src/shared/swap-words.ts): node --test scripts/swap-words.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanSwaps, swapPrompt, swapTranslations, swapWords } from '../apps/desktop/src/shared/swap-words.ts'

// The clip is another shop's ad for the same product: its name is said and written throughout.
const swaps = [{ from: 'Morrowby', to: 'Tindra Hem' }]

test('the old name is replaced where it stands as a word', () => {
  assert.equal(swapWords('Jag köpte setet från Morrowby till min son.', swaps), 'Jag köpte setet från Tindra Hem till min son.')
  assert.equal(swapWords('Morrowby, äntligen!', swaps), 'Tindra Hem, äntligen!')
})

test('however it is capitalised; a title in capitals stays in capitals', () => {
  assert.equal(swapWords('tack vare morrowby', swaps), 'tack vare Tindra Hem')
  assert.equal(swapWords('MorrowBy', swaps), 'Tindra Hem')
  assert.equal(swapWords('NYHET FRÅN MORROWBY', swaps), 'NYHET FRÅN TINDRA HEM')
})

test('a name the owner wrote in capitals is not a title: the new name comes as written', () => {
  assert.equal(swapWords('Nu hos MRB', [{ from: 'MRB', to: 'Tindra Hem' }]), 'Nu hos Tindra Hem')
})

test('inside a longer product name, a compound with a hyphen, and with a genitive ending', () => {
  assert.equal(swapWords('Morrowby First Spoon Set', swaps), 'Tindra Hem First Spoon Set')
  assert.equal(swapWords('Morrowby-setet', swaps), 'Tindra Hem-setet')
  assert.equal(swapWords('Morrowbys matset', swaps), 'Tindra Hems matset')
  assert.equal(swapWords("Morrowby's set and Morrowby’s spoon", swaps), "Tindra Hem's set and Tindra Hem’s spoon")
  assert.equal(swapWords('Morrowby:s set', swaps), 'Tindra Hem:s set')
})

test('another word that only contains the letters is left alone', () => {
  const art = [{ from: 'Art', to: 'Tindra' }]
  assert.equal(swapWords('The artist starts the cart', art), 'The artist starts the cart')
  assert.equal(swapWords('SuperMorrowby', swaps), 'SuperMorrowby')
})

test('a name of several words is found however its words are joined', () => {
  const set = [{ from: 'First Spoon', to: 'Första skeden' }]
  assert.equal(swapWords('Hela First Spoon är i silikon', set), 'Hela Första skeden är i silikon')
  assert.equal(swapWords('First-Spoon och FirstSpoon', set), 'Första skeden och Första skeden')
  assert.equal(swapWords('FIRST\nSPOON', set), 'FÖRSTA SKEDEN')
})

test('the longer name wins, and one swap never feeds another', () => {
  const both = [
    { from: 'Morrowby', to: 'Tindra Hem' },
    { from: 'Morrowby First Spoon', to: 'Första skeden från Tindra Hem' },
    { from: 'Tindra', to: 'Lykta' },
  ]
  assert.equal(swapWords('Jag älskar Morrowby First Spoon.', both), 'Jag älskar Första skeden från Tindra Hem.')
  assert.equal(swapWords('Morrowby och Tindra', both), 'Tindra Hem och Lykta')
})

test('swapping twice changes nothing more, also when the new name holds the old one', () => {
  const grows = [{ from: 'Morrowby', to: 'Morrowby Nordic' }]
  const once = swapWords('Morrowby är här. Morrowby Nordic också.', grows)
  assert.equal(once, 'Morrowby Nordic är här. Morrowby Nordic också.')
  assert.equal(swapWords(once, grows), once)
})

test('signs in a name are read as they are written', () => {
  assert.equal(swapWords('Now at C+B (really).', [{ from: 'C+B', to: 'Tindra' }]), 'Now at Tindra (really).')
  assert.equal(swapWords('Paid $& twice', [{ from: 'twice', to: '$&' }]), 'Paid $& $&')
})

test('no pairs, or text without the name: the text as it was', () => {
  assert.equal(swapWords('Morrowby', []), 'Morrowby')
  assert.equal(swapWords('Morrowby', undefined), 'Morrowby')
  assert.equal(swapWords('Ingenting här', swaps), 'Ingenting här')
})

test('the list as typed is tidied: blanks, halves, repeats and no-ops go', () => {
  assert.deepEqual(
    cleanSwaps([
      { from: '  Morrowby ', to: ' Tindra\n Hem ' },
      { from: '', to: 'Tindra' },
      { from: 'Spoon', to: '  ' },
      { from: 'morrowby', to: 'Lykta' },
      { from: 'Same', to: 'Same' },
    ]),
    [{ from: 'Morrowby', to: 'Tindra Hem' }],
  )
  assert.deepEqual(cleanSwaps(undefined), [])
  assert.deepEqual(cleanSwaps(null), [])
})

test('Claude is told each pair, and that it wins over keeping names', () => {
  const p = swapPrompt([...swaps, { from: 'First Spoon', to: 'Första skeden' }])
  assert.match(p, /"Tindra Hem" (in place of|instead of) "Morrowby"/)
  assert.match(p, /"Första skeden" (in place of|instead of) "First Spoon"/)
  assert.match(p, /keep/i)
  assert.equal(swapPrompt([]), '')
  assert.equal(swapPrompt(undefined), '')
})

// What Claude might still answer although told: the old name in every shape it takes.
const said = [
  { id: 'L01', text: 'I use the set from Morrowby.', translation: 'Jag använder setet från Morrowby.' },
  { id: 'L02', text: 'Thanks to Morrowby she is ready.', translation: 'Tack vare morrowby är hon redo.' },
  { id: 'L03', text: "Morrowby's plate holds.", translation: 'Morrowbys tallrik sitter fast.' },
  { id: 'L04', text: 'The Morrowby set is safe.', translation: 'Morrowby-setet är säkert.' },
  { id: 'L05', text: 'No name here.', translation: 'Inget namn här.' },
]
const shown = [
  { id: 'T01', kind: 'edit', text: 'MORROWBY\nFIRST SPOON', translation: 'MORROWBY\nFÖRSTA SKEDEN', category: 'sans' },
  { id: 'T02', kind: 'edit', text: 'New from Morrowby', translation: 'Nytt från Morrowby', category: 'sans' },
  { id: 'T03', kind: 'scene', text: 'Morrowby', translation: 'Morrowby', category: 'sans' },
  { id: 'T04', kind: 'part', partOf: 'T01', text: 'MORROWBY', translation: 'MORROWBY', category: 'sans' },
]

test('the old name never survives in what a dub says', () => {
  const out = swapTranslations(said, swaps)
  for (const l of out) assert.doesNotMatch(l.translation, /morrowby/i, l.id)
  assert.deepEqual(out.map((l) => l.translation), ['Jag använder setet från Tindra Hem.', 'Tack vare Tindra Hem är hon redo.', 'Tindra Hems tallrik sitter fast.', 'Tindra Hem-setet är säkert.', 'Inget namn här.'])
  assert.equal(out[0].text, said[0].text, 'what was heard stays as heard')
})

test('nor in the text a dub draws; what was filmed is not drawn, so it stays', () => {
  const out = swapTranslations(shown, swaps)
  for (const t of out.filter((x) => x.kind === 'edit')) assert.doesNotMatch(t.translation, /morrowby/i, t.id)
  assert.equal(out[0].translation, 'TINDRA HEM\nFÖRSTA SKEDEN')
  assert.equal(out[1].translation, 'Nytt från Tindra Hem')
  assert.equal(out[2].translation, 'Morrowby')
  assert.equal(out[3].translation, 'MORROWBY')
})

test('a sentence written in the review stays exactly as written', () => {
  const reviewed = [{ id: 'L01', text: 'I use the set from Morrowby.', translation: 'Förr hette det Morrowby.', edited: true }, said[1]]
  const out = swapTranslations(reviewed, swaps)
  assert.equal(out[0].translation, 'Förr hette det Morrowby.')
  assert.equal(out[1].translation, 'Tack vare Tindra Hem är hon redo.')
})

test('untouched items come back as the same objects, so a caller can tell nothing changed', () => {
  const out = swapTranslations(said, swaps)
  assert.equal(out[4], said[4])
  assert.notEqual(out[0], said[0])
  assert.deepEqual(swapTranslations(said, []), said)
})
