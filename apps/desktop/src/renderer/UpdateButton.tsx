// The title bar's Update button (main/updates.ts): shown when GitHub has changes this copy of
// Studio hasn't. A click lists them; Update and restart brings them in, builds what they need
// and restarts. While it runs the button shows the step; if it fails, why, with Try again.

import { useEffect, useRef, useState } from 'react'
import { STEP_NAMES, type UpdateState } from '../shared/updates'
import { toast } from './store'

let last: UpdateState = { state: 'off', behind: 0, changes: [] }
const listeners = new Set<(s: UpdateState) => void>()
let started = false
function start() {
  if (started) return
  started = true
  void window.studio.app.updates.state().then((s) => {
    last = s
    for (const l of listeners) l(s)
  })
  window.studio.app.updates.onState((s) => {
    last = s
    for (const l of listeners) l(s)
  })
}

/** Help › Check for updates: asks GitHub now, and says so when there's nothing new. */
export async function checkForUpdates() {
  start()
  const s = await window.studio.app.updates.check()
  if (s.state === 'current') toast('Studio is up to date with GitHub.')
  else if (s.state === 'off') toast('This Studio isn’t a copy of the GitHub project, so it can’t update itself.')
}

function useUpdates() {
  const [s, setS] = useState(last)
  useEffect(() => {
    start()
    listeners.add(setS)
    setS(last)
    return () => void listeners.delete(setS)
  }, [])
  return s
}

const ArrowUp = () => (
  <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

export function UpdateButton() {
  const s = useUpdates()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [open])
  // Open the list as soon as an update starts or fails, so its steps are in view.
  useEffect(() => {
    if (s.state === 'failed') setOpen(true)
  }, [s.state])
  if (s.state !== 'available' && s.state !== 'updating' && s.state !== 'failed') return null
  const steps = s.steps ?? []
  const at = s.step ? steps.indexOf(s.step) : -1
  const label = s.state === 'updating' ? `Updating · ${steps.length ? `${at + 1} of ${steps.length}` : ''}` : s.state === 'failed' ? 'Update failed' : 'Update ready'
  return (
    <div className="update-wrap" ref={box}>
      <button type="button" className={`update-button state-${s.state}`} aria-expanded={open} title={s.state === 'available' ? `${s.behind} change${s.behind === 1 ? '' : 's'} on GitHub` : label} onClick={() => setOpen(!open)}>
        {s.state === 'updating' ? <span className="update-spin" aria-hidden="true" /> : <ArrowUp />}
        {label}
      </button>
      {open && (
        <div className="update-pop" role="dialog" aria-label="Studio update">
          <h3>{s.state === 'updating' ? 'Updating Studio' : s.state === 'failed' ? 'The update didn’t finish' : 'An update for Studio'}</h3>
          {s.state !== 'updating' && (
            <>
              <p className="update-sub">
                {s.behind} change{s.behind === 1 ? '' : 's'} on GitHub
              </p>
              <ul className="update-list">
                {s.changes.slice(0, 6).map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
                {s.changes.length > 6 && <li className="update-more">and {s.changes.length - 6} more</li>}
              </ul>
            </>
          )}
          {s.state === 'updating' && (
            <ol className="update-steps">
              {steps.map((step, i) => (
                <li key={step} className={i < at ? 'done' : i === at ? 'now' : ''}>
                  <span className="update-mark" aria-hidden="true">
                    {i < at ? '✓' : ''}
                  </span>
                  {STEP_NAMES[step]}
                </li>
              ))}
            </ol>
          )}
          {s.state === 'failed' && (
            <>
              <p className="update-error">{s.error} Studio is as it was before the update.</p>
              {s.detail && <pre className="update-detail">{s.detail}</pre>}
            </>
          )}
          {s.state === 'updating' ? (
            <p className="update-note">Studio restarts by itself when it’s done. Your projects are saved as you go.</p>
          ) : (
            <>
              <p className="update-note">Studio builds the update here and restarts by itself, in about a minute (a few more when the engine changes). Your projects are saved as you go.</p>
              <div className="update-actions">
                <button type="button" className="update-later" onClick={() => setOpen(false)}>
                  Later
                </button>
                <button type="button" className="update-go" onClick={() => void window.studio.app.updates.apply()}>
                  {s.state === 'failed' ? 'Try again' : 'Update and restart'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
