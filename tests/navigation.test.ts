import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defs, type Kind } from '../src/game/catalog'
import { Engine } from '../src/game/engine'
import { TICKS_PER_SECOND, Tile, canEnter, cell, distance, idx } from '../src/game/model'
import { pathsFor } from '../src/game/pathfinding'
import { createEntity } from '../src/game/scenario'

function squad(kind: Kind, count: number, seed = 20) {
  const game = new Engine({
    seed,
    watch: false,
    slots: [0, 1, 2].map((team) => ({ name: '', team, color: team, controller: 'medium', code: '' })),
  })
  const units = Array.from({ length: count }, (_, i) =>
    createEntity(i + 1, 0, kind, {
      x: 20.5 - (i % 3) * 1.5,
      y: 70.5 + (Math.floor(i / 3) - 1.5) * 1.5,
    }),
  )
  const target = createEntity(20, 1, 'factory', { x: 120.5, y: 70.5 })
  target.hp = 100000 // Keep a stationary target alive until the last aircraft has fired.
  game.state.entities = [...units, target, createEntity(21, 1, 'factory', { x: 200.5, y: 100.5 })]
  return { game, units, target, ids: units.map((u) => u.id) }
}

test('straight and oblique trips spend the full speed budget every tick on all layers', () => {
  for (const kind of ['heli', 'bomber', 'jet', 'tank', 'heavy', 'builder', 'ship', 'sub'] as const) {
    const {
      game,
      units: [unit],
      ids,
    } = squad(kind, 1)
    if (defs[kind].layer === 'sea') game.map.tiles.fill(Tile.Water)
    for (const y of [70.5, 107.5]) {
      Object.assign(unit, { x: 20.5, y: 70.5 })
      const goal = { x: 120.5, y }
      game.order(0, { type: 'move', ids, ...goal })
      const start = distance(unit, goal)
      for (let tick = 1; tick <= 100; tick++) {
        game.step()
        const progress = start - distance(unit, goal)
        assert.ok(Math.abs(progress - (tick * defs[kind].speed) / TICKS_PER_SECOND) < 1e-8, kind)
      }
    }
  }
})

test('shortcuts check both sides of corners and thin off-centre crossings', () => {
  const { game } = squad('heli', 1)
  const paths = pathsFor(game.map)
  const from = { x: 50.5, y: 50.5 },
    to = { x: 51.5, y: 51.5 }
  const side = idx(51, 50)
  game.map.tiles[side] = Tile.Rock
  assert.ok(!paths.clear('air', from, to))
  assert.ok(!paths.clear('air', to, from))
  assert.ok(!paths.clear('air', { x: 50.95, y: 50.9 }, { x: 51.11, y: 51.1 }))
  game.map.tiles[side] = Tile.Water
  assert.ok(paths.clear('air', from, to))
  assert.ok(!paths.clear('land', from, to))
  game.map.tiles[side] = Tile.Bridge
  assert.ok(paths.clear('land', from, to))
})

test('a tank column shares a mountain pass without deadlocking at a bend', () => {
  const { game, units, ids } = squad('tank', 16, 26)
  const [start, goal] = game.map.starts
  units.forEach((unit, i) => {
    unit.x = start.x + ((i % 4) - 1.5) * 1.55
    unit.y = start.y + (Math.floor(i / 4) - 1.5) * 1.55
  })
  game.order(0, { type: 'move', ids, ...goal })
  for (let tick = 0; tick < 1100 && units.some((u) => game.hasDestination(u.id)); tick++) {
    game.step()
    for (const u of units) assert.ok(canEnter('land', game.map.tiles[idx(u.x, u.y)]))
  }
  for (const u of units) {
    assert.ok(!game.hasDestination(u.id))
    assert.ok(distance(u, goal) < 5)
  }
})

for (const type of ['attack', 'advance'] as const)
  test(type + ' spreads aircraft across the approach and fires while taking up positions', () => {
    const { game, units, target, ids } = squad('heli', 12)
    const order =
      type === 'attack'
        ? ({ type, ids, target: target.id } as const)
        : ({ type, ids, x: 145.5, y: target.y } as const)
    game.order(0, order)
    const width = () => Math.max(...units.map((u) => u.y)) - Math.min(...units.map((u) => u.y))
    const shots = new Set<number>()
    for (let tick = 1; tick <= 390; tick++) {
      game.step()
      if (tick === 200) assert.ok(width() > 5)
      if (tick === 340 && type === 'attack') game.order(0, order)
      for (const fx of game.state.fx) if (fx.type === 'shot') shots.add(fx.source)
      if (tick === 365) assert.equal(shots.size, units.length)
    }
    assert.ok(width() > 10)
    assert.ok(units.every((u) => distance(u, target) <= defs.heli.range + 1.25))
    const before = units.map((u) => ({ x: u.x, y: u.y }))
    target.hp = 0
    for (let tick = 0; tick < 160; tick++) game.step()
    if (type === 'attack') {
      units.forEach((u, i) => assert.ok(distance(before[i], u) < 1e-6))
    } else {
      assert.ok(units.every((u) => u.x > 142 && !game.hasDestination(u.id)))
    }
  })

