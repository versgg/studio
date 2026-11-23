// Split where the shots change (apps/desktop/src/shared/shots.ts): node --test scripts/shots.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutsOf, parseScores } from '../apps/desktop/src/shared/shots.ts'

/** Frames at 30 fps with a low score, and the given scores at the given frames. */
const frames = (n, at = {}) => Array.from({ length: n }, (_, i) => ({ t: i / 30, s: at[i] ?? 0.004 }))

test('FFmpeg’s metadata print is read frame by frame', () => {
  const text = 'frame:0    pts:0       pts_time:0\nlavfi.scene_score=0.000000\nframe:1    pts:1001    pts_time:0.0333667\nlavfi.scene_score=0.412000\n'
  assert.deepEqual(parseScores(text), [{ t: 0, s: 0 }, { t: 0.0333667, s: 0.412 }])
})

test('a hard cut and a jump cut are found; the frame after a cut doesn’t make a second one', () => {
  // A cut at frame 60 (0.45, the next frame 0.13 as cuts leave), a jump cut at frame 150 (0.14).
  const cuts = cutsOf(frames(240, { 60: 0.45, 61: 0.13, 150: 0.14 }))
  assert.deepEqual(cuts.map((t) => Math.round(t * 30)), [60, 150])
})

test('motion inside a shot, high frame after frame, is not a cut', () => {
  // A zoom: frames 90–120 all around 0.15–0.21.
  const zoom = Object.fromEntries(Array.from({ length: 31 }, (_, k) => [90 + k, 0.15 + (k % 4) * 0.02]))
  assert.deepEqual(cutsOf(frames(200, zoom)), [])
})

test('the first frame is never a cut, and a low score is never one', () => {
  assert.deepEqual(cutsOf(frames(100, { 0: 0.9, 50: 0.1 })), [])
})
