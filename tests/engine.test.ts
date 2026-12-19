import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadBots } from './bots'
import { createEntity } from '../src/game/scenario'
import { defs } from '../src/game/catalog'
import {
  distance,
  cell,
  idx,
  Tile,
  canEnter,
  buildProgress,
  TICKS_PER_SECOND,
  BUILD_RANGE,
} from '../src/game/model'
import { STARTING_GOLD } from '../src/game/rules'
import { game, builder, advanceTicks, gameConfig, TestEngine } from './fixtures'

test('sparse scenario IDs and newly added workers are ready before the first snapshot', () => {
  const home = { x: 60, y: 70 }
  const e = new TestEngine(gameConfig(2), [
    createEntity(1000, 0, 'builder', home),
    createEntity(5, 1, 'hq', { x: 130, y: 80 }),
  ])
  e.map.tiles.fill(Tile.Land)
  assert.equal(e.state.players[0].gold, 480)
  const worker = e.addWorker(home.x - 3, home.y - 5)
  assert.equal(worker.id, 1001)
  assert.ok(e.snapshot().entities.includes(worker))
  e.step()
  e.order(0, { type: 'build', id: worker.id, kind: 'mine', x: worker.x, y: worker.y })
  const site = e.state.entities.at(-1)!
  assert.equal(site.id, 1002)
  assert.deepEqual(e.snapshot().buildQueues[worker.id], [site.id])
  assert.equal(e.state.players[0].gold, STARTING_GOLD - defs.mine.cost)
})

test('ownership, gold, friendly targets, production and bounds', () => {
  const e = game(4, 151, 2),
    st = e.state
  const fac = st.entities[1]
  for (const p of [1, 2]) e.order(p, { type: 'train', id: fac.id, kind: 'tank' })
  e.order(0, { type: 'train', id: fac.id, kind: 'jet' })
  e.order(0, { type: 'build', id: builder(e).id, x: NaN, y: 1, kind: 'mine' })
  assert.equal(st.players[0].gold, STARTING_GOLD)
  e.order(0, { type: 'train', id: fac.id, kind: 'tank' })
  assert.equal(st.players[0].gold, STARTING_GOLD - defs.tank.cost)
  const u = st.entities[3],
    x = u.x
  e.order(0, {
    type: 'attack',
    ids: [u.id],
    target: st.entities.find((u) => u.p === 2 && u.kind === 'tank')!.id,
  })
  for (let i = 0; i < 30; i++) e.step()
  assert.equal(st.entities.length, 29)
  assert.equal(u.x, x)
})

test('the built-in AI can expand beyond crowded starting terrain', async (t) => {
  const e = game(2)
  e.config.slots[0].controller = 'strong'
  const worker = builder(e)
  const start = { x: worker.x, y: worker.y }
  for (let i = 0; i < e.map.tiles.length; i++) {
    if (distance(cell(i), start) <= BUILD_RANGE) e.map.tiles[i] = Tile.Bridge
  }
  const step = await loadBots(t, e)
  step(0)
  assert.ok(e.hasDestination(worker.id))
  const mines = () => e.state.entities.filter((u) => u.kind === 'mine' && u.p === 0)
  assert.equal(mines().length, 2)
  const site = mines()[1]
  assert.equal(e.buildTarget(worker.id), site.id)
  assert.equal(buildProgress(site), 0)
  for (let i = 0; i < 6 && buildProgress(site) === 0; i++) {
    advanceTicks(e, TICKS_PER_SECOND)
    step(0)
  }
  assert.ok(buildProgress(site) > 0)
  assert.ok(distance(site, start) > BUILD_RANGE)
  assert.ok(distance(worker, site) <= BUILD_RANGE)
})

test('placement and completion effects are emitted separately, once per accepted order', () => {
  const e = game(2)
  const { state } = e
  const home = e.map.starts[0]
  assert.equal(state.fx.length, 0)
  e.order(0, { type: 'build', id: builder(e).id, kind: 'turret', ...home })
  assert.equal(state.fx.length, 0)
  const site = { x: home.x, y: home.y - 5 }
  const second = e.addWorker(home.x + 5, home.y - 3)
  e.order(0, { type: 'build', id: builder(e).id, kind: 'turret', ...site })
  e.order(0, { type: 'build', id: builder(e).id, kind: 'turret', ...site })
  e.order(0, { type: 'build', id: second.id, kind: 'turret', x: home.x + 5, y: home.y - 5 })
  assert.deepEqual(
    state.fx.map((f) => [f.type, f.tick, f.id]),
    [
      ['buildStart', 0, 1],
      ['buildStart', 0, 2],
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
  const end = defs.turret.seconds * TICKS_PER_SECOND
  advanceTicks(e, end - state.tick)
  assert.deepEqual(
    state.fx.map((effect) => [effect.type, effect.tick, effect.id]),
    [
      ['construction', end, 4],
      ['construction', end, 5],
    ],
  )
  advanceTicks(e, 6)
  assert.equal(state.fx.length, 0)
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

test('a tank pushed off its route replans instead of crossing water toward a stale waypoint', () => {
  const engine = game(2, 20)
  const tank = engine.state.entities[3]
  Object.assign(tank, { x: 50.5, y: 45.5 })
  engine.map.tiles[idx(50, 46)] = Tile.Water
  const goal = { x: 56.5, y: 45.5 }
  engine.order(0, { type: 'advance', ids: [tank.id], ...goal })
  engine.step()
  Object.assign(tank, { x: 49.95, y: 46.45 })
  for (let tick = 0; tick < 60 && engine.hasDestination(tank.id); tick++) {
    engine.step()
    assert.ok(canEnter('land', engine.map.tiles[idx(tank.x, tank.y)]))
  }
  assert.ok(distance(tank, goal) < 0.01)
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
