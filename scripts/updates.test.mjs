// What an update from GitHub has to do for the files it changes (apps/desktop/src/shared/updates.ts): node --test scripts/updates.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stepsFor } from '../apps/desktop/src/shared/updates.ts'

test('a change to the app alone: bring it in, build the app, restart', () => {
  assert.deepEqual(stepsFor(['apps/desktop/src/renderer/captions.ts', 'README.md']), ['pull', 'app', 'restart'])
})

test('a change to the engine builds the engine too', () => {
  assert.deepEqual(stepsFor(['crates/engine/src/rpc.rs']), ['pull', 'native', 'app', 'restart'])
  assert.deepEqual(stepsFor(['Cargo.lock']), ['pull', 'native', 'app', 'restart'])
  assert.deepEqual(stepsFor(['scripts/build-native.mjs']), ['pull', 'native', 'app', 'restart'])
})

test('a change to the packages installs them again first', () => {
  assert.deepEqual(stepsFor(['package-lock.json', 'apps/desktop/package.json', 'crates/media/src/lib.rs']), ['pull', 'deps', 'native', 'app', 'restart'])
})

test('files only named like them don’t count', () => {
  assert.deepEqual(stepsFor(['docs/package.json.md', 'apps/desktop/src/crates/x.ts', 'MyCargo.toml']), ['pull', 'app', 'restart'])
})
