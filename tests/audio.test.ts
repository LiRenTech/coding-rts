import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rateFor, soften, spatialMix } from '../src/audio'

const view = { center: { x: 96, y: 72 }, size: 10, width: 1000, height: 700 }

test('sound follows screen position, camera motion and zoom, including beyond the map', () => {
  const mid = spatialMix(view, view.center)
  const point = { x: 46, y: 72 }
  const left = spatialMix(view, point),
    right = spatialMix(view, { x: 146, y: 72 })
  assert.equal(mid.pan, 0)
  assert.equal(mid.gain, 1)
  assert.equal(left.pan, -right.pan)
  assert.equal(left.gain, right.gain)
  assert.ok(left.pan < -0.5 && left.gain < mid.gain && left.cutoff < mid.cutoff)
  assert.equal(spatialMix(view, { x: 96, y: 107 }).gain, left.gain)
  assert.ok(spatialMix({ ...view, size: 5 }, point).gain > left.gain)
  assert.ok(spatialMix({ ...view, center: { x: 0, y: 0 } }, point).pan > 0)
  assert.equal(spatialMix({ ...view, size: 30 }, point).gain, 0)
  assert.ok(spatialMix({ ...view, size: 30 }, point, false).gain >= 0.55)
  assert.deepEqual(spatialMix(view), mid)
})

test('pitch varies slightly to either side of the original recording', () => {
  for (const name of ['order', 'hit-a', 'burst-b', 'end'] as const) {
    assert.equal(rateFor(name, 0.5), 1)
    assert.ok(rateFor(name, 0) < 1 && rateFor(name, 0) > 0.95)
    assert.ok(rateFor(name, 1) > 1 && rateFor(name, 1) < 1.051)
  }
})

test('a hard-edged sample has a soft attack, a decaying tail and silent endpoints', () => {
  for (const battle of [true, false]) {
    const sample = new Float32Array(2400).fill(1)
    const shaped = soften(sample, 24000, battle)
    assert.equal(shaped[0], 0)
    assert.ok(shaped[24] < 0.08 && shaped[500] > 0.9)
    assert.ok(shaped[sample.length] > 0.001 && shaped[sample.length] < 0.5)
    assert.ok(Math.abs(shaped[shaped.length - 500]) < 0.001)
    assert.equal(shaped[shaped.length - 1], 0)
  }
})
