// Videos another app handed Studio (main/inbox.ts): each becomes a new 9:16 project, named as it was sent, with the
// video in that project's downloads folder, in the library and on the timeline from the start. Taken once the engine
// is connected and its project is back (a Studio the studio:// link started), and whenever a link says more came (a
// Studio already open). One at a time; a hand-over that fails stays in the inbox and is said in a toast.

import type { InboxItem } from '../shared/api'
import { call, getState, newProject, subscribeStore, toast } from './store'

const tried = new Set<string>()
let taking = false
let ready = false

async function takeOne(it: InboxItem) {
  try {
    await newProject(it.name, '9:16')
    const dir = getState().snap?.dir
    if (!dir) throw new Error('the new project didn’t open')
    const placed = await window.studio.services.inboxPlace(it.folder, dir)
    if ('error' in placed) throw new Error(placed.error)
    const r = await call<{ imported: string[] }>('media.import', { paths: [placed.path] })
    const mediaId = r?.imported?.[0]
    if (mediaId) await call('timeline.insert', { mediaId, atUs: 0 })
    toast(`“${it.name}” is a new project, with its video on the timeline.`)
  } catch (e) {
    toast(`A video from ${it.app} couldn’t become a project: ${(e as Error).message}.`, 'error')
  }
}

/** Every complete hand-over waiting, each into a new project. */
export async function takeInbox(): Promise<void> {
  if (taking || !ready) return
  taking = true
  try {
    for (;;) {
      const items = (await window.studio.services.inboxPending().catch(() => [] as InboxItem[])).filter((x) => !tried.has(x.folder))
      if (!items.length) break
      for (const it of items) {
        tried.add(it.folder)
        await takeOne(it)
      }
    }
  } finally {
    taking = false
  }
}

export function initInbox() {
  window.studio.services.onInbox(() => void takeInbox())
  // Ready once the engine is connected and the page has its project and capabilities (the reconnect's own open is
  // done, so a new project made here isn't replaced by it).
  const check = () => {
    const s = getState()
    const now = s.link === 'connected' && !!s.caps
    if (now && !ready) {
      ready = true
      void takeInbox()
    } else if (!now) ready = false
  }
  subscribeStore(check)
  check()
}
