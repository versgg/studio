// The title bar's Update button: this copy of Studio is a git clone of github.com/versgg/studio,
// checked against GitHub's main when Studio starts and every 30 minutes. An update brings the
// new commits in (fast-forward only), builds what they need (shared/updates.ts `stepsFor`) and
// restarts Studio. If a step fails, the copy goes back to the commit it was on and the app's
// last build is put back, so Studio still starts as it was.
//
// The tools come from the login shell's PATH (an app started from the dock or the app grid
// doesn't have nvm's node or ~/.cargo/bin); the build scripts run with that node, else with
// Electron's own (ELECTRON_RUN_AS_NODE). On Linux the engine's ALSA headers may live in
// ~/.local/share/studio/build-deps/<name>/pkgconfig (no libasound2-dev installed).

import { app, BrowserWindow, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { log } from './log'
import { loginShellPath } from './shell-path'
import { STEP_NAMES, stepsFor, type UpdateState, type UpdateStep } from '../shared/updates'

const root = path.resolve(app.getAppPath(), '../..')
const desktop = app.getAppPath()
/** Tests: a pretend GitHub with two changes; nothing is run, and Studio isn't restarted (once "updated", it's up to date). */
const FAKE = process.env.STUDIO_UPDATE_FAKE === '1'
let fakeDone = false
const EVERY_MS = 30 * 60_000

let state: UpdateState = { state: 'off', behind: 0, changes: [] }
let checking: Promise<void> | null = null
let env: NodeJS.ProcessEnv | null = null

function set(next: Partial<UpdateState>) {
  state = { ...state, ...next }
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('updates:state', state)
}

/** The environment the tools run in: the login shell's PATH, ~/.cargo/bin, and ALSA's headers if kept aside. */
function toolEnv(): NodeJS.ProcessEnv {
  if (env) return env
  const home = os.homedir()
  let pathList = process.env.PATH ?? ''
  try {
    const shell = loginShellPath()
    if (shell) pathList = `${shell}${path.delimiter}${pathList}`
  } catch {}
  pathList = [pathList, path.join(home, '.cargo', 'bin'), path.join(home, '.local', 'bin'), '/usr/local/bin', '/opt/homebrew/bin'].join(path.delimiter)
  const deps = path.join(home, '.local', 'share', 'studio', 'build-deps')
  const pkg = fs.existsSync(deps) ? fs.readdirSync(deps).map((d) => path.join(deps, d, 'pkgconfig')).filter((d) => fs.existsSync(d)) : []
  // NO_COLOR: what a tool prints is shown as text in the Update list, without terminal colours.
  env = { ...process.env, PATH: pathList, NO_COLOR: '1', FORCE_COLOR: '0', ...(pkg.length ? { PKG_CONFIG_PATH: [...pkg, process.env.PKG_CONFIG_PATH].filter(Boolean).join(path.delimiter) } : {}) }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

/** Runs a tool to its end; rejects with the last lines it printed. */
function run(cmd: string, args: string[], o: { cwd?: string; timeoutMs?: number; extraEnv?: NodeJS.ProcessEnv } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: o.cwd ?? root, env: { ...toolEnv(), ...o.extraEnv }, windowsHide: true })
    let out = ''
    const keep = (d: Buffer) => (out = (out + d.toString()).slice(-6000))
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    const timer = o.timeoutMs ? setTimeout(() => child.kill(), o.timeoutMs) : null
    child.on('error', (e) => {
      if (timer) clearTimeout(timer)
      reject(Object.assign(new Error(`${cmd} could not start: ${e.message}`), { detail: '' }))
    })
    child.on('close', (code) => {
      if (timer) clearTimeout(timer)
      if (code === 0) resolve(out)
      // eslint-disable-next-line no-control-regex
      else reject(Object.assign(new Error(`${path.basename(cmd)} ${args[0] ?? ''} stopped (${code ?? 'killed'})`), { detail: out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim().split(/\r?\n/).slice(-15).join('\n') }))
    })
  })
}

const git = (args: string[], timeoutMs = 60_000) => run('git', args, { timeoutMs })

/** Node for the build scripts: the login shell's, else Electron's own. */
async function nodeCmd(): Promise<{ cmd: string; extraEnv?: NodeJS.ProcessEnv }> {
  try {
    await run('node', ['--version'], { timeoutMs: 10_000 })
    return { cmd: 'node' }
  } catch {
    return { cmd: process.execPath, extraEnv: { ELECTRON_RUN_AS_NODE: '1' } }
  }
}

export async function check(): Promise<void> {
  if (checking) return checking
  checking = (async () => {
    if (state.state === 'updating') return
    if (FAKE) return void set(fakeDone ? { state: 'current', behind: 0, changes: [], checkedAt: Date.now() } : { state: 'available', behind: 2, changes: ['Captions: every line shows its picture again', 'An Update button in the title bar'], checkedAt: Date.now() })
    if (!fs.existsSync(path.join(root, '.git'))) return void set({ state: 'off' })
    set({ state: state.state === 'available' ? 'available' : 'checking' })
    try {
      await git(['fetch', '--quiet', 'origin', 'main'])
      const behind = Number((await git(['rev-list', '--count', 'HEAD..origin/main'])).trim()) || 0
      const changes = behind ? (await git(['log', '--format=%s', '-n', '20', 'HEAD..origin/main'])).trim().split('\n').filter(Boolean) : []
      set({ state: behind ? 'available' : 'current', behind, changes, checkedAt: Date.now(), error: undefined, detail: undefined })
    } catch (e) {
      // No network, or GitHub not answering: asked again next time, nothing shown.
      log('update-check', { error: (e as Error).message })
      set({ state: state.behind ? 'available' : 'current', checkedAt: Date.now() })
    }
  })().finally(() => (checking = null))
  return checking
}

