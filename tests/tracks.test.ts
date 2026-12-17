import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEntity } from '../src/game/scenario'
import { chassisHalfSize, spriteScale, TRACK_PITCH } from '../src/render/art'
import { S } from '../src/render/ground'
import { TankTracks } from '../src/render/tracks'

for (const kind of ['tank', 'heavy'] as const) {
  test(`${kind} links follow interpolated travel and hold their position at rest`, () => {
    const tracks = new TankTracks()
    const start = createEntity(1, 0, kind, { x: 10, y: 10 })
    const moved = { ...start, x: start.x + (2 * spriteScale(kind)) / S }
    tracks.advance(start, moved)
    assert.equal(tracks.sample(0), false)
    assert.equal(tracks.sample(0.5), true)
    assert.deepEqual([tracks.left, tracks.right], [1, 1])
    assert.equal(tracks.sample(0.5), false)
    // Even if the camera moves away before the final frame, keep its distance.
    tracks.advance(moved, { ...moved, aim: Math.PI })
    tracks.sample(0)
    assert.deepEqual([tracks.left, tracks.right], [2, 2])
    assert.equal(tracks.sample(1), false)
    tracks.advance(moved, start)
    tracks.sample(1)
    assert.deepEqual([tracks.left, tracks.right], [0, 0])
  })

  test(`${kind} belts turn in opposite directions across the angle wrap`, () => {
    const tracks = new TankTracks()
    const tank = createEntity(1, 0, kind, { x: 10, y: 10 })
    const halfTurn = 0.5 / (chassisHalfSize(kind) - 2)
    tracks.advance({ ...tank, angle: Math.PI - halfTurn }, { ...tank, angle: -Math.PI + halfTurn })
    tracks.sample(1)
    assert.deepEqual([tracks.left, tracks.right], [1, TRACK_PITCH - 1])
  })
}
