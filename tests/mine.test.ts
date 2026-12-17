import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TICKS_PER_SECOND } from '../src/game/model'
import { mineFrame, minePose } from '../src/render/mine'

test('mines use staggered, repeatable phases on the interpolated simulation clock', () => {
  const first = mineFrame(0, 3)
  assert.notEqual(first, mineFrame(0, 4))
  assert.equal(mineFrame(0.5, 3), first + 1)
  assert.equal(mineFrame(2.4 * TICKS_PER_SECOND, 3), first)
  assert.equal(mineFrame(0, 3), first)
})

test('two drill strikes accompany one trip out loaded, a tip at the chute and an empty return', () => {
  const cycle = Array.from({ length: 48 }, (_, i) => minePose(i))
  for (let i = 0; i < 24; i++) assert.equal(cycle[i].drop, cycle[i + 24].drop)
  assert.ok(cycle[0].drop > cycle[17].drop)
  assert.ok(cycle[0].load && cycle[0].cart < cycle[17].cart)
  assert.ok(cycle[22].tilt > 0 && !cycle[22].load)
  assert.ok(cycle[35].cart < cycle[22].cart && !cycle[35].load)
  assert.equal(cycle[35].tilt, 0)
  assert.equal(cycle[47].cart, cycle[0].cart)
  assert.equal(cycle[47].load, cycle[0].load)
})
