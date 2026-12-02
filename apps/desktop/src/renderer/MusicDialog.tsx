// Recognize music…: the song (or songs) Shazam hears in a clip's sound, as the Stems tab shows
// them (cover, title, artist, where in the clip and in the song, Open in Shazam). The stems
// server's music route answers in a few seconds; an answer is kept per stretch of a file, so
// asking again is instant, and Listen again asks the server anew.
import { useEffect, useState } from 'react'
import type { MusicAnswer } from '../shared/stems'
import { Songs } from './StemsTab'
import { useStore } from './store'

type Heard = (MusicAnswer & { error?: undefined }) | { error: string }

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

export function MusicDialogBody({ close }: { close: () => void }) {
  const target = useStore((s) => s.musicTarget)
  const dir = useStore((s) => s.snap?.dir)
  const [heard, setHeard] = useState<Heard | null>(null)
  const [asks, setAsks] = useState(0)
  useEffect(() => {
    if (!target || !dir) return
    let live = true
    setHeard(null)
    window.studio.services
      .musicRecognise({ project: dir, source: target.source, inUs: target.inUs, spanUs: target.spanUs, fresh: asks > 0 })
      .then((r) => live && setHeard(r))
      .catch((e: Error) => live && setHeard({ error: e.message }))
    return () => {
      live = false
    }
  }, [target, dir, asks])
  if (!target) return null
  const seconds = target.spanUs / 1e6 / target.speed
  const answer = heard && heard.error == null ? heard : null
  return (
    <>
      <div className="modal-body music-body">
        <p className="music-what">
          <strong title={target.name}>{target.name}</strong>
          <span>{mmss(seconds)} of sound</span>
        </p>
        {!heard ? (
          <p className="music-wait" role="status">
            <span className="busy-spin" aria-hidden="true" />
            Listening with Shazam…
          </p>
        ) : heard.error != null ? (
          <p className="music-error" role="alert">
            {heard.error}
          </p>
        ) : (
          <div className="music-songs">
            <Songs songs={heard.songs} speed={target.speed} />
          </div>
        )}
      </div>
      <footer>
        <span className="footer-note">
          {answer?.heardAll === false ? `Shazam heard the first ${mmss(answer.seconds)}.` : answer?.cached ? 'Heard before.' : ''}
        </span>
        <button type="button" className="button" disabled={!heard} onClick={() => setAsks((n) => n + 1)}>
          Listen again
        </button>
        <button type="button" className="button primary" onClick={close}>
          Done
        </button>
      </footer>
    </>
  )
}
