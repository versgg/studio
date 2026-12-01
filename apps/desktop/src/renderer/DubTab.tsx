// The Inspector's Dub tab: a clip re-made in another language. Set up what to dub (the
// on-screen text, the voice — her own voice cloned, another voice, or kept — and captions),
// then Studio finds and translates everything (nothing that costs credits yet), and the tab
// lists every text and sentence with its translation to pick and change before the paid steps
// run. The dub itself runs in the main process (src/main/dub.ts), so it carries on while other
// things are selected; this tab only shows it.

import './dub.css'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { VmakeAccount } from '../shared/api'
import { vmakeCheck, vmakeKnown } from './vmakeAccount'
import { describeChange, settingsChange, type DubSettings } from '../shared/dub-retry'
import { cleanSwaps, type WordSwap } from '../shared/swap-words'
import { dubRunning, unchanged, type DubJob, type DubScan, type DubText, type DubVoice, type DubVoiceLine } from '../shared/dub'
import { Buttons, Note, Sec, SegRow, SelectRow } from './InspectorBlocks'
import { BusyBar } from './LibraryBlocks'
import { LANG_NAMES, cancelDub, cleanFor, dubOf, dubText, goDub, lineClip, pickLineTake, removeAgain, rerollLines, retryDub } from './dub'
import { Icon } from './icons'
import { call, fileUrl, mediaById, openProjectAt, seek, taskElapsed, toast, useStore, type Clip, type Media, type Task } from './store'
import { useUi } from './ui-state'
import { writeSoon } from './drafts'

