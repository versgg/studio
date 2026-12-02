// Recognize music (right-click on a sound clip, a video clip with sound, or a sound in the
// library): the stretch of its file the clip plays goes to the stems server's music-only route
// (`POST /api/music`: Shazam on its own, answered at once, no AudioShake job, nothing kept on
// the server), and the songs it names come back as the Stems tab shows them, each cover saved in
// the project's cache. An answer is kept per stretch of a file (`cache/music/<key>/songs.json`),
// so asking about the same stretch again is instant (Listen again asks the server anew).
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ffmpeg } from './ffmpeg'
import { songsOf, type RemoteSong } from './stems'
import type { MusicAnswer } from '../shared/stems'

const ORIGIN = process.env.STUDIO_STEMS_URL ?? 'https://video.basalt.codes'
/** The stand-in (tests): never calls the server. A file named "no music" has none. */
const FAKE = process.env.STUDIO_STEMS_FAKE === '1'
/** The server hears the first ten minutes of what it's sent. */
const MAX_SECONDS = 600

export async function recognise(o: { project: string; source: string; inUs: number; spanUs: number; fresh?: boolean }): Promise<MusicAnswer> {
  if (!fs.existsSync(o.source)) throw new Error(`${path.basename(o.source)} is missing.`)
  const seconds = Math.min(o.spanUs / 1e6, MAX_SECONDS)
  if (seconds < 1) throw new Error('That clip is under a second long: too short to listen to.')
  const st = fs.statSync(o.source)
  const key = crypto.createHash('sha1').update(JSON.stringify([o.source, st.size, Math.round(st.mtimeMs), o.inUs, Math.round(seconds * 1000)])).digest('hex').slice(0, 16)
  const dir = path.join(o.project, 'cache', 'music', key)
  const kept = path.join(dir, 'songs.json')
  if (!o.fresh) {
    try {
      return { ...(JSON.parse(fs.readFileSync(kept, 'utf8')) as MusicAnswer), cached: true }
    } catch {
      /* not asked yet */
    }
  }
  fs.mkdirSync(dir, { recursive: true })
  const part = path.join(os.tmpdir(), `studio-music-${process.pid}-${key}.mp3`)
  try {
    try {
      await ffmpeg(['-ss', (o.inUs / 1e6).toFixed(3), '-t', seconds.toFixed(3), '-i', o.source, '-map', '0:a:0', '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', '-y', part])
    } catch (e) {
      throw new Error(/matches no streams/i.test((e as Error).message) ? `${path.basename(o.source)} has no sound.` : `Couldn't cut the sound: ${(e as Error).message}`)
    }
    const tracks = FAKE ? fake(o.source) : await ask(part)
    const answer: MusicAnswer = { songs: await songsOf(tracks, dir, AbortSignal.timeout(30_000)), seconds: Math.round(seconds * 10) / 10, heardAll: o.spanUs / 1e6 <= MAX_SECONDS }
    fs.writeFileSync(kept, JSON.stringify(answer, null, 1))
    return answer
  } finally {
    fs.rmSync(part, { force: true })
  }
}

async function ask(file: string): Promise<RemoteSong[]> {
  const form = new FormData()
  form.append('file', new Blob([fs.readFileSync(file)], { type: 'audio/mpeg' }), 'part.mp3')
  let r: Response
  try {
    r = await fetch(`${ORIGIN}/api/music`, { method: 'POST', body: form, signal: AbortSignal.timeout(120_000) })
  } catch (e) {
    throw new Error(`Couldn't reach the music server: ${(e as Error).message}`)
  }
  let body: { tracks?: RemoteSong[]; detail?: string } = {}
  try {
    body = (await r.json()) as typeof body
  } catch {
    /* not JSON: said below by its status */
  }
  if (r.status === 404) throw new Error('The music server has no music route yet.')
  if (!r.ok) throw new Error(typeof body.detail === 'string' ? body.detail : `The music server answered ${r.status}.`)
  return body.tracks ?? []
}

function fake(source: string): RemoteSong[] {
  if (/no music/i.test(path.basename(source))) return []
  return [{ title: 'Stand-in Song', artist: 'Studio Test Mode', album: 'Never Released', released: '2026', genre: 'Pop', heard_at: 0.5, track_at: 42 }]
}
