import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildingBox } from '../src/render/buildGrid'
import { Viewport } from '../src/render/camera'
import { Engine } from '../src/game/engine'
import { building, buildingHalfSize, isFactory, structures } from '../src/game/catalog'
import { createScenario } from '../src/game/scenario'
import { W, H, MAX_PLAYERS, distance, buildingCenter } from '../src/game/model'
import { turn, angularDelta, interpolateAngle } from '../src/game/angles'

test('holding W accelerates continuously, then coasts to a stop on release', () => {
  const view = new Viewport()
  const frame = () => {
    const y = view.center.y
    view.step(1 / 60)
    return y - view.center.y
  }
  view.setPanKey('w', true)
  const first = frame()
  assert.ok(first > 0 && frame() > first)
  for (let i = 0; i < 30; i++) assert.ok(frame() > 0)
  const full = frame()
  view.setPanKey('w', false)
  const coast = frame()
  assert.ok(coast > 0 && coast < full && frame() < coast)
  for (let i = 0; i < 60; i++) frame()
  assert.equal(view.step(1 / 60), false)
  assert.equal(view.center.x, W / 2)
})

test('W+A travels up-left at straight-line speed across frame rates and zoom levels', () => {
  function travel(keys: string[], fps: number, zoom: number) {
    const view = new Viewport()
    const start = { ...view.center }
    view.focus(start, zoom, true)
    for (const key of keys) view.setPanKey(key, true)
    for (let i = 0; i < fps / 2; i++) view.step(1 / fps)
    return { x: (view.center.x - start.x) * view.size, y: (view.center.y - start.y) * view.size }
  }
  const straight = travel(['w'], 30, 1)
  const diagonal = travel(['w', 'a'], 120, 2)
  assert.ok(diagonal.x < 0 && Math.abs(diagonal.x - diagonal.y) < 1e-6)
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.y) + straight.y) < 1e-6)
  assert.deepEqual(travel(['w', 'arrowup', 's', 'a', 'arrowright'], 60, 1), { x: 0, y: 0 })
})

test('quick taps register and explicit camera controls cancel keyboard motion', () => {
  const view = new Viewport()
  view.setPanKey('arrowright', true)
  view.setPanKey('arrowright', false)
  assert.ok(view.step(1 / 60))
  assert.ok(view.center.x > W / 2)
  view.stopPan()
  assert.equal(view.step(1 / 60), false)
  view.setPanKey('a', true)
  view.step(1 / 60)
  view.overview(true)
  assert.equal(view.step(1 / 60), false)
  assert.deepEqual(view.center, { x: W / 2, y: H / 2 })
})

test('unit selection uses the current screen bounds after panning and zooming', () => {
  const view = new Viewport()
  view.resize(640, 320)
  view.focus({ x: 50, y: 50 }, 2, true)
  assert.ok(view.contains({ x: 40, y: 45 }))
  assert.ok(view.contains({ x: 60, y: 55 }))
  const right = { x: 61, y: 50 }
  assert.ok(!view.contains(right))
  assert.ok(!view.contains({ x: 39, y: 50 }))
  assert.ok(!view.contains({ x: 50, y: 44 }))
  assert.ok(!view.contains({ x: 50, y: 56 }))
  view.pan(-64, 0)
  assert.ok(view.contains(right))
  view.focus(view.center, 4, true)
  assert.ok(!view.contains(right))
})

test('double-click selection includes partially visible factories but excludes off-screen ones', () => {
  const view = new Viewport()
  view.resize(640, 320)
  view.focus({ x: 50, y: 50 }, 2, true)
  assert.deepEqual(structures.filter(isFactory).sort(), ['airfield', 'factory', 'port'])
  for (const kind of structures.filter(isFactory)) {
    const half = buildingHalfSize(kind)
    assert.ok(view.contains({ x: 61, y: 50 }, half))
    assert.ok(!view.contains({ x: 62, y: 50 }, half))
    assert.ok(view.contains({ x: 50, y: 44 }, half))
    assert.ok(!view.contains({ x: 50, y: 43 }, half))
  }
})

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
    slots: [0, 1].map((team) => ({ name: '', color: team, team, controller: 'medium', code: '' })),
  })
  const tank = game.state.entities[3],
    other = game.state.entities.find((e) => e.p === 1 && e.kind === 'tank')!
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

test('initial bases and new buildings use identical tile-aligned frames at every zoom', () => {
  const view = new Viewport()
  view.resize(1050, 834)
  view.focus({ x: 56.5, y: 35.5 }, 1.5, true)
  const sites = structures.map((kind) => ({ kind, ...buildingCenter(kind, { x: 64.35, y: 40.75 }) }))
  for (let count = 2; count <= MAX_PLAYERS; count++) {
    const { state } = createScenario(427681 + count, count)
    const initial = state.entities.filter((e) => building(e.kind))
    assert.equal(initial.length, 3 * count)
    for (const { p, x, y } of initial.filter((e) => e.kind === 'hq')) {
      const neighbours = initial.filter((e) => e.p === p && e.kind !== 'hq')
      assert.equal(neighbours.length, 2)
      for (const other of neighbours) {
        assert.equal(Math.abs(other.x - x), 4)
        assert.ok(Math.abs(other.y - y) <= 1)
      }
    }
    for (const { kind, x, y } of initial) {
      assert.deepEqual(buildingCenter(kind, { x, y }), { x, y })
      sites.push({ kind, x, y })
    }
  }
  view.scaleTo(view.min, { x: 207, y: 390 })
  for (let i = 0; i < 70; i++) {
    view.step(1 / 60)
    for (const point of sites) {
      const { kind } = point
      const side = kind === 'hq' ? 5 : ['turret', 'aa', 'cannon'].includes(kind) ? 2 : 3
      const box = buildingBox(view, point, kind)
      assert.equal(box.width, side * view.size)
      assert.equal(box.height, side * view.size)
      const start = view.position(box)
      const end = view.position({ x: box.x + box.width, y: box.y + box.height })
      for (const edge of [start.x, start.y, end.x, end.y])
        assert.ok(Math.abs(Math.round(edge) - edge) < 1e-7)
      assert.ok(Math.abs((start.x + end.x) / 2 - point.x) < 1e-7)
      assert.ok(Math.abs((start.y + end.y) / 2 - point.y) < 1e-7)
    }
  }
})
