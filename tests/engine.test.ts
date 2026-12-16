import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadBots } from './bots'
import { Paths } from '../src/game/pathfinding'
import { createEntity } from '../src/game/scenario'
import { Engine } from '../src/game/engine'
import { defs } from '../src/game/catalog'
import {
  W,
  H,
  distance,
  cell,
  idx,
  Tile,
  canEnter,
  TICKS_PER_SECOND,
  QUEUE_LIMIT,
  CAP,
  HQ_PROTECTION_RADIUS,
  type Controller,
} from '../src/game/model'

const game = (n = 4, seed = 427681, teams = n) =>
  new Engine({
    seed,
    watch: true,
    slots: Array.from({ length: n }, (_, p) => ({
      controller: (['medium', 'strong', 'easy'] as Controller[])[p % 3],
      name: '',
      color: p,
      team: p % teams,
      code: '',
    })),
  })
test('all three naval units can leave a coastal factory and sail a complete circuit', () => {
  for (const kind of ['ship', 'cruiser', 'sub'] as const) {
    const e = game(4)
    const home = e.map.starts[0]
    const ocean = new Paths(e.map).field('sea', 0)
    const berth = e.map.tiles.findIndex(
      (tile, i) => tile === Tile.Water && ocean[i] >= 0 && distance(cell(i), home) <= 17,
    )
    assert.ok(berth >= 0)
    e.state.players[0].gold = 1000
    e.order(0, { type: 'build', kind: 'port', ...cell(berth) })
    const port = e.state.entities.at(-1)!
    assert.equal(port.kind, 'port')
    e.order(0, { type: 'train', kind, id: port.id })
    for (let i = 0; i < defs[kind].seconds * TICKS_PER_SECOND; i++) e.step()
    const unit = e.state.entities.at(-1)!
    assert.equal(unit.kind, kind)
    const inset = Math.floor(e.map.seaLane / 2) + 0.5
    const first = { x: inset, y: inset }
    const route = [
      first,
      { x: W - inset, y: inset },
      { x: W - inset, y: H - inset },
      { x: inset, y: H - inset },
      first,
    ]
    for (const goal of route) {
      e.order(0, { type: 'move', ids: [unit.id], ...goal })
      for (let step = 0; step < 2000 && distance(unit, goal) > 0.01; step++) {
        e.step()
        assert.ok(canEnter('sea', e.map.tiles[idx(unit.x, unit.y)]))
      }
      assert.ok(distance(unit, goal) < 0.01, kind + ' failed to reach ' + JSON.stringify(goal))
    }
  }
})

test('ownership, gold, friendly targets, production and bounds', () => {
  const e = game(4, 151, 2),
    st = e.state
  const fac = st.entities[1]
  for (const p of [1, 2]) e.order(p, { type: 'train', id: fac.id, kind: 'tank' })
  e.order(0, { type: 'train', id: fac.id, kind: 'jet' })
  e.order(0, { type: 'build', x: NaN, y: 1, kind: 'mine' })
  assert.equal(st.players[0].gold, 480)
  e.order(0, { type: 'train', id: fac.id, kind: 'tank' })
  assert.equal(st.players[0].gold, 390)
  const u = st.entities[3],
    x = u.x
  e.order(0, { type: 'attack', ids: [u.id], target: st.entities[12].id })
  for (let i = 0; i < 30; i++) e.step()
  assert.equal(st.entities.length, 25)
  assert.equal(u.x, x)
})
test('buildings can exceed the old per-kind caps across the map and every mine earns gold', () => {
  const e = game(4, 427681, 2)
  const remote = e.map.starts[2] // A distant ally's HQ does not restrict placement.
  const player = e.state.players[0]
  player.gold = 10000
  for (const dx of [-7, -4, -1, 2, 5, 8]) {
    e.order(0, { type: 'build', kind: 'mine', x: remote.x + dx, y: remote.y - 5 })
    e.order(0, { type: 'build', kind: 'factory', x: remote.x + dx, y: remote.y + 5 })
  }
  const own = e.state.entities.filter((u) => u.p === 0)
  assert.equal(own.filter((u) => u.kind === 'mine').length, 7)
  assert.equal(own.filter((u) => u.kind === 'factory').length, 7)
  const balance = 10000 - 6 * (defs.mine.cost + defs.factory.cost)
  assert.equal(player.gold, balance)
  for (let i = 0; i < 10; i++) e.step()
  assert.equal(player.gold, balance + 9 + 7 * 10)
})

test('global placement still checks terrain, map edges, occupied sites and cost', () => {
  const e = game(2)
  const { players, entities } = e.state
  const land = { x: e.map.starts[0].x, y: e.map.starts[0].y - 5 }
  const water = cell(e.map.tiles.indexOf(Tile.Water))
  const rock = cell(e.map.tiles.indexOf(Tile.Rock))
  assert.ok(rock.x >= 0)
  const before = entities.length
  for (const point of [water, rock, e.map.starts[0], { x: W, y: 0 }, { x: -1, y: 5 }]) {
    e.order(0, { type: 'build', kind: 'mine', ...point })
  }
  e.order(0, { type: 'build', kind: 'port', ...land })
  assert.equal(players[0].gold, 480)
  players[0].gold = defs.mine.cost - 1
  e.order(0, { type: 'build', kind: 'mine', ...land })
  assert.equal(entities.length, before)
  assert.equal(players[0].gold, defs.mine.cost - 1)
})

