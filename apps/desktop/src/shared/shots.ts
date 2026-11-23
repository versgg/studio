// Split where the shots change (right-click on a video clip): the moments a long clip, an edit
// rendered as one file, cuts from one shot to the next, found from FFmpeg's scene score (how
// different each frame is from the one before, 0–1).
//
// A cut is a spike: one frame very different from the last while the frames around it are alike.
// Motion inside a shot (a zoom, someone walking) scores high too, but frame after frame, so it's
// told apart by its neighbours. Measured on a 104 s ad (2026-11-23): every edit point found, hard
// cuts and jump cuts (down to 0.137), and none inside a zoom or a walk (frames to 0.21).

/** Each frame's time (s) and scene score, from `metadata=print` output of `select='gte(scene,0)'`. */
export function parseScores(text: string): { t: number; s: number }[] {
  const out: { t: number; s: number }[] = []
  let t: number | null = null
  for (const line of text.split(/\r?\n/)) {
    const time = /pts_time:([\d.]+)/.exec(line)
    if (time) {
      t = Number(time[1])
      continue
    }
    const score = /scene_score=([\d.]+)/.exec(line)
    if (score && t != null) {
      out.push({ t, s: Number(score[1]) })
      t = null
    }
  }
  return out
}

/**
 * The cuts: frames scoring at least 0.12 and at least 2.5× the most of the frames 2–6 away (the
 * very next one can carry a little of the cut) and 8× their median. Cuts closer than 0.12 s are
 * one (the higher kept). The first frame (nothing before it) is never a cut.
 */
export function cutsOf(frames: { t: number; s: number }[]): number[] {
  const scores = frames.map((f) => f.s)
  const cuts: { t: number; s: number }[] = []
  for (let i = 1; i < frames.length; i++) {
    const { t, s } = frames[i]
    if (s < 0.12) continue
    const near = [...scores.slice(Math.max(1, i - 6), Math.max(1, i - 1)), ...scores.slice(i + 2, i + 7)]
    if (!near.length) continue
    const sorted = [...near].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)]
    if (s < 2.5 * Math.max(...near) || s < 8 * Math.max(median, 0.002)) continue
    const last = cuts[cuts.length - 1]
    if (last && t - last.t < 0.12) {
      if (s > last.s) cuts[cuts.length - 1] = { t, s }
      continue
    }
    cuts.push({ t, s })
  }
  return cuts.map((c) => c.t)
}
