import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Viewport } from '../src/render/camera'
import { Engine } from '../src/game/engine'
import { W, H, distance } from '../src/game/model'
import { turn, angularDelta, interpolateAngle } from '../src/game/angles'

test('wide overview fits all edges, smooth zoom retains its mouse anchor', () => {
  const v = new Viewport()
  v.resize(1050, 834)
  assert.ok(W * v.size <= 1050 && H * v.size <= 834)
  v.focus({ x: 70, y: 80 }, 1.5, true)
  const cursor = { x: 182, y: 225 },
    world = v.position(cursor)
  v.scaleTo(4, cursor)
  assert.equal(v.zoom, 1.5)
  v.step(1 / 60)
  assert.ok(v.zoom > 1.5 && v.zoom < 4)
  for (let n = 0; n < 65; n++) {
    v.step(1 / 60)
    assert.ok(distance(world, v.position(cursor)) < 1e-6)
  }
  assert.equal(v.zoom, 4)
  v.overview()
  for (let n = 0; n < 70; n++) v.step(1 / 60)
  assert.equal(v.zoom, v.fit)
  assert.deepEqual(v.center, { x: W / 2, y: H / 2 })
})
test('angle interpolation follows the short arc across the wrap boundary', () => {
  const a = Math.PI - 0.1,
    b = -Math.PI + 0.1
  assert.ok(Math.abs(interpolateAngle(a, b, 0.5) - Math.PI) < 0.0001)
  assert.ok(Math.abs(turn(a, b, 0.05) - a - 0.05) < 0.0001)
})
test('idle tanks track a target without rotating their hull, then turn progressively when moving', () => {
  const game = new Engine({
    seed: 427681,
    watch: true,
    slots: [0, 1].map((team) => ({ team, style: 'balanced', code: '' })),
  })
  const tank = game.state.entities[3],
    other = game.state.entities[9]
  other.x = tank.x
  other.y = tank.y + 3
  const initial = tank.angle
  for (let i = 0; i < 6; i++) {
    const previous = tank.aim
    game.step()
    assert.equal(tank.angle, initial)
    assert.ok(Math.abs(angularDelta(previous, tank.aim)) <= 0.521)
  }
  assert.ok(Math.abs(tank.aim - Math.PI / 2) < 0.02)
  game.order(0, { type: 'move', ids: [tank.id], x: tank.x - 5, y: tank.y })
  game.step()
  const delta = Math.abs(angularDelta(initial, tank.angle))
  assert.ok(delta > 0 && delta < 0.4)
})

test('the centre can reach every corner at both extra-wide and close zoom', () => {
  const v = new Viewport()
  v.resize(1050, 834)
  v.scaleTo(0)
  for (let i = 0; i < 80; i++) v.step(1 / 60)
  assert.equal(v.zoom, v.fit / 2)
  for (const zoom of [v.min, v.fit, 2]) {
    v.focus({ x: W / 2, y: H / 2 }, zoom, true)
    for (const x of [0, W])
      for (const y of [0, H]) {
        v.pan(x ? -10000 : 10000, y ? -10000 : 10000)
        assert.deepEqual(v.center, { x, y })
        assert.deepEqual(v.screen({ x, y }), { x: 525, y: 417 })
      }
  }
  v.overview()
  for (let i = 0; i < 80; i++) v.step(1 / 60)
  assert.equal(v.zoom, v.fit)
  assert.deepEqual(v.center, { x: W / 2, y: H / 2 })
})

test('sidebar resizes keep manual zoom and camera focus, including an in-progress camera move', () => {
  const view = new Viewport()
  view.resize(1050, 834)
  const base = { x: 40.5, y: 23.5 }
  view.focus(base, 2)
  for (let i = 0; i < 10; i++) {
    view.step(1 / 60)
    view.resize(1050 + (i + 1) * 39, 834)
  }
  for (let i = 0; i < 70; i++) view.step(1 / 60)
  assert.deepEqual(view.screen(base), { x: 720, y: 417 })
  view.resize(1050, 834)
  assert.deepEqual(view.center, base)
  assert.equal(view.zoom, 2)
})