test('HQ protection follows teams, includes the snapped boundary and ends with each HQ', () => {
  const e = game(4, 427681, 2)
  e.config.watch = false
  const { state, map } = e
  const [home, enemy, , otherEnemy] = map.starts
  const site = { x: enemy.x, y: enemy.y - 5 }
  const edge = { x: enemy.x, y: enemy.y - HQ_PROTECTION_RADIUS }
  const before = state.entities.length
  e.order(0, { type: 'build', kind: 'cannon', ...site })
  assert.equal(state.notice, '敌方大本营保护区内禁止建造')
  // The raw pointer is just outside the circle, but the chosen cell is on it.
  e.order(0, { type: 'build', kind: 'turret', x: edge.x, y: edge.y - 0.45 })
  e.order(1, { type: 'build', kind: 'mine', x: home.x, y: home.y - 5 })
  map.tiles[idx(otherEnemy.x, otherEnemy.y - 6)] = Tile.Water
  e.order(0, { type: 'build', kind: 'port', x: otherEnemy.x, y: otherEnemy.y - 6 })
  assert.equal(state.entities.length, before)
  assert.equal(state.fx.length, 0)
  assert.deepEqual(
    state.players.map((pl) => pl.gold),
    [480, 480, 480, 480],
  )

  // Moving one cell tangentially takes the center outside the circle.
  e.order(0, { type: 'build', kind: 'turret', x: edge.x + 1, y: edge.y })
  assert.equal(state.players[0].gold, 480 - defs.turret.cost)
  const hq = state.entities.find((u) => u.p === 1 && u.kind === 'hq')!
  hq.hp = 0
  e.step()
  e.order(0, { type: 'build', kind: 'turret', ...site })
  assert.equal(state.players[0].gold, 480 - 2 * defs.turret.cost)
  e.order(2, { type: 'build', kind: 'factory', x: otherEnemy.x, y: otherEnemy.y + 5 })
  assert.equal(state.players[2].gold, 480)
})

test('the built-in AI can expand beyond crowded starting terrain', async (t) => {
  const e = game(2)
  e.config.slots[0].controller = 'strong'
  const home = e.map.starts[0]
  for (let i = 0; i < e.map.tiles.length; i++) {
    if (distance(cell(i), home) < 20) e.map.tiles[i] = Tile.Rock
  }
  const step = await loadBots(t, e)
  step(0)
  assert.ok(e.state.entities.some((u) => u.kind === 'mine' && u.p === 0 && distance(u, home) >= 20))
})

test('batch production charges once per eligible factory and respects both capacity limits', () => {
  const e = game(2)
  const { entities, players } = e.state
  const home = e.map.starts[0]
  const factories = Array.from({ length: 5 }, (_, i) => createEntity(100 + i, 0, 'factory', home))
  const air = createEntity(105, 0, 'airfield', home)
  const enemy = createEntity(106, 1, 'factory', home)
  entities.push(...factories, air, enemy)
  const ids = [...factories.map((f) => f.id), factories[0].id, air.id, enemy.id]
  const train = () => e.order(0, { type: 'train', ids, kind: 'tank' })
  const lengths = () => factories.map((f) => f.queue.length)
  const cost = defs.tank.cost
  players[0].gold = 6 * cost
  train()
  assert.deepEqual(lengths(), [1, 1, 1, 1, 1])
  assert.equal(players[0].gold, cost)
  assert.equal(air.queue.length + enemy.queue.length, 0)
  assert.equal(QUEUE_LIMIT, 15)
  factories[0].queue = Array(QUEUE_LIMIT).fill('tank')
  factories[1].queue.push('heavy')
  train()
  assert.deepEqual(lengths(), [15, 2, 2, 1, 1])
  assert.equal(players[0].gold, 0)
  players[0].gold = 100 * cost
  for (let i = 0; i < QUEUE_LIMIT; i++) train()
  assert.equal(
    lengths().reduce((a, b) => a + b),
    CAP - 3,
  )
  assert.equal(players[0].gold, (100 - (CAP - 3 - 21)) * cost)
})

test('factory capacity, costs and completion times agree with the catalog', () => {
  const e = game(2)
  const player = e.state.players[0]
  const factory = e.state.entities.find((u) => u.p === 0 && u.kind === 'factory')!
  const { cost, seconds, hp } = defs.tank
  player.gold = cost * (QUEUE_LIMIT + 1)
  for (let i = 0; i <= QUEUE_LIMIT; i++) {
    e.order(0, { type: 'train', kind: 'tank', id: factory.id })
  }
  assert.equal(factory.queue.length, QUEUE_LIMIT)
  assert.equal(player.gold, cost)
  for (let i = 1; i < seconds * TICKS_PER_SECOND; i++) e.step()
  assert.equal(factory.queue.length, QUEUE_LIMIT)
  e.step()
  const tank = e.state.entities.at(-1)!
  assert.equal(tank.kind, 'tank')
  assert.equal(tank.hp, hp)
  assert.equal(factory.queue.length, QUEUE_LIMIT - 1)
  assert.equal(factory.work, 0)
  assert.equal(player.gold, cost + seconds * (defs.hq.income + defs.mine.income))
})

