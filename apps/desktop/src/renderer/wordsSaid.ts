// Change words said (right-click on a sentence a translation or a dub spoke, or on a voiceover
// Studio made, cut into pieces or not): its words in the language it's said in, to change; the
// same voice then says the new words where it is, made the way the translation, dub or voiceover
// was: its voice, language, model and speed, fitted before what comes next. The captions under it
// follow the new words.

import { captionTracks, recaption } from './captions'
import { wordsIn } from '../shared/script-align'
import { dubbedLines, rerollLines } from './dub'
import { endTask, findClip, getState, mediaById, patchTask, projectChanged, projectScope, startTask, toast } from './store'
import type { DubJob } from '../shared/dub'

export type SpokenLine = { id: string; text: string; original: string; lang: string; from: string; dur: number; dub?: DubJob; /** A Studio voiceover (its file). */ voiceover?: string }

const isError = (r: unknown): r is { error: string } => !!r && typeof r === 'object' && 'error' in r
const samePath = (a: string, b: string) => (window.studio.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)

/** Where a clip's file is: its folder and name. */
function fileOf(clipId: string) {
  const snap = getState().snap
  const clip = findClip(snap, clipId)?.clip
  const path = (clip && mediaById(snap, clip.mediaId)?.path) ?? ''
  const sep = snap?.dir.includes('\\') ? '\\' : '/'
  return { snap, path, name: path.split(/[\\/]/).pop() ?? '', folder: path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))), inProject: (sub: string) => (snap ? [snap.dir, sub].join(sep) : '') }
}

/** Whether a clip plays a sentence a translation said (its file is in the copy's translation folder). */
export function isTranslatedLine(clipId: string): boolean {
  const f = fileOf(clipId)
  return !!f.snap && /^line-/.test(f.name) && samePath(f.folder, f.inProject('translation'))
}

/** Whether a clip plays a voiceover Studio made (in the project's voiceovers folder; its voice is checked when it's opened). */
export function isStudioVoiceover(clipId: string): boolean {
  const f = fileOf(clipId)
  return !!f.snap && /\.(mp3|wav)$/i.test(f.name) && samePath(f.folder, f.inProject('voiceovers'))
}

/** A clip whose words can be changed: a translated or dubbed sentence, or a Studio voiceover. */
export const canChangeWords = (clipId: string) => isTranslatedLine(clipId) || isStudioVoiceover(clipId)

/** The sentence a clip plays and what it says now (null: not one a translation or a dub spoke). */
export async function spokenLineOf(clipId: string): Promise<SpokenLine | null> {
  const snap = getState().snap
  const clip = findClip(snap, clipId)?.clip
  const path = clip && mediaById(snap, clip.mediaId)?.path
  if (!snap || !clip || !path) return null
  const dubbed = dubbedLines(snap, [clipId])[0]
  if (dubbed) {
    const r = await window.studio.services.dubResult(dubbed.job.id)
    if (isError(r)) return null
    const id = dubbed.lineIds[0]
    const l = r.voice?.lines.find((x) => x.id === id)
    if (!l) return null
    // The words of the take the clip plays (Ctrl+Z may have put an earlier one back).
    const text = l.takes?.find((t) => samePath(t.file, path))?.text ?? l.text
    return { id, text, original: r.said.find((x) => x.id === id)?.text ?? '', lang: dubbed.job.lang, from: r.speech?.language ?? '', dur: l.dur, dub: dubbed.job }
  }
  if (isTranslatedLine(clipId)) {
    const r = await window.studio.services.translateSpoken(snap.dir)
    if (isError(r)) return null
    const l = r.lines.find((x) => samePath(x.file, path))
    return l ? { id: l.id, text: l.text, original: l.original, lang: r.lang, from: r.from, dur: l.dur } : null
  }
  // A Studio voiceover: the words of the stretch this clip plays (a piece of a cut one, or all of it).
  const r = await window.studio.services.voiceoverWords(snap.dir, path)
  if (isError(r)) return null
  const from = clip.inUs / 1e6
  const to = from + (clip.durationUs * (clip.speed ?? 1)) / 1e6
  const words = wordsIn(r.words, from, to)
  return words.length ? { id: path, text: words.map((w) => w.text).join(' '), original: '', lang: r.lang, from: '', dur: (clip.durationUs * (clip.speed ?? 1)) / 1e6, voiceover: path } : null
}

