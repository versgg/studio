// Change words said for a voiceover Studio made (Audio › Voice from a script): what a piece of
// it says, and the same voice saying new words for that piece.
//
// A Studio voiceover keeps its script (`.script.txt`) and voice (`.voice.json`) beside it. When
// each word is said is kept for the ones said here (`.words.json`, from ElevenLabs' character
// times); for the others it's heard once (voice-read.ts, cached) and spelled as the script writes
// it (shared/script-align.ts).

import fs from 'node:fs'
import path from 'node:path'
import { ElevenLabs } from './elevenlabs'
import { ffmpeg } from './ffmpeg'
import { getSecret } from './secrets'
import { readVoice } from './voice-read'
import { FAKE, retime, speakTake } from './dub-voice'
import { alignToScript, wordsOfChars } from '../shared/script-align'

type Word = { text: string; start: number; end: number }
type VoiceFile = { voiceId: string; name?: string; modelId: string; stability?: number; similarity?: number; speed?: number; languageCode?: string }

const stemOf = (file: string) => file.replace(/\.[^.\\/]+$/, '')
const readText = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '')

/** A file's words as written, when Studio said it (`.words.json` beside it), with its language. */
export function writtenWords(file: string): { lang: string; words: Word[] } | null {
  try {
    const w = JSON.parse(readText(`${stemOf(file)}.words.json`)) as { words: Word[] }
    const v = JSON.parse(readText(`${stemOf(file)}.voice.json`) || '{}') as VoiceFile
    return w.words?.length ? { lang: v.languageCode ?? '', words: w.words } : null
  } catch {
    return null
  }
}

/** What a Studio voiceover says, word by word with times (s into the file), and the voice it was said with. */
export async function voiceoverWords(project: string, file: string): Promise<{ voice: VoiceFile; lang: string; words: Word[] }> {
  const vf = `${stemOf(file)}.voice.json`
  if (!fs.existsSync(vf)) throw new Error('Studio doesn’t know the voice this was said with (it wasn’t made in Audio › Voice).')
  const voice = JSON.parse(fs.readFileSync(vf, 'utf8')) as VoiceFile
  const known = writtenWords(file)
  if (known) return { voice, lang: known.lang, words: known.words }
  const r = await readVoice(project, file)
  const heard = r.sentences.flatMap((s) => s.words ?? [])
  const script = readText(`${stemOf(file)}.script.txt`).trim()
  return { voice, lang: voice.languageCode || r.language || '', words: script ? alignToScript(heard, script) : heard }
}

/**
 * `text` said by the voiceover's own voice (its model, stability, similarity, speed, language),
 * saved beside it with its script, voice and words; up to 12 % faster when it runs past `room`
 * seconds (the next piece on its track). Returns the file and its words.
 */
export async function respeakVoiceover(o: { file: string; text: string; room?: number }): Promise<{ out: string; words: Word[]; dur: number; tempo: number }> {
  const stem = stemOf(o.file)
  const voice = JSON.parse(fs.readFileSync(`${stem}.voice.json`, 'utf8')) as VoiceFile
  const key = getSecret('elevenlabs')
  if (!FAKE && !key) throw new Error('Paste your ElevenLabs API key first (Audio › Voice).')
  const tag = Date.now().toString(36)
  const base = `${path.basename(stem).replace(/ · [0-9a-z]+$/, '')} · ${tag}`
  const out = path.join(path.dirname(o.file), `${base}.mp3`)
  const text = o.text.trim().replace(/\s+/g, ' ')
  const timed = FAKE
    ? await speakTake(null, { voiceId: voice.voiceId, lines: [{ id: 'l', translation: text }], lang: voice.languageCode ?? '', model: voice.modelId, seed: 1, speed: voice.speed ?? 1, out })
    : await new ElevenLabs(key!).speakTimed({ voiceId: voice.voiceId, text, modelId: voice.modelId, stability: voice.stability ?? 0.5, similarity: voice.similarity ?? 0.75, speed: voice.speed, languageCode: voice.languageCode, seed: Math.floor(Math.random() * 2 ** 31), out })
  // The take's own notes (speakTake keeps them for cutting again): not needed here.
  fs.rmSync(out.replace(/\.mp3$/i, '.json'), { force: true })
  let words = wordsOfChars(timed.chars, timed.starts, timed.ends)
  const dur = Number((await ffmpeg(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { tool: 'ffprobe', timeoutMs: 15_000 })).toString().trim()) || 0
  let file = out
  let tempo = 1
  if (o.room && dur > o.room) {
    tempo = Math.min(1.12, dur / o.room)
    file = await retime(out, tempo, path.join(path.dirname(o.file), `${base}-fit.wav`))
    if (file !== out) fs.rmSync(out, { force: true })
    words = words.map((w) => ({ ...w, start: w.start / tempo, end: w.end / tempo }))
  }
  const fstem = stemOf(file)
  fs.writeFileSync(`${fstem}.script.txt`, `${text}\n`)
  fs.writeFileSync(`${fstem}.voice.json`, JSON.stringify(voice, null, 1))
  fs.writeFileSync(`${fstem}.words.json`, JSON.stringify({ words }, null, 1))
  return { out: file, words, dur: dur / tempo, tempo }
}