test('completion effects are emitted once for successful creation, even before the first step', () => {
  const e = game(2)
  const { state } = e
  const home = e.map.starts[0]
  assert.equal(state.fx.length, 0)
  e.order(0, { type: 'build', kind: 'turret', ...home })
  assert.equal(state.fx.length, 0)
  const site = { x: home.x, y: home.y - 5 }
  e.order(0, { type: 'build', kind: 'turret', ...site })
  e.order(0, { type: 'build', kind: 'turret', ...site })
  e.order(0, { type: 'build', kind: 'turret', x: home.x + 5, y: home.y - 5 })
  assert.deepEqual(
    state.fx.map((f) => [f.type, f.tick, f.id]),
    [
      ['construction', 0, 1],
      ['construction', 0, 2],
    ],
  )
  assert.equal(state.fx[0].x, state.entities.at(-2)!.x)
  const factory = state.entities[1]
  e.order(0, { type: 'train', id: factory.id, kind: 'tank' })
  assert.equal(state.fx.length, 2)
  for (let i = 0; i < 29; i++) e.step()
  assert.equal(state.fx.length, 0)
  e.step()
  assert.deepEqual(
    state.fx.map((f) => [f.type, f.tick, f.id]),
    [['ready', 30, 3]],
  )
  assert.equal(state.fx[0].p, 0)
  assert.ok(distance(state.fx[0], factory) < 4)
  e.step()
  assert.equal(state.fx.length, 1)
})
for (const [players, teams] of [
  [2, 2],
  [4, 4],
  [4, 2],
  [8, 3],
])
  test('AI match ' + players + ' players / ' + teams + ' teams', async (t) => {
    const e = game(players, 427681, teams)
    const step = await loadBots(t, e)
    for (let i = 0; i < 6000 && e.state.winner === null; i++) {
      if (i % TICKS_PER_SECOND === 0) e.config.slots.forEach((_, p) => step(p))
      e.step()
      if (i % TICKS_PER_SECOND === 0)
        for (const u of e.state.entities)
          assert.ok(canEnter(defs[u.kind].layer, e.map.tiles[idx(u.x, u.y)]))
    }
    console.log('ticks', e.state.tick, 'winner', e.state.winner, 'units left', e.state.entities.length)
    assert.notEqual(e.state.winner, null)
  })

test('airfields and shipyards produce every unit type on valid terrain', () => {
  const e = game(2),
    own = e.state.players[0],
    home = e.map.starts[0]
  const portCell = e.map.tiles.findIndex(
    (tile, i) => tile === Tile.Water && distance(cell(i), home) > 60,
  )
  assert.ok(portCell >= 0)
  own.gold = 8000
  e.order(0, { type: 'build', kind: 'airfield', x: home.x, y: home.y - 4 })
  e.order(0, { type: 'build', kind: 'port', x: portCell % W, y: Math.floor(portCell / W) })
  const port = e.state.entities.find((u) => u.kind === 'port')!
  const air = e.state.entities.find((u) => u.kind === 'airfield')!
  const factory = e.state.entities.find((u) => u.kind === 'factory')!
  for (const kind of ['ship', 'cruiser', 'sub'] as const)
    e.order(0, { type: 'train', id: port.id, kind })
  for (const kind of ['heli', 'bomber', 'jet'] as const) e.order(0, { type: 'train', id: air.id, kind })
  e.order(0, { type: 'train', id: factory.id, kind: 'heavy' })
  const produced = new Set<number>()
  for (let i = 0; i < 180; i++) {
    e.step()
    for (const f of e.state.fx) if (f.type === 'ready') produced.add(f.id)
  }
  assert.equal(produced.size, 7)
  for (const kind of ['tank', 'heavy', 'heli', 'bomber', 'jet', 'ship', 'cruiser', 'sub'] as const) {
    const unit = e.state.entities.find((u) => u.kind === kind)!
    assert.ok(unit)
    assert.ok(canEnter(defs[unit.kind].layer, e.map.tiles[idx(unit.x, unit.y)]))
  }
})
test('commands move a squad between bases while respecting terrain', () => {
  const e = game(2)
  // Isolate navigation from enemy fire while moving into the opposing base.
  e.state.entities = e.state.entities.filter((u) => u.p === 0 || defs[u.kind].damage === 0)
  const u = e.state.entities[3],
    goal = e.map.starts[1]
  e.order(0, { type: 'move', ids: [u.id], ...goal })
  for (let i = 0; i < 1800; i++) {
    e.step()
    assert.ok(canEnter('land', e.map.tiles[idx(u.x, u.y)]))
    if (Math.hypot(u.x - goal.x, u.y - goal.y) < 1) return
  }
  assert.fail('Unit failed to reach its destination')
})
