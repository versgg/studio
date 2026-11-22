// Studio's own inbox: another app on this computer hands Studio a video to start a project from (an ad finder's
// "Studio" button on an ad). The same hand-over as Send to Director (director.ts), the other way: a folder in
// `<appData>/Studio/inbox`,
//
//   <YYYYMMDD-HHMMSS>-<slug>.partial/   written first (Studio ignores .partial folders),
//     video.mp4                         the video (mp4, mov, m4v or webm),
//     send.json                         what's in it (below),
//   then renamed without `.partial` once complete, and opened as studio://inbox/<folder>.
//
// send.json (version 1): { version: 1, app, createdAt, name, video: "video.mp4", source?: { url, label } }
// `name` names the new project; `source` is where the video came from (shown once in a note).
//
// Studio makes a new project of each complete folder: the video moves into the project's downloads folder (Studio
// links media by path, so it must live in the project), is imported and goes on the timeline; the inbox folder then
// goes. STUDIO_INBOX points the inbox elsewhere, for tests only.
// No Electron here: node --test runs this file (scripts/inbox.test.mjs).

import fs from 'node:fs'
import path from 'node:path'

export const SCHEME = 'studio'
export const SEND_FILE = 'send.json'
const PARTIAL = '.partial'
const FOLDER = /^\d{8}-\d{6}-[a-z0-9-]{1,60}$/
const VIDEO = /^video\.(mp4|mov|m4v|webm)$/

export interface InboxItem {
  folder: string
  name: string
  /** The video's absolute path in the inbox. */
  video: string
  app: string
  source: { url: string; label: string } | null
}

export const inboxDir = (appData: string) => process.env.STUDIO_INBOX ?? path.join(appData, 'Studio', 'inbox')

/** The inbox folder a studio:// link names, or null when the link is not one of ours. */
export function folderFromLink(raw: string): string | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== `${SCHEME}:`) return null
  const parts = (u.hostname ? [u.hostname, ...u.pathname.split('/')] : u.pathname.split('/')).filter(Boolean)
  if (parts[0] !== 'inbox' || parts.length !== 2) return null
  return FOLDER.test(parts[1]) ? parts[1] : null
}

/** The first studio:// argument (Linux and Windows hand the link to the app as an argument). */
export function linkInArgs(argv: string[]): string | null {
  return argv.find((a) => a.toLowerCase().startsWith(`${SCHEME}://`)) ?? null
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** One complete folder, or null when it is not one Studio can use. */
export function readPackage(inbox: string, folder: string): InboxItem | null {
  if (!FOLDER.test(folder)) return null
  const dir = path.join(inbox, folder)
  let send: Record<string, unknown>
  try {
    send = JSON.parse(fs.readFileSync(path.join(dir, SEND_FILE), 'utf8'))
  } catch {
    return null
  }
  if (!send || send.version !== 1 || typeof send.video !== 'string' || !VIDEO.test(send.video)) return null
  const video = path.join(dir, send.video)
  try {
    const st = fs.statSync(video)
    if (!st.isFile() || st.size < 1024) return null
  } catch {
    return null
  }
  const src = send.source as { url?: unknown; label?: unknown } | undefined
  const url = clean(src?.url, 500)
  return {
    folder, video,
    name: clean(send.name, 80) || 'Untitled',
    app: clean(send.app, 40) || 'another app',
    source: /^https:\/\//.test(url) ? { url, label: clean(src?.label, 120) || url } : null,
  }
}

/** Every complete folder waiting, the oldest first. */
export function pending(inbox: string): InboxItem[] {
  let names: string[]
  try {
    names = fs.readdirSync(inbox)
  } catch {
    return []
  }
  return names.filter((n) => !n.endsWith(PARTIAL) && FOLDER.test(n)).sort().flatMap((n) => {
    const it = readPackage(inbox, n)
    return it ? [it] : []
  })
}

/** A name free in `dir` ("Name.mp4", "Name 2.mp4", ...). */
function freeFile(dir: string, base: string, ext: string): string {
  const safe = base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Video'
  for (let n = 1; ; n++) {
    const f = path.join(dir, `${safe}${n > 1 ? ` ${n}` : ''}${ext}`)
    if (!fs.existsSync(f)) return f
  }
}

/** The video moved into the project's downloads folder (its path returned), and the inbox folder gone. */
export function place(inbox: string, folder: string, projectDir: string): string {
  const it = readPackage(inbox, folder)
  if (!it) throw new Error('That hand-over is not in the inbox any more.')
  if (!fs.existsSync(path.join(projectDir, 'project.json'))) throw new Error('That project folder is missing.')
  const dir = path.join(projectDir, 'downloads')
  fs.mkdirSync(dir, { recursive: true })
  const to = freeFile(dir, it.name, path.extname(it.video))
  try {
    fs.renameSync(it.video, to)
  } catch {
    fs.copyFileSync(it.video, to)
  }
  fs.rmSync(path.join(inbox, folder), { recursive: true, force: true })
  return to
}