/** The sentence said again with `text`, swapped in where its clip is, its captions following. */
export async function changeWordsSaid(clipId: string, line: SpokenLine, text: string) {
  if (line.dub) return void rerollLines(line.dub, [line.id], { [line.id]: text })
  if (line.voiceover) return respeakVoiceoverClip(clipId, line, text)
  const scope = projectScope()
  const task = startTask('Change words said', 'respeak', clipId)
  patchTask(task, { stage: 'ElevenLabs is saying it', fraction: 0.3, waiting: true })
  const r = await window.studio.services.translateRespeak(scope.dir, { [line.id]: text })
  if (isError(r)) return endTask(task, r.error)
  const l = r[0]
  if (!l) return endTask(task, 'Nothing was said again.')
  patchTask(task, { stage: 'Putting it in', fraction: 0.9, waiting: false })
  try {
    const label = 'Change words said'
    const gesture = `${label} ${Date.now().toString(36)}`
    const imp = await scope.engine<{ imported: string[] }>('media.import', { paths: [l.file], gesture, label })
    const mediaId = imp?.imported?.[0]
    const clip = findClip(await scope.latest(), clipId)?.clip
    if (!mediaId || !clip) throw new Error('its clip is gone')
    await scope.engine('clip.replaceMedia', { clipId, mediaId, whole: true, gesture, label })
    const speed = clip.speed ?? 1
    const time = (s: number) => clip.startUs + Math.round((s * 1e6) / speed)
    await recaption(line.lang, [{ fromUs: clip.startUs, toUs: Math.max(time(l.dur), clip.startUs + clip.durationUs), words: l.words.map((w) => ({ text: w.text, start: time(w.start), end: time(w.end) })) }], gesture, scope)
    endTask(task)
    toast(`Said again: “${text}”${l.tempo > 1.001 ? ' (a little faster, to fit before the next sentence)' : ''}. Ctrl+Z goes back.`)
  } catch (e) {
    endTask(task, projectChanged(e) ? undefined : `Couldn’t put it in: ${(e as Error).message}`)
  }
}

/**
 * A Studio voiceover's piece said again with `text` by its own voice: room until the next clip on
 * its track (up to 12 % faster to fit), swapped in where it is, its captions following.
 */
async function respeakVoiceoverClip(clipId: string, line: SpokenLine, text: string) {
  const scope = projectScope()
  const snap = getState().snap
  const found = findClip(snap, clipId)
  if (!found) return
  const { clip, track } = found
  const speed = clip.speed ?? 1
  const next = track.clips.filter((c) => c.startUs >= clip.startUs + clip.durationUs - 1000).sort((a, b) => a.startUs - b.startUs)[0]
  const room = next ? ((next.startUs - clip.startUs) / 1e6) * speed : undefined
  const task = startTask('Change words said', 'respeak', clipId)
  patchTask(task, { stage: 'ElevenLabs is saying it', fraction: 0.3, waiting: true })
  const r = await window.studio.services.voiceoverRespeak({ file: line.voiceover!, text, room })
  if (isError(r)) return endTask(task, r.error)
  patchTask(task, { stage: 'Putting it in', fraction: 0.9, waiting: false })
  try {
    const label = 'Change words said'
    const gesture = `${label} ${Date.now().toString(36)}`
    const imp = await scope.engine<{ imported: string[] }>('media.import', { paths: [r.out], gesture, label })
    const mediaId = imp?.imported?.[0]
    const now = findClip(await scope.latest(), clipId)?.clip
    if (!mediaId || !now) throw new Error('its clip is gone')
    await scope.engine('clip.replaceMedia', { clipId, mediaId, whole: true, gesture, label })
    const time = (s: number) => now.startUs + Math.round((s * 1e6) / speed)
    // The captions over it (in its language, else the row whose lines it's under).
    const span = { fromUs: now.startUs, toUs: Math.max(time(r.dur), now.startUs + now.durationUs) }
    const rows = captionTracks(await scope.latest())
    const lang = line.lang && rows.some((x) => x.lang === line.lang) ? line.lang : rows.find((x) => x.lines.some((c) => c.startUs < span.toUs && c.startUs + c.durationUs > span.fromUs))?.lang
    if (lang != null) await recaption(lang, [{ ...span, words: r.words.map((w) => ({ text: w.text, start: time(w.start), end: time(w.end) })) }], gesture, scope)
    endTask(task)
    toast(`Said again: “${text}”${r.tempo > 1.001 ? ' (a little faster, to fit before the next piece)' : ''}. Ctrl+Z goes back.`)
  } catch (e) {
    endTask(task, projectChanged(e) ? undefined : `Couldn’t put it in: ${(e as Error).message}`)
  }
}