test('bomb planes hover through multiple drops, then only manual planes seek the next nearby target', () => {
  for (const watch of [false, true]) {
    const {
      game,
      units: [plane],
      ids,
      target,
    } = squad('bombPlane', 1)
    game.config.watch = watch
    Object.assign(target, { x: plane.x + 8, y: plane.y, hp: 2 * defs.bombPlane.damage })
    const sub = createEntity(13, 1, 'sub', { x: target.x + 7, y: target.y })
    const ship = createEntity(12, 1, 'builderShip', { x: target.x + 4, y: target.y })
    const far = createEntity(11, 1, 'mine', { x: sub.x + 12, y: target.y })
    game.state.entities.push(sub, ship, far)
    game.order(0, { type: 'attack', ids, target: target.id })
    for (let tick = 0; tick < 35; tick++) game.step()
    assert.equal(target.hp, defs.bombPlane.damage)
    assert.ok(distance(plane, target) < 0.01)
    for (let tick = 0; tick < 12; tick++) game.step()
    assert.ok(target.hp <= 0)
    if (!watch) assert.deepEqual(game.snapshot().goals[plane.id], { type: 'attack', target: sub.id })
    for (let tick = 0; tick < 75; tick++) game.step()
    assert.equal(sub.hp <= 0, !watch)
    assert.equal(ship.hp, defs.builderShip.hp)
    assert.equal(far.hp, defs.mine.hp)
    assert.ok(distance(plane, watch ? target : sub) < 0.01)
  }
})

test('manual bombers resume an advance after a bombing run unless redirected', () => {
  for (const redirect of [false, true]) {
    const {
      game,
      units: [plane],
      ids,
      target,
    } = squad('bombPlane', 1)
    Object.assign(target, { x: plane.x + 5, y: plane.y, hp: 1 })
    const nearby = createEntity(12, 1, 'mine', { x: target.x, y: target.y + 6 })
    nearby.hp = 1
    game.state.entities.push(nearby)
    const goal = { x: plane.x + 24, y: plane.y }
    const retreat = { x: plane.x - 8, y: plane.y }
    game.order(0, { type: 'advance', ids, ...goal })
    for (let tick = 0; tick < 24; tick++) game.step()
    assert.ok(target.hp <= 0)
    assert.deepEqual(game.snapshot().goals[plane.id], { type: 'attack', target: nearby.id })
    if (redirect) game.order(0, { type: 'move', ids, ...retreat })
    for (let tick = 0; tick < 125; tick++) game.step()
    assert.equal(nearby.hp > 0, redirect)
    assert.ok(distance(plane, redirect ? retreat : goal) < 0.5)
  }
})

test('a move order keeps aircraft in lateral order and ignores buildings on the way', () => {
  const { game, units, ids, target } = squad('bomber', 6)
  units.forEach((u, i) => {
    u.y = target.y + (i - 2.5) * 1.7
  })
  game.order(0, { type: 'move', ids: ids.reverse(), x: 145.5, y: target.y })
  const goals = game.snapshot().goals
  const wings = units.map((u) => {
    const goal = goals[u.id]
    assert.ok(goal?.type === 'move')
    return cell(goal.dest).y
  })
  assert.deepEqual(
    wings,
    [...wings].sort((a, b) => a - b),
  )
  for (let tick = 0; tick < 450; tick++) game.step()
  assert.equal(target.hp, 100000)
  assert.ok(units.every((u) => u.x > 142 && !game.hasDestination(u.id)))
})

test('repeated orders at a map corner keep distinct, stable slots after arrival', () => {
  const { game, units, ids } = squad('heli', 12)
  const order = { type: 'move', ids, x: 0.1, y: 0.1 } as const
  game.order(0, order)
  const goals = game.snapshot().goals
  const slots = units.map((u) => {
    const goal = goals[u.id]
    assert.ok(goal?.type === 'move')
    return goal.dest
  })
  assert.equal(new Set(slots).size, units.length)
  for (let tick = 0; tick < 400; tick++) {
    if (tick % TICKS_PER_SECOND === 0) game.order(0, order)
    game.step()
  }
  game.order(0, order)
  units.forEach((u, i) => {
    assert.equal(idx(u.x, u.y), slots[i])
    assert.ok(!game.hasDestination(u.id))
  })
})

test('aircraft route around a ridge, reopen their front and fire on the far side', () => {
  const { game, units, ids, target } = squad('heli', 12)
  for (let y = 45; y < 82; y++) game.map.tiles[idx(60, y)] = Tile.Rock
  game.order(0, { type: 'attack', ids, target: target.id })
  const shots = new Set<number>()
  for (let tick = 0; tick < 480; tick++) {
    game.step()
    for (const u of units) assert.notEqual(game.map.tiles[idx(u.x, u.y)], Tile.Rock)
    for (const fx of game.state.fx) if (fx.type === 'shot') shots.add(fx.source)
  }
  assert.equal(shots.size, units.length)
  assert.ok(units.some((u) => u.y > target.y + 4))
  assert.ok(units.some((u) => u.y < target.y - 4))
})

test('pursuit updates a long straight route when the target changes course', () => {
  const {
    game,
    units: [jet],
    target,
    ids,
  } = squad('jet', 1)
  target.kind = 'heli'
  game.order(0, { type: 'attack', ids, target: target.id })
  for (let tick = 0; tick < 12; tick++) game.step()
  const turn = { x: jet.x, y: jet.y }
  target.x = jet.x
  target.y = jet.y + 60
  for (let tick = 0; tick < 20; tick++) game.step()
  assert.ok(jet.y > turn.y + 5)
  assert.ok(jet.x < turn.x + 3)
})