/** Copies a folder (the last build), to put back if the update fails. */
function copyDir(from: string, to: string) {
  fs.rmSync(to, { recursive: true, force: true })
  if (fs.existsSync(from)) fs.cpSync(from, to, { recursive: true })
}

/** The engine's files, kept aside while it's built again (put back through a rename: the open Studio runs them). */
const engineFiles = () => {
  const bin = (n: string) => path.join(root, 'target', 'release', process.platform === 'win32' ? `${n}.exe` : n)
  return [bin('studio-engine'), bin('studio-mcp'), path.join(desktop, 'native', 'studio_bridge.node')]
}
function putBack(from: string, to: string) {
  if (!fs.existsSync(from)) return
  fs.copyFileSync(from, `${to}.old`)
  fs.renameSync(`${to}.old`, to)
}

/** Lock files npm and cargo may write again as they build; never this copy's own changes. */
const LOCKS = ['package-lock.json', 'Cargo.lock']

export async function apply(): Promise<void> {
  if (state.state !== 'available' && state.state !== 'failed') return
  if (FAKE) {
    const steps: UpdateStep[] = ['pull', 'app', 'restart']
    set({ state: 'updating', steps, error: undefined, detail: undefined })
    for (const step of steps) {
      set({ step })
      await new Promise((r) => setTimeout(r, 400))
    }
    log('update', { fake: true, steps })
    fakeDone = true
    set({ state: 'current', behind: 0, changes: [], steps: undefined, step: undefined, checkedAt: Date.now() })
    return
  }
  set({ state: 'updating', step: 'pull', error: undefined, detail: undefined })
  let from = ''
  const backup = path.join(root, 'out', 'update-backup')
  let backedUp = false
  try {
    // A copy with changes of its own (someone working in it) isn't touched.
    if ((await git(['status', '--porcelain', '--untracked-files=no', '--', '.', ...LOCKS.map((f) => `:(exclude)${f}`)])).trim()) throw Object.assign(new Error('This copy of Studio has changes of its own, so it can’t be updated from GitHub.'), { detail: '' })
    await git(['fetch', '--quiet', 'origin', 'main'])
    from = (await git(['rev-parse', 'HEAD'])).trim()
    const changed = (await git(['diff', '--name-only', 'HEAD', 'origin/main'])).trim().split('\n').filter(Boolean)
    const steps = stepsFor(changed)
    set({ steps })
    copyDir(path.join(desktop, 'dist'), path.join(backup, 'dist'))
    copyDir(path.join(desktop, 'dist-renderer'), path.join(backup, 'dist-renderer'))
    if (steps.includes('native')) {
      fs.mkdirSync(path.join(backup, 'engine'), { recursive: true })
      for (const f of engineFiles()) if (fs.existsSync(f)) fs.copyFileSync(f, path.join(backup, 'engine', path.basename(f)))
    }
    backedUp = true
    const node = await nodeCmd()
    for (const step of steps) {
      set({ step })
      log('update-step', { step })
      try {
        if (step === 'pull') {
          // A lock file the last build wrote again would stop the merge: back as committed first.
          await git(['checkout', '--', ...LOCKS]).catch(() => {})
          await git(['merge', '--ff-only', 'origin/main'])
        } else if (step === 'deps') await run('npm', ['install', '--no-audit', '--no-fund'], { timeoutMs: 15 * 60_000 })
        else if (step === 'native') await run(node.cmd, ['scripts/build-native.mjs'], { timeoutMs: 40 * 60_000, extraEnv: node.extraEnv })
        else if (step === 'app') await run(node.cmd, ['scripts/build.mjs'], { cwd: desktop, timeoutMs: 15 * 60_000, extraEnv: node.extraEnv })
        else if (step === 'restart') {
          log('update', { from: from.slice(0, 7), to: (await git(['rev-parse', 'HEAD'])).trim().slice(0, 7), steps })
          fs.rmSync(backup, { recursive: true, force: true })
          app.relaunch()
          app.exit(0)
        }
      } catch (e) {
        // Said as the step it was, with what the tool printed under it.
        const was = e as Error & { detail?: string }
        throw Object.assign(new Error(`${STEP_NAMES[step]} didn’t finish.`), { detail: [was.message, was.detail].filter(Boolean).join('\n') })
      }
    }
  } catch (e) {
    const detail = (e as { detail?: string }).detail ?? ''
    log('update-failed', { step: state.step, error: (e as Error).message, detail })
    // Back to the commit it was on and the build it had, so Studio starts as it was.
    if (from) await git(['reset', '--hard', from]).catch(() => {})
    if (backedUp) {
      copyDir(path.join(backup, 'dist'), path.join(desktop, 'dist'))
      copyDir(path.join(backup, 'dist-renderer'), path.join(desktop, 'dist-renderer'))
      for (const f of engineFiles()) {
        try {
          putBack(path.join(backup, 'engine', path.basename(f)), f)
        } catch {}
      }
      fs.rmSync(backup, { recursive: true, force: true })
    }
    set({ state: 'failed', error: (e as Error).message, detail })
  }
}

export function registerUpdates(testRun: boolean) {
  ipcMain.handle('updates:state', () => state)
  ipcMain.handle('updates:check', () => check().then(() => state))
  ipcMain.handle('updates:apply', () => void apply())
  // Never in test runs (no GitHub from tests), unless the stand-in is asked for.
  if (testRun && !FAKE) return
  setTimeout(() => void check(), FAKE ? 500 : 8000)
  setInterval(() => void check(), EVERY_MS).unref()
}
