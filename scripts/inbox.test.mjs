// Studio's own inbox (apps/desktop/src/main/inbox.ts): node --test scripts/inbox.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { folderFromLink, linkInArgs, pending, place, readPackage } from '../apps/desktop/src/main/inbox.ts'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-inbox-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** A hand-over as another app writes it: `<folder>/video.mp4` and send.json. */
function hand(inbox, folder, send = {}, bytes = 4096) {
  const dir = path.join(inbox, folder)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'video.mp4'), Buffer.alloc(bytes, 7))
  fs.writeFileSync(path.join(dir, 'send.json'), JSON.stringify({ version: 1, app: 'An ad finder', createdAt: '2026-11-22T21:30:00+01:00', name: 'A video to cut', video: 'video.mp4', source: { url: 'https://www.facebook.com/ads/library/?id=123', label: 'The ad' }, ...send }))
  return dir
}

test('studio:// links name an inbox folder; anything else is not ours', () => {
  assert.equal(folderFromLink('studio://inbox/20261122-213000-a-video'), '20261122-213000-a-video')
  assert.equal(folderFromLink('studio:///inbox/20261122-213000-a-video'), '20261122-213000-a-video')
  for (const no of ['studio://inbox/../etc', 'studio://inbox/20261122-213000-x/more', 'studio://open/20261122-213000-x', 'director://inbox/20261122-213000-x', 'studio://inbox/Upper Case', 'nonsense']) {
    assert.equal(folderFromLink(no), null, no)
  }
  assert.equal(linkInArgs(['/usr/bin/electron', '/apps/desktop', 'STUDIO://inbox/20261122-213000-x']), 'STUDIO://inbox/20261122-213000-x')
  assert.equal(linkInArgs(['/usr/bin/electron', '--flag']), null)
})

test('a complete hand-over is read; half-written, odd or empty ones are not', () => {
  const inbox = path.join(tmp, 'a')
  hand(inbox, '20261122-213000-a-video')
  hand(inbox, '20261122-212900-older', { name: '  Older\none  ' })
  hand(inbox, '20261122-213100-writing.partial')
  hand(inbox, '20261122-213200-tiny', {}, 10)
  hand(inbox, '20261122-213300-other-file', { video: '../../secret.mp4' })
  hand(inbox, '20261122-213400-no-https', { source: { url: 'http://example.com/x' } })
  fs.mkdirSync(path.join(inbox, 'not-a-hand-over'))
  const list = pending(inbox)
  assert.deepEqual(list.map((x) => x.folder), ['20261122-212900-older', '20261122-213000-a-video', '20261122-213400-no-https'])
  assert.equal(list[0].name, 'Older one')
  assert.deepEqual(list[1].source, { url: 'https://www.facebook.com/ads/library/?id=123', label: 'The ad' })
  assert.equal(list[2].source, null)
  assert.equal(list[1].app, 'An ad finder')
  assert.equal(readPackage(inbox, '../a'), null)
  assert.deepEqual(pending(path.join(tmp, 'none')), [])
})

test('placing moves the video into the project\'s downloads folder and clears the hand-over', () => {
  const inbox = path.join(tmp, 'b')
  const project = path.join(tmp, 'Project.studio')
  fs.mkdirSync(project, { recursive: true })
  fs.writeFileSync(path.join(project, 'project.json'), '{}')
  hand(inbox, '20261122-213000-one', { name: 'A video: to cut?' })
  hand(inbox, '20261122-213001-two', { name: 'A video: to cut?' })
  const first = place(inbox, '20261122-213000-one', project)
  const second = place(inbox, '20261122-213001-two', project)
  assert.equal(first, path.join(project, 'downloads', 'A video to cut.mp4'))
  assert.equal(second, path.join(project, 'downloads', 'A video to cut 2.mp4'))
  assert.equal(fs.statSync(first).size, 4096)
  assert.deepEqual(fs.readdirSync(inbox), [])
  assert.throws(() => place(inbox, '20261122-213000-one', project), /not in the inbox/)
  hand(inbox, '20261122-213002-three')
  assert.throws(() => place(inbox, '20261122-213002-three', path.join(tmp, 'gone.studio')), /project folder is missing/)
  assert.ok(fs.existsSync(path.join(inbox, '20261122-213002-three', 'video.mp4')))
})