const LANGS = ['sv', 'no', 'da', 'fi', 'de', 'en', 'nl', 'fr', 'es', 'it', 'pt', 'pl']
const time = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`

export function DubTab({ clip, media }: { clip: Clip; media?: Media }) {
  const jobs = useStore((s) => s.dubJobs)
  const snap = useStore((s) => s.snap)
  const job = dubOf(snap, clip, Object.values(jobs))
  // Starting again hides that dub's summary (only that one: another clip's, or the new dub, still shows).
  const [dismissed, setDismissed] = useState('')
  if (job?.state === 'review') return <Review key={job.id} job={job} />
  if (job && dubRunning(job)) return <Running job={job} />
  return <Setup clip={clip} media={media} last={job && job.id !== dismissed ? job : undefined} onAgain={() => setDismissed(job?.id ?? '')} />
}

/** A key field: shown only while the key is missing (or refused). */
function KeyField({ name, label, help }: { name: 'vmake' | 'elevenlabs'; label: string; help: string }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  return (
    <div className="dub-key">
      <span className="dub-label">{label}</span>
      <div className="dub-key-row">
        <input className="text-input" type="password" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Paste it here" spellCheck={false} autoComplete="off" />
        <button
          type="button"
          className="button"
          disabled={!value.trim()}
          onClick={async () => {
            const r = await window.studio.services.setKey(name, value)
            if (r.error) return setError(r.error)
            setValue('')
            setError('')
            window.dispatchEvent(new Event('studio-keys'))
          }}
        >
          Save
        </button>
      </div>
      <p className="dub-hint">{help}</p>
      {error && <p className="dub-error">{error}</p>}
    </div>
  )
}

function useKeys() {
  const [keys, setKeys] = useState<{ vmake: boolean; elevenlabs: boolean } | null>(null)
  useEffect(() => {
    const load = () => window.studio.services.keys().then((k) => setKeys({ vmake: k.vmake, elevenlabs: k.elevenlabs }))
    load()
    window.addEventListener('studio-keys', load)
    return () => window.removeEventListener('studio-keys', load)
  }, [])
  return keys
}

/** Stopped dubs whose settings the form has started from (once each, so a change sticks while you look elsewhere). */
const seeded = new Set<string>()

function Setup({ clip, media, last, onAgain }: { clip: Clip; media?: Media; last?: DubJob; onAgain: () => void }) {
  const voiceChosen = useStore((s) => s.voice)
  const [lang, setLang] = useUi('dub.lang', 'sv')
  // On-screen text: translated and drawn again, left as filmed, or only taken out (Remove).
  const [onScreen, setOnScreen] = useUi<'translate' | 'leave' | 'remove'>('dub.onScreen', 'translate')
  const text = onScreen !== 'leave'
  const removeText = onScreen === 'remove'
  const [voice, setVoice] = useUi<DubVoice>('dub.voice', 'clone')
  const [captions, setCaptions] = useUi('dub.captions', false)
  // Her clone in the user's ElevenLabs account: deleted after each use unless kept.
  const [keepClone, setKeepClone] = useUi('dub.keepClone', false)
  // Names the clip says or shows, and what the dub says and writes in their place (as typed; tidied when used).
  const [swaps, setSwaps] = useUi<WordSwap[]>('dub.swaps', [])
  const [chosenModel, setModel] = useUi('dub.model', 'pro')
  // Remove needs Vmake: None isn't offered then.
  const model = removeText && chosenModel === 'skip' ? 'pro' : chosenModel
  // A stopped dub: the form starts from its own settings, so what's changed after is the user's
  // pick, and Try again uses it (the old voice forgotten).
  const stopped = last && (last.state === 'failed' || last.state === 'cancelled') ? last : undefined
  useLayoutEffect(() => {
    if (!stopped || seeded.has(stopped.id)) return
    seeded.add(stopped.id)
    setLang(stopped.lang)
    setOnScreen(!stopped.text ? 'leave' : stopped.removeText ? 'remove' : 'translate')
    if (stopped.text) setModel(stopped.model)
    // Without sound a dub's voice is always Keep: that isn't a pick, so the form keeps its own.
    if (media?.hasAudio) setVoice(stopped.voice)
    setCaptions(stopped.captions)
    setKeepClone(!!stopped.keepClone)
    // Rows typed since are kept (nothing typed is lost): a dub without any of its own leaves them, and Try again lists them.
    if (stopped.swaps?.length) setSwaps(stopped.swaps)
  }, [stopped?.id])
  const keys = useKeys()
  const [account, setAccount] = useState<VmakeAccount | null>(vmakeKnown)
  const sound = !!media?.hasAudio && !clip.detached
  const speaks = sound && voice !== 'keep'
  const hears = sound && (speaks || captions)
  useEffect(() => {
    if (text && keys?.vmake) vmakeCheck().then((r) => 'error' in r || setAccount(r))
  }, [text, keys?.vmake])
  const price = account?.prices[model]?.credits
  // A clean copy of this clip from an earlier dub is used again, whatever's picked, at no cost.
  useStore((s) => s.dubJobs)
  const cleaned = media ? cleanFor(clip, media) : undefined
  const needVmake = text && model !== 'skip' && !cleaned && keys && !keys.vmake
  const needEleven = hears && keys && !keys.elevenlabs
  const anything = text || speaks || (sound && captions)
  // Words are only swapped in what Claude translates: text drawn again, or what's said.
  const translates = (text && !removeText) || hears
  const swapped = translates ? cleanSwaps(swaps) : []
  const want: DubSettings = { lang, text, removeText, model: text ? model : 'skip', voice: sound ? voice : 'keep', ...(voice === 'voice' && voiceChosen ? { voiceId: voiceChosen.id, voiceName: voiceChosen.name } : {}), keepClone, captions: sound && captions, swaps: swapped }
  const change = stopped ? settingsChange(stopped, want) : {}
  const changed = stopped ? describeChange(stopped, change, (l) => LANG_NAMES[l] ?? l) : []
  const again = () => {
    if (!stopped) return
    if (change.voice === 'voice' && !voiceChosen) return void toast('Choose the voice in the Audio tab first, or use her own voice.', 'error')
    void retryDub(stopped.id, changed.length ? change : undefined)
  }
  const start = () => {
    if (!media) return
    if (voice === 'voice' && speaks && !voiceChosen) return void toast('Choose the voice in the Audio tab first, or use her own voice.', 'error')
    onAgain()
    void dubText({ mediaId: media.id, clipId: clip.id }, { lang, model: text ? model : 'skip', text, removeText, voice: sound ? voice : 'keep', ...(voice === 'voice' && voiceChosen ? { voiceId: voiceChosen.id, voiceName: voiceChosen.name } : {}), ...(voice === 'clone' ? { keepClone } : {}), ...(swapped.length ? { swaps: swapped } : {}), captions: sound && captions, review: true })
  }
  return (
    <>
      {stopped && (
        <div className="dub-error-box">
          <span>
            The last dub into {LANG_NAMES[stopped.lang] ?? stopped.lang} stopped: {stopped.reason ?? 'cancelled'}
          </span>
          {changed.length > 0 && <span className="dub-again-with">Try again uses what’s set below: {changed.join('; ')}.</span>}
          <Buttons items={[{ label: 'Try again', onClick: again, title: changed.length ? 'Carries on from where it stopped with what’s set below, keeping what still holds' : 'Carries on from where it stopped, keeping what it found and translated' }]} />
        </div>
      )}
      {last && last.state !== 'applied' && last.state !== 'landed' && last.text && <Removal job={last} />}
      {last?.state === 'landed' && last.landed && (
        <>
          <Note>Dubbed into {LANG_NAMES[last.lang] ?? last.lang} in its own project, {last.landed.name}. This clip is as it was.</Note>
          <Buttons items={[{ label: `Open ${last.landed.name}`, onClick: () => void openProjectAt(last.landed!.project) }]} />
        </>
      )}
      {last?.state === 'applied' && <Note>Dubbed into {LANG_NAMES[last.lang] ?? last.lang}: the new text and sound are on the timeline as their own clips.</Note>}
      {last?.state === 'applied' && last.voice !== 'keep' && (last.voiceId || last.voice === 'clone') && <WhatSheSays key={last.id} job={last} />}
      {last?.state === 'applied' && last.voice === 'clone' && <HerClone job={last} />}
      <Sec title="Dub" first />
      <SelectRow label="Into" value={lang} options={LANGS.map((l) => [l, LANG_NAMES[l]] as [string, string])} onChange={setLang} />
      <SegRow label="On-screen text" value={onScreen} items={[['translate', 'Translate'], ['remove', 'Remove'], ['leave', 'Leave']]} onPick={(v) => setOnScreen(v as typeof onScreen)} />
      {sound ? (
        <>
          <SegRow label="Voice" value={voice} items={[['clone', 'Her voice'], ['voice', 'Another'], ['keep', 'Keep']]} onPick={(v) => setVoice(v as DubVoice)} />
          {voice === 'voice' && <Note>{voiceChosen ? `Speaks with ${voiceChosen.name} (chosen in Audio).` : 'Choose the voice in the Audio tab first.'}</Note>}
          {voice === 'clone' && <SegRow label="Her clone" value={keepClone ? 'keep' : 'delete'} items={CLONE_CHOICES} onPick={(v) => setKeepClone(v === 'keep')} />}
          <SegRow label="Captions" value={captions ? 'on' : 'off'} items={[['on', LANG_NAMES[lang]], ['off', 'None']]} onPick={(v) => setCaptions(v === 'on')} />
        </>
      ) : (
        <Note>{media?.hasAudio ? 'The clip’s sound is off, so only its text can be dubbed.' : 'The clip has no sound, so only its text can be dubbed.'}</Note>
      )}
      {translates && (
        <>
          <Sec title="Swap words" />
          <SwapWords swaps={swaps} onChange={setSwaps} />
          <Note>
            {swapped.length
              ? `The dub says and writes ${swapped.map((p) => `“${p.to}”`).join(', ')} wherever the clip has ${swapped.map((p) => `“${p.from}”`).join(', ')}. A sentence you write yourself in the review stays as you wrote it.`
              : 'A name the clip says or shows, such as another shop’s, and the name this dub uses in its place, every time.'}
          </Note>
        </>
      )}
      {text && (
        <>
          <Sec title="Text removal" />
          <SegRow label="Vmake" value={model} items={[['pro', 'Smart Remove Pro'], ['full', 'Smart Remove'], ...(removeText ? [] : [['skip', 'None'] as [string, string]])]} onPick={setModel} />
          <Note>
            {cleaned
              ? `Vmake already took this clip’s text out for the ${LANG_NAMES[cleaned.lang] ?? cleaned.lang} dub: that copy is used again, at no cost, whichever you pick.`
              : model === 'skip'
              ? 'The new text goes over the old one; nothing is removed.'
              : `${price != null ? `${price} credits` : 'Paid'} from your Vmake account${account?.balance != null ? ` (${account.balance} left)` : ''}. Vmake starts the moment the dub does and runs on its own, as it takes longest, so it’s paid then, before you pick what to dub.`}
          </Note>
          {needVmake && <KeyField name="vmake" label="Vmake access token" help="vmake.ai while signed in → F12 → Network → any request to wapi.vmake.ai → Request Headers → access-token. Kept encrypted on this computer." />}
        </>
      )}
      {needEleven && <KeyField name="elevenlabs" label="ElevenLabs API key" help="elevenlabs.io → Developers → API keys. It needs Speech to Text, Text to Speech and Voices (write). Kept encrypted on this computer." />}
      <Note>
        {removeText
          ? `Vmake takes the on-screen text out, and nothing is drawn back${sound && captions ? `: ${LANG_NAMES[lang]} captions go on from what’s said` : ''}.${speaks ? ` Studio listens to what’s said, Claude translates it, and you pick and change any sentence before ElevenLabs is paid for. Then ${voice === 'clone' ? 'her voice is cloned and' : 'the voice'} speaks the ${LANG_NAMES[lang]} as one take, each sentence at its moment over the music without her voice.` : sound && captions ? ' Studio listens to what’s said and Claude translates it; you can change any line before it goes on.' : ''}`
          : speaks
          ? `Studio finds the text and listens to what’s said, Claude translates it all, and you pick what to dub and change any translation before ${text && model !== 'skip' ? 'ElevenLabs is' : 'anything is'} paid for. Then ${voice === 'clone' ? 'her voice is cloned' : 'the voice'} speaks the ${LANG_NAMES[lang]} as one take, each sentence at its moment over the music without her voice.`
          : `Studio finds the text, Claude reads and translates it, and you pick what to dub and change any translation${text && model !== 'skip' ? '' : ' before anything is paid for'}.`}
      </Note>
      <Buttons items={[{ label: 'Find what to dub', onClick: start, disabled: !media || !anything || !!needVmake || !!needEleven || !keys }]} />
    </>
  )
}

const CLONE_CHOICES: [string, string][] = [['delete', 'Delete after use'], ['keep', 'Keep in ElevenLabs']]

/** Swap words: each row a name in the clip and the name the dub uses in its place. */
function SwapWords({ swaps, onChange }: { swaps: WordSwap[]; onChange: (s: WordSwap[]) => void }) {
  const set = (i: number, p: Partial<WordSwap>) => onChange(swaps.map((s, k) => (k === i ? { ...s, ...p } : s)))
  return (
    <div className="dub-swaps">
      {swaps.length > 0 && (
        <div className="dub-swap head" aria-hidden="true">
          <span>In the clip</span>
          <span />
          <span>In the dub</span>
        </div>
      )}
      {swaps.map((s, i) => (
        <div className="dub-swap" key={i}>
          <input className="text-input" value={s.from} onChange={(e) => set(i, { from: e.target.value })} placeholder="Old name" aria-label={`Word ${i + 1}, in the clip`} spellCheck={false} autoComplete="off" />
          <span className="dub-swap-to" aria-hidden="true">
            <Icon name="chevronRight" size={12} />
          </span>
          <input className="text-input" value={s.to} onChange={(e) => set(i, { to: e.target.value })} placeholder="New name" aria-label={`Word ${i + 1}, in the dub`} spellCheck={false} autoComplete="off" />
          <button type="button" className="dub-btn icon" aria-label={`Remove word ${i + 1}`} title="Remove" onClick={() => onChange(swaps.filter((_, k) => k !== i))}>
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
      <button type="button" className="dub-btn" onClick={() => onChange([...swaps, { from: '', to: '' }])}>
        <Icon name="plus" size={12} />
        Add a word
      </button>
    </div>
  )
}

/**
 * A done dub's clone of her voice: deleted from the user's ElevenLabs account after each use (the
 * dub, every Reroll, a translation) and made again from the kept sample, or kept there.
 */
function HerClone({ job }: { job: DubJob }) {
  const pick = async (keep: boolean) => {
    const r = await window.studio.services.dubKeepClone(job.id, keep)
    if ('error' in r) toast(`Couldn’t change that: ${r.error}`, 'error')
  }
  return (
    <>
      <SegRow label="Her clone" value={job.keepClone ? 'keep' : 'delete'} items={CLONE_CHOICES} onPick={(v) => void pick(v === 'keep')} />
      <Note>{job.keepClone ? (job.voiceId ? 'Her clone stays in your ElevenLabs voices.' : 'The next Reroll clones her voice and leaves it in your ElevenLabs voices.') : 'Not in your ElevenLabs voices: a Reroll or translation clones her again from the sample kept with the dub, and deletes it after.'}</Note>
    </>
  )
}

/**
 * After a voice dub: what's said, sentence by sentence. ↻ rerolls one (a new take in the same
 * voice, with your words if you changed them), ‹ › goes back to a take kept from before (free),
 * ▶ plays it where it is on the timeline.
 */
function WhatSheSays({ job }: { job: DubJob }) {
  const snap = useStore((s) => s.snap)
  const [lines, setLines] = useState<DubVoiceLine[] | null>(null)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string[]>([])
  const load = () =>
    window.studio.services.dubResult(job.id).then((r) => {
      if ('error' in r) return
      setLines((r.voice?.lines ?? []).filter((l) => !l.own))
      return r
    })
  // Sentences changed and not said again yet are kept with the dub as they're typed (selecting
  // another clip, another project or closing Studio loses nothing).
  useEffect(() => {
    void load().then((r) => r?.says && setEdits((e) => (Object.keys(e).length ? e : r.says!)))
  }, [job.id])
  const keepEdits = (next: Record<string, string>) => {
    setEdits(next)
    writeSoon(`says|${job.id}`, () => window.studio.services.dubDraft(job.id, 'says', Object.keys(next).length ? next : null))
  }
  if (!lines?.length) return null
  // The take a sentence's clip plays now (Ctrl+Z can put an earlier one back), else the dub's record.
  const playing = (l: DubVoiceLine) => {
    const c = lineClip(snap, job, l)
    const path = c && mediaById(snap, c.mediaId)?.path
    const i = l.takes?.findIndex((t) => t.file === path) ?? -1
    return i >= 0 ? i : (l.take ?? 0)
  }
  const said = (l: DubVoiceLine) => l.takes?.[playing(l)]?.text ?? l.text
  const words = (l: DubVoiceLine) => edits[l.id]?.trim() || said(l)
  const changed = lines.filter((l) => edits[l.id]?.trim() && edits[l.id].trim() !== said(l).trim())
  const settle = async (ids: string[], done: unknown) => {
    if (done) keepEdits(Object.fromEntries(Object.entries(edits).filter(([id]) => !ids.includes(id))))
    await load()
    setBusy([])
  }
  const reroll = async (ids: string[]) => {
    setBusy(ids)
    // Each sentence's words as the tab shows them: changed, or the take playing now.
    await settle(ids, await rerollLines(job, ids, Object.fromEntries(ids.map((id) => [id, words(lines.find((l) => l.id === id)!)]))))
  }
  const pick = async (l: DubVoiceLine, take: number) => {
    setBusy([l.id])
    await settle([l.id], await pickLineTake(job, l.id, take))
  }
  const play = (l: DubVoiceLine) => {
    const c = lineClip(snap, job, l)
    if (!c) return toast('That sentence isn’t on the timeline any more.')
    seek(c.startUs)
    void call('playback.play', { fromUs: c.startUs })
  }
  const chars = (ls: DubVoiceLine[]) => ls.reduce((a, l) => a + words(l).length, 0)
  return (
    <>
      <Sec title="What she says" />
      <div className="dub-list">
        {lines.map((l) => {
          const on = busy.includes(l.id)
          const take = playing(l)
          const count = l.takes?.length ?? 1
          return (
            <div key={l.id} className={`dub-item line${changed.includes(l) ? ' on' : ''}`} data-line={l.id}>
              <span className="dub-when">{time(l.at)}</span>
              <textarea className="dub-edit" rows={2} value={edits[l.id] ?? said(l)} disabled={busy.length > 0} onChange={(e) => keepEdits({ ...edits, [l.id]: e.target.value })} />
              <div className="dub-takes">
                <button className="dub-btn icon" title="Play it on the timeline" aria-label="Play it on the timeline" onClick={() => play(l)}>
                  <Icon name="play" size={12} />
                </button>
                <button className="dub-btn reroll" title={`Say it again in the same voice, as a new take${changed.includes(l) ? ', with your words' : ''} (about ${words(l).length} ElevenLabs characters, plus the sentence before)`} disabled={busy.length > 0} onClick={() => void reroll([l.id])}>
                  <Icon name="refresh" size={12} />
                  {on ? 'Rerolling…' : 'Reroll'}
                </button>
                {count > 1 && (
                  <span className="dub-take">
                    <button className="dub-btn icon" aria-label="The take before" title="The take before (kept, free)" disabled={busy.length > 0 || take === 0} onClick={() => void pick(l, take - 1)}>
                      <Icon name="chevronRight" size={12} />
                    </button>
                    <span className="dub-take-n">Take {take + 1} of {count}</span>
                    <button className="dub-btn icon" aria-label="The take after" title="The take after (kept, free)" disabled={busy.length > 0 || take === count - 1} onClick={() => void pick(l, take + 1)}>
                      <Icon name="chevronRight" size={12} />
                    </button>
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <Note>
        Reroll says a sentence again in the same voice, a new take each time (with your words if you change them), spoken on from the sentence before so it flows, and swaps it in where its clip is; its captions follow. Every take is kept: ‹ › goes back to one you liked better, free. Ctrl+Z undoes it.
        {changed.length > 1 ? ` The ${changed.length} changed sentences together: about ${chars(changed)} ElevenLabs characters.` : ''}
      </Note>
      {changed.length > 1 && <Buttons items={[{ label: busy.length ? 'Rerolling…' : `Reroll the ${changed.length} changed sentences`, onClick: () => void reroll(changed.map((l) => l.id)), disabled: busy.length > 0 }]} />}
    </>
  )
}

type Result = { scan: DubScan | null; texts: DubText[]; speech: { lines: { id: string; start: number; end: number; text: string }[] } | null; said: { id: string; text: string; translation: string }[] }

/** The review: every text and sentence with its translation; pick, change, then dub. */
function Review({ job }: { job: DubJob }) {
  const [r, setR] = useState<Result | null>(null)
  const [texts, setTexts] = useState<Set<string>>(new Set())
  const [lines, setLines] = useState<Set<string>>(new Set())
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [account, setAccount] = useState<VmakeAccount | null>(vmakeKnown)
  useEffect(() => {
    window.studio.services.dubResult(job.id).then((x) => {
      if ('error' in x) return toast(x.error, 'error')
      setR(x)
      // The picks and words left from before (kept as they're made), else what's suggested.
      setTexts(new Set(x.draft?.texts ?? x.texts.filter((t) => t.kind === 'edit' && !unchanged(t)).map((t) => t.id)))
      setLines(new Set(x.draft?.lines ?? x.said.map((l) => l.id)))
      if (x.draft) setEdits(x.draft.edits)
    })
    if (job.text && job.model !== 'skip') vmakeCheck().then((a) => 'error' in a || setAccount(a))
  }, [job.id])
  const sep = job.dir.includes('\\') ? '\\' : '/'
  const shown = useMemo(() => r?.texts.filter((t) => t.kind !== 'part') ?? [], [r])
  if (!r) return <Note>Loading what was found…</Note>
  /** The review's picks and words kept with the dub as they change. */
  const keep = (t: Set<string>, l: Set<string>, e: Record<string, string>) => writeSoon(`dub|${job.id}`, () => window.studio.services.dubDraft(job.id, 'review', { texts: [...t], lines: [...l], edits: e }))
  const toggle = (set: Set<string>, id: string, put: (s: Set<string>) => void) => {
    const n = new Set(set)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    put(n)
    keep(put === setTexts ? n : texts, put === setLines ? n : lines, edits)
  }
  const type = (id: string, text: string | null) => {
    const next = { ...edits }
    if (text === null) delete next[id]
    else next[id] = text
    setEdits(next)
    keep(texts, lines, next)
  }
  // A text or sentence whose words were all taken out stays as it is.
  const emptied = (id: string) => edits[id] != null && !edits[id].trim()
  const chars = r.said.filter((l) => lines.has(l.id)).reduce((a, l) => a + (edits[l.id] ?? l.translation).length, 0)
  // Vmake started (and was paid) with the dub; only a dub whose removal never started still pays for it here.
  const removing = !!(job.vmakeJob || job.clean)
  const credits = texts.size && job.model !== 'skip' && !removing ? account?.prices[job.model]?.credits : 0
  const speaks = job.voice !== 'keep'
  const cost = [credits ? `${credits} Vmake credits` : texts.size && job.model !== 'skip' && !removing ? 'Vmake credits' : '', speaks && lines.size ? `about ${chars} ElevenLabs characters${job.voice === 'clone' && !job.voiceId ? ' and one voice clone' : ''}` : ''].filter(Boolean).join(' and ')
  const go = () => goDub(job.id, { texts: [...texts].filter((id) => !emptied(id)), lines: speaks || job.captions ? [...lines].filter((id) => !emptied(id)) : [], edits })
  return (
    <>
      <Sec title={`Into ${LANG_NAMES[job.lang] ?? job.lang}: pick what to dub`} first />
      <Removal job={job} />
      {!!job.swaps?.length && <Note>Words swapped: {job.swaps.map((p) => `“${p.to}” in place of “${p.from}”`).join(', ')}. What you write here yourself stays as written.</Note>}
      {shown.length > 0 && (
        <>
          <h4 className="dub-head">On-screen text · {texts.size} of {shown.filter((t) => t.kind === 'edit').length}</h4>
          <div className="dub-list">
            {shown.map((t) => {
              const b = r.scan?.blocks.find((x) => x.id === t.id)
              const on = texts.has(t.id)
              const scene = t.kind === 'scene'
              const same = !scene && unchanged(t)
              return (
                <div key={t.id} className={`dub-item${on ? ' on' : ''}${scene ? ' scene' : ''}`}>
                  <button type="button" className="dub-pick" role="checkbox" aria-checked={on} disabled={scene} onClick={() => toggle(texts, t.id, setTexts)} title={scene ? 'Filmed, not edited in: stays as it is' : on ? 'Dubbed' : 'Left as it is'}>
                    <span className="dub-box" />
                  </button>
                  {b && <img className="dub-crop" src={fileUrl(`${job.dir}${sep}${b.crop}`)} alt="" />}
                  <span className="dub-when">{b ? time(b.startUs / 1e6) : ''}</span>
                  <span className="dub-orig">{t.text.replace(/\n/g, ' / ')}</span>
                  {scene ? <span className="dub-note">Filmed on the product: stays</span> : same && !on ? <span className="dub-note">Same in {LANG_NAMES[job.lang] ?? job.lang}: stays as it is</span> : <textarea className="dub-edit" rows={Math.max(1, t.translation.split('\n').length)} value={edits[t.id] ?? t.translation} disabled={!on} onChange={(e) => type(t.id, e.target.value)} />}
                  {on && edits[t.id] != null && edits[t.id] !== t.translation && (
                    <button type="button" className="lib-link tr-claude" title={`Claude's: ${t.translation}`} onClick={() => type(t.id, null)}>
                      {emptied(t.id) ? 'Empty: stays as it is · Back to Claude’s' : 'Back to Claude’s'}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
      {r.said.length > 0 && (
        <>
          <h4 className="dub-head">
            {speaks ? 'Voice' : 'Captions'} · {lines.size} of {r.said.length} sentences
          </h4>
          <div className="dub-list">
            {r.said.map((l) => {
              const s = r.speech?.lines.find((x) => x.id === l.id)
              const on = lines.has(l.id)
              return (
                <div key={l.id} className={`dub-item line${on ? ' on' : ''}`}>
                  <button type="button" className="dub-pick" role="checkbox" aria-checked={on} onClick={() => toggle(lines, l.id, setLines)} title={on ? (speaks ? 'Spoken in the new language' : 'Captioned') : speaks ? 'Her own voice stays here' : 'No caption here'}>
                    <span className="dub-box" />
                  </button>
                  <span className="dub-when">{s ? time(s.start) : ''}</span>
                  <span className="dub-orig">{l.text}</span>
                  <textarea className="dub-edit" rows={2} value={edits[l.id] ?? l.translation} disabled={!on} onChange={(e) => type(l.id, e.target.value)} />
                  {on && edits[l.id] != null && edits[l.id] !== l.translation && (
                    <button type="button" className="lib-link tr-claude" title={`Claude's: ${l.translation}`} onClick={() => type(l.id, null)}>
                      {emptied(l.id) ? 'Empty: stays as it is · Back to Claude’s' : 'Back to Claude’s'}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
      <Note>{cost ? `Dubbing these costs ${cost}.` : 'Nothing here costs credits.'} Every translation can still be changed on the timeline afterwards.</Note>
      <Buttons
        items={[
          { label: `Dub ${[texts.size ? `${texts.size} text${texts.size === 1 ? '' : 's'}` : '', lines.size && (speaks || job.captions) ? `${lines.size} sentence${lines.size === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ') || 'nothing'}`, onClick: go, disabled: !texts.size && !(lines.size && (speaks || job.captions)) },
          { label: 'Cancel', onClick: () => void cancelDub(job.id) },
        ]}
      />
    </>
  )
}

/**
 * The text removal, which Vmake runs on its own from the moment the dub starts (it takes
 * longest): how far it is, that it's done, or that it stopped, with Start it again.
 */
function Removal({ job }: { job: DubJob }) {
  const r = job.removal
  if (!r) return null
  if (r.state === 'failed' || r.state === 'cancelled')
    return !dubRunning(job) ? null : (
      <div className="dub-error-box dub-removal">
        <span>Vmake stopped removing the text: {r.reason ?? 'cancelled'}</span>
        <Buttons items={[{ label: 'Start it again', onClick: () => void removeAgain(job.id), title: 'Sends the clip to Vmake again (paid again); the dub goes on meanwhile' }]} />
      </div>
    )
  if (r.state === 'done') return <Note>{/^Already/.test(r.stage) ? `${r.stage}: Vmake took the text out once, for both.` : `Vmake has taken the text out of the clip${dubRunning(job) ? '' : '; a new dub of it uses that instead of paying again'}.`}</Note>
  const bar = { fraction: r.fraction, waiting: false, startedAt: r.startedAt } as Task
  return (
    <div className="insp-busy dub-removal" role="status">
      <span className="busy-spin" aria-hidden="true" />
      <span>
        Text removal, on its own: {r.stage} · {taskElapsed(bar)} · {Math.round(r.fraction * 100)} %
        {!dubRunning(job) ? '. A new dub of this clip uses it.' : ''}
      </span>
      <BusyBar task={bar} />
    </div>
  )
}

function Running({ job }: { job: DubJob }) {
  const bar = { fraction: job.fraction, waiting: false, startedAt: job.startedAt } as Task
  return (
    <>
      <Sec title={`Dubbing into ${LANG_NAMES[job.lang] ?? job.lang}`} first />
      <div className="insp-busy" role="status">
        <span className="busy-spin" aria-hidden="true" />
        <span>
          {job.stage} · {taskElapsed(bar)} · {Math.round(job.fraction * 100)} %
        </span>
        <BusyBar task={bar} />
      </div>
      {job.state !== 'removing' && <Removal job={job} />}
      {job.needsClaude ? (
        <Note>Claude reads and translates through Claude Code on this computer, which is signed out. Run claude auth login in a terminal, then Try again.</Note>
      ) : (
        <Note>The clip can’t be changed until the dub is on the timeline. It carries on if you close the project, and picks up again when Studio starts.</Note>
      )}
      <Buttons items={[...(job.needsClaude ? [{ label: 'Try again', onClick: () => void retryDub(job.id) }] : []), { label: 'Cancel dub', onClick: () => void cancelDub(job.id) }]} />
    </>
  )
}
