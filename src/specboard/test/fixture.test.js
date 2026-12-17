import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fixture } from './fixture.js'

// The fixture's after hook, run here: a stand-in t keeps it.
test('the fixture runs the deferred functions last first, and removes its folder when one throws', async () => {
  let after
  const { tmp, defer } = fixture({ after: (fn) => { after = fn } })
  const ran = []
  defer(() => { ran.push(1); throw new Error('stuck') })
  defer(async () => ran.push(2))
  defer(() => ran.push(3))
  assert.ok(existsSync(tmp))
  await assert.rejects(after(), /stuck/)
  assert.deepEqual(ran, [3, 2, 1])
  assert.equal(existsSync(tmp), false)
})
