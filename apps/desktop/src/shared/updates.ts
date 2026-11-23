// Update from GitHub (the title bar's Update button, main/updates.ts): Studio runs from a git copy
// of github.com/versgg/studio; an update brings in what's new on main and builds only what the
// change needs, then restarts.

export type UpdateStep = 'pull' | 'deps' | 'native' | 'app' | 'restart'

export type UpdateState = {
  state: 'off' | 'checking' | 'current' | 'available' | 'updating' | 'failed'
  /** Changes on GitHub not in this copy yet, and their titles (newest first, at most 20). */
  behind: number
  changes: string[]
  /** While updating: the steps this update takes, and the one running. */
  steps?: UpdateStep[]
  step?: UpdateStep
  /** Why it failed, and the last lines of what the step printed. */
  error?: string
  detail?: string
  checkedAt?: number
}

export const STEP_NAMES: Record<UpdateStep, string> = {
  pull: 'Getting the changes from GitHub',
  deps: 'Updating what Studio is built with',
  native: 'Building the engine (a few minutes)',
  app: 'Building the app',
  restart: 'Restarting',
}

/**
 * What an update with these files changed has to do: always bring the change in, build the app
 * and restart; install packages again when package files changed; build the engine (and the
 * player's addon) again when the Rust side did.
 */
export function stepsFor(changed: string[]): UpdateStep[] {
  const steps: UpdateStep[] = ['pull']
  if (changed.some((f) => /(^|\/)package(-lock)?\.json$/.test(f))) steps.push('deps')
  if (changed.some((f) => f.startsWith('crates/') || /^Cargo\.(toml|lock)$/.test(f) || f === 'scripts/build-native.mjs')) steps.push('native')
  steps.push('app', 'restart')
  return steps
}
