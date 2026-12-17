import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadBots } from './bots'
import { Paths } from '../src/game/pathfinding'
import { createEntity } from '../src/game/scenario'
import { Engine } from '../src/game/engine'
import { planBuild } from '../src/game/construction'
import { building, defs, structures, type Kind } from '../src/game/catalog'
import {
  W,
  H,
  distance,
  cell,
  buildingCenter,
  idx,
  Tile,
  canEnter,
  buildProgress,
  visibleTowerRange,
  TICKS_PER_SECOND,
  QUEUE_LIMIT,
  CAP,
  HQ_PROTECTION_RADIUS,
  BUILD_RANGE,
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

const builder = (e: Engine, p = 0) => e.state.entities.find((u) => u.p === p && u.kind === 'builder')!

function addWorker(e: Engine, x: number, y: number, kind: 'builder' | 'builderShip' = 'builder') {
  const worker = createEntity(1000 + e.state.entities.length, 0, kind, { x, y })
  e.state.entities.push(worker)
  return worker
}

function advanceTicks(engine: Engine, ticks: number) {
  for (let tick = 0; tick < ticks; tick++) engine.step()
}

test('only the correct producers can train construction units and both consume population', () => {
  const e = game(2)
  const { entities, players } = e.state
  const [hq, factory] = entities
  const port = createEntity(100, 0, 'port', cell(e.map.tiles.indexOf(Tile.Water)))
  const airfield = createEntity(101, 0, 'airfield', e.map.starts[0])
  entities.push(port, airfield)
  for (const kind of ['builder', 'builderShip'] as const)
    e.order(0, { type: 'train', ids: [hq.id, factory.id, port.id, airfield.id], kind })
  assert.deepEqual(
    [hq.queue, factory.queue, port.queue, airfield.queue],
    [['builder'], ['builder'], ['builderShip'], []],
  )
  assert.equal(players[0].gold, 480 - 2 * defs.builder.cost - defs.builderShip.cost)
  advanceTicks(e, defs.builderShip.seconds * TICKS_PER_SECOND)
  assert.equal(e.state.entities.filter((u) => u.p === 0 && u.kind === 'builder').length, 3)
  assert.equal(e.state.entities.filter((u) => u.p === 0 && u.kind === 'builderShip').length, 1)
})

test('either construction unit can start every buildable structure across a shoreline', () => {
  for (const kind of ['builder', 'builderShip'] as const) {
    const e = game(2)
    const worker = builder(e)
    worker.kind = kind
    e.state.players[0].gold = 10000
    for (const [i, structure] of structures.entries()) {
      const site = { x: 90.5 + 5 * i, y: 80.5 }
      Object.assign(worker, { x: site.x, y: site.y + 3 })
      e.map.tiles[idx(worker.x, worker.y)] = kind === 'builder' ? Tile.Land : Tile.Water
      for (const dx of [0, 1])
        for (const dy of [0, 1])
          e.map.tiles[idx(site.x + dx, site.y + dy)] = structure === 'port' ? Tile.Water : Tile.Land
      e.order(0, { type: 'build', id: worker.id, kind: structure, ...site })
      const created = e.state.entities.at(-1)!
      assert.equal(created.kind, structure)
      assert.deepEqual({ x: created.x, y: created.y }, buildingCenter(structure, site))
      assert.equal(created.hp, 1)
      assert.ok(created.buildRemaining > 0)
    }
  }
})

test('two-tile towers share edges, reject overlapping corners and reuse the same snapped site', () => {
  const e = game(2)
  e.map.tiles.fill(Tile.Land)
  e.state.players[0].gold = 2000
  const worker = builder(e)
  Object.assign(worker, { x: 100, y: 77 })
  const order = { type: 'build', id: worker.id, kind: 'turret', x: 100, y: 80 } as const
  for (const dx of [-1, 0])
    for (const dy of [-1, 0]) {
      const i = idx(order.x + dx, order.y + dy)
      e.map.tiles[i] = Tile.Rock
      assert.equal(planBuild(e, 0, order), '只能在平地建造')
      e.map.tiles[i] = Tile.Land
    }
  for (const x of [0.4, W - 0.4]) assert.equal(planBuild(e, 0, { ...order, x }), '超出地图边界')
  for (const [i, kind] of (['turret', 'cannon', 'aa'] as const).entries()) {
    const x = order.x + i * 2
    const site = { ...order, kind, x: x - 0.4, y: order.y + 0.4 }
    const gold = e.state.players[0].gold
    e.order(0, site)
    const tower = e.state.entities.at(-1)!
    assert.deepEqual([tower.kind, tower.x, tower.y], [kind, x, order.y])
    e.order(0, { ...site, x: x + 0.4, y: order.y - 0.4 })
    assert.equal(e.state.entities.at(-1), tower)
    assert.equal(e.state.players[0].gold, gold - defs[kind].cost)
    assert.equal(planBuild(e, 0, { ...site, x: x + 1, y: order.y + 1 }), '距离其他建筑太近')
  }
  assert.equal(planBuild(e, 0, { ...order, kind: 'mine', x: 98.5, y: 78.5 }), '距离其他建筑太近')
  assert.equal(typeof planBuild(e, 0, { ...order, kind: 'mine', x: 97.5 }), 'object')
})

test('construction uses the live owner and the snapped cell centre, including the range boundary', () => {
  const e = game(3, 20, 2)
  const worker = builder(e)
  const ally = builder(e, 2)
  Object.assign(ally, { x: worker.x, y: worker.y })
  const order = {
    type: 'build',
    id: worker.id,
    kind: 'mine',
    x: worker.x + BUILD_RANGE,
    y: worker.y,
  } as const
  const before = e.state.entities.length
  for (const id of [ally.id, e.state.entities[0].id, e.state.entities[3].id, -1])
    e.order(0, { ...order, id })
  worker.hp = 0
  e.order(0, order)
  assert.equal(e.state.entities.length, before)
  assert.deepEqual(e.state.clearedSites, [])
  assert.equal(e.state.players[0].gold, 480)
  worker.hp = defs.builder.hp
  e.order(0, { ...order, x: order.x + 0.49 })
  const site = e.state.entities.at(-1)!
  assert.equal(site.kind, 'mine')
  assert.equal(site.x, order.x)
  assert.equal(e.state.players[0].gold, 480 - defs.mine.cost)
  e.step()
  assert.equal(site.buildRemaining, defs.mine.seconds * TICKS_PER_SECOND - 1)
  worker.hp = 0
  const remaining = site.buildRemaining
  advanceTicks(e, remaining)
  assert.equal(site.buildRemaining, remaining)
  assert.equal(site.hp, 1)
  const replacement = addWorker(e, site.x, site.y + 2)
  e.order(0, { type: 'assist', ids: [replacement.id], target: site.id })
  advanceTicks(e, remaining)
  assert.equal(site.hp, defs.mine.hp)
})

test('a remote site is reserved once, waits for arrival and releases a worker if destroyed', () => {
  const e = game(2, 20)
  e.map.tiles.fill(Tile.Land)
  const w = builder(e)
  const origin = { ...w }
  const order = { type: 'build', kind: 'mine', id: w.id, x: w.x + 16, y: w.y } as const
  e.order(0, order)
  const site = e.state.entities.at(-1)!
  assert.equal(site.kind, 'mine')
  assert.equal(site.hp, 1)
  assert.equal(e.state.players[0].gold, 480 - defs.mine.cost)
  assert.deepEqual(e.snapshot().goals[w.id], { type: 'build', target: site.id })
  assert.ok(e.hasDestination(w.id))
  advanceTicks(e, TICKS_PER_SECOND)
  assert.ok(distance(origin, w) > 1 && distance(w, site) > BUILD_RANGE)
  assert.equal(buildProgress(site), 0)
  for (let i = 0; i < 80 && e.hasDestination(w.id); i++) {
    e.order(0, order)
    e.step()
    if (distance(w, site) > BUILD_RANGE) assert.equal(buildProgress(site), 0)
  }
  assert.ok(distance(w, site) <= BUILD_RANGE)
  assert.equal(site.buildRemaining, defs.mine.seconds * TICKS_PER_SECOND - 1)
  assert.equal(e.buildTarget(w.id), site.id)
  assert.equal(e.state.clearedSites.length, 1)
  assert.equal(
    e.state.players[0].gold,
    480 -
      defs.mine.cost +
      Math.floor(e.state.tick / TICKS_PER_SECOND) * (defs.hq.income + defs.mine.income),
  )
  site.hp = 0
  e.step()
  assert.equal(e.buildTarget(w.id), null)
  assert.equal(e.snapshot().goals[w.id], undefined)
})

test('group construction counts each worker once and joining or resuming is free', () => {
  const e = game(2)
  const w = builder(e)
  const other = addWorker(e, w.x + 2, w.y)
  const ids = [w.id, other.id, w.id, e.state.entities[3].id, builder(e, 1).id]
  const order = { type: 'build', kind: 'mine', ids, x: w.x, y: w.y - 3 } as const
  e.state.players[0].gold = defs.mine.cost
  e.order(0, order)
  const site = e.state.entities.at(-1)!
  e.order(0, order)
  assert.equal(e.state.players[0].gold, 0)
  assert.equal(e.state.fx.filter((f) => f.type === 'buildStart').length, 1)
  assert.equal(e.buildTarget(e.state.entities[3].id), null)
  assert.equal(e.buildTarget(builder(e, 1).id), null)
  const total = defs.mine.seconds * TICKS_PER_SECOND
  e.step()
  assert.equal(site.buildRemaining, total - 2)
  e.order(0, { type: 'stop', ids: [w.id] })
  e.step()
  assert.equal(site.buildRemaining, total - 3)
  e.order(0, { type: 'move', ids: [other.id], x: w.x + 3, y: w.y })
  e.step()
  assert.equal(site.buildRemaining, total - 3)
  e.order(0, { type: 'assist', ids: [w.id], target: site.id })
  e.order(0, { ...order, ids: [other.id] })
  assert.equal(e.state.players[0].gold, 0)
  advanceTicks(e, (total - 4) / 2)
  assert.equal(site.buildRemaining, 1)
  e.step()
  assert.equal(site.hp, defs.mine.hp)
  assert.equal(site.buildRemaining, 0)
  assert.equal(e.state.fx.filter((f) => f.type === 'construction').length, 1)
  for (const id of ids) assert.equal(e.buildTarget(id), null)
})

test('workers arriving from the same direction stay inside the construction circle together', () => {
  const e = game(2)
  const a = builder(e)
  const b = addWorker(e, a.x - 1, a.y)
  e.map.tiles.fill(Tile.Land)
  const ids = [a.id, b.id]
  e.order(0, { type: 'build', ids, kind: 'mine', x: a.x + 16, y: a.y })
  const site = e.state.entities.at(-1)!
  advanceTicks(e, 60)
  const remaining = site.buildRemaining
  assert.ok(remaining > 20)
  for (let i = 1; i <= 10; i++) {
    e.step()
    for (const worker of [a, b]) assert.ok(distance(worker, site) <= BUILD_RANGE)
    assert.equal(site.buildRemaining, remaining - 2 * i)
  }
  e.order(0, { type: 'build', ids, kind: 'turret', x: a.x - 15, y: a.y - 5 })
  const next = e.state.entities.at(-1)!
  assert.ok(ids.every((id) => e.hasDestination(id)))
  next.hp = 0
  e.step()
  for (const id of ids) {
    assert.equal(e.buildTarget(id), null)
    assert.equal(e.hasDestination(id), false)
  }
})

test('reassignment replaces exactly one task, invalid orders leave it intact', () => {
  const e = game(2)
  const w = builder(e),
    ids = [w.id]
  e.order(0, { type: 'build', ids, kind: 'turret', x: w.x - 4, y: w.y })
  const first = e.state.entities.at(-1)!
  advanceTicks(e, 5)
  const work = first.buildRemaining
  e.order(0, { type: 'build', ids, kind: 'turret', x: w.x + 4, y: w.y })
  const second = e.state.entities.at(-1)!
  assert.notEqual(first, second)
  e.order(0, { type: 'assist', ids, target: e.state.entities[0].id })
  e.order(0, { type: 'build', ids, kind: 'hq', x: w.x + 4, y: w.y })
  e.order(1, { type: 'assist', ids: [builder(e, 1).id], target: second.id })
  assert.equal(e.buildTarget(builder(e, 1).id), null)
  assert.equal(e.buildTarget(w.id), second.id)
  e.step()
  assert.equal(first.buildRemaining, work)
  assert.equal(second.buildRemaining, defs.turret.seconds * TICKS_PER_SECOND - 1)
  e.order(0, { type: 'assist', ids, target: first.id })
  advanceTicks(e, work)
  assert.equal(first.buildRemaining, 0)
  assert.equal(second.buildRemaining, defs.turret.seconds * TICKS_PER_SECOND - 1)
})

test('a ship sails into range to join a land worker but cannot place an unreachable inland site', () => {
  const e = game(2)
  const w = builder(e)
  const { x, y } = w
  e.map.tiles.fill(Tile.Land)
  for (let dx = 0; dx <= 22; dx++) e.map.tiles[idx(x + dx, y - 6)] = Tile.Water
  const ship = addWorker(e, x + 20, y - 6, 'builderShip')
  const site = { x, y: y - 3 }
  const before = e.state.players[0].gold
  e.order(0, { type: 'build', id: ship.id, kind: 'mine', x: x + 12, y: y + 5 })
  assert.equal(e.state.players[0].gold, before)
  e.order(0, { type: 'build', ids: [ship.id, w.id], kind: 'mine', ...site })
  const mine = e.state.entities.at(-1)!
  assert.equal(e.buildTarget(ship.id), mine.id)
  assert.ok(e.hasDestination(ship.id))
  advanceTicks(e, 10)
  assert.equal(mine.buildRemaining, defs.mine.seconds * TICKS_PER_SECOND - 10)
  for (let tick = 0; tick < 100 && e.hasDestination(ship.id); tick++) e.step()
  assert.ok(distance(ship, site) <= BUILD_RANGE)
  assert.equal(e.map.tiles[idx(ship.x, ship.y)], Tile.Water)
  const work = mine.buildRemaining
  assert.ok(work >= 2)
  e.step()
  assert.equal(mine.buildRemaining, work - 2)
})

test('each mobile unit and each production building independently keeps a player alive', () => {
  for (const kind of Object.keys(defs) as Kind[]) {
    const e = game(2)
    const survivor = createEntity(1, 0, kind, e.map.starts[0])
    e.state.entities = [...e.state.entities.filter((u) => u.p === 1), survivor]
    e.step()
    const keepsPlaying = !building(kind) || ['hq', 'factory', 'airfield', 'port'].includes(kind)
    assert.equal(e.state.players[0].alive, keepsPlaying, kind)
    assert.equal(e.state.winner, keepsPlaying ? null : 1, kind)
  }
})

test('a player can recover from only a builder via an unfinished factory and lose the last unit later', () => {
  const e = game(2)
  const worker = builder(e)
  const { state } = e
  for (const u of state.entities) if (u.p === 0 && u !== worker && u.kind !== 'mine') u.hp = 0
  e.step()
  assert.equal(state.winner, null)
  e.order(0, { type: 'build', id: worker.id, kind: 'factory', x: worker.x, y: worker.y - 3 })
  const factory = state.entities.at(-1)!
  advanceTicks(e, factory.buildRemaining)
  worker.hp = 0
  e.step()
  assert.equal(state.winner, null)
  e.order(0, { type: 'train', id: factory.id, kind: 'tank' })
  advanceTicks(e, defs.tank.seconds * TICKS_PER_SECOND)
  const tank = state.entities.at(-1)!
  assert.equal(tank.kind, 'tank')
  factory.hp = 0
  e.step()
  assert.equal(state.winner, null)
  tank.hp = 0
  e.step()
  assert.equal(state.winner, 1)
  assert.ok(state.entities.every((u) => u.p !== 0))
})

test('teammates stay in play independently and simultaneous last losses draw', () => {
  const e = game(3, 20, 2)
  for (const u of e.state.entities) if (u.p === 0) u.hp = 0
  e.step()
  assert.deepEqual(
    e.state.players.map((p) => p.alive),
    [false, true, true],
  )
  assert.equal(e.state.winner, null)
  for (const u of e.state.entities) if (u.kind !== 'mine') u.hp = 0
  e.step()
  assert.equal(e.state.winner, -1)
  assert.deepEqual(e.state.entities, [])
})

test('all naval units can leave a coastal factory and sail a complete circuit', () => {
  for (const kind of ['ship', 'cruiser', 'sub', 'builderShip'] as const) {
    const e = game(4)
    const home = e.map.starts[0]
    const paths = new Paths(e.map)
    const ocean = paths.field('sea', 0)
    const berth = e.map.tiles.findIndex(
      (tile, i) => tile === Tile.Water && ocean[i] >= 0 && distance(cell(i), home) <= 17,
    )
    assert.ok(berth >= 0)
    const worker = builder(e)
    const coast = cell(paths.destination('land', worker, cell(berth)))
    e.order(0, { type: 'move', ids: [worker.id], ...coast })
    advanceTicks(e, 200)
    assert.ok(distance(worker, cell(berth)) <= BUILD_RANGE)
    e.state.players[0].gold = 1000
    e.order(0, { type: 'build', id: builder(e).id, kind: 'port', ...cell(berth) })
    const port = e.state.entities.at(-1)!
    assert.equal(port.kind, 'port')
    advanceTicks(e, defs.port.seconds * TICKS_PER_SECOND)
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
  e.order(0, { type: 'build', id: builder(e).id, x: NaN, y: 1, kind: 'mine' })
  assert.equal(st.players[0].gold, 480)
  e.order(0, { type: 'train', id: fac.id, kind: 'tank' })
  assert.equal(st.players[0].gold, 390)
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
test('buildings can exceed the old per-kind caps across the map and every mine earns gold', () => {
  const e = game(4, 427681, 2)
  const remote = e.map.starts[2] // A distant ally's HQ does not restrict placement.
  const player = e.state.players[0]
  player.gold = 10000
  for (const dx of [-7, -4, -1, 2, 5, 8]) {
    for (const [kind, dy] of [
      ['mine', -5],
      ['factory', 5],
    ] as const) {
      const worker = addWorker(e, remote.x + dx, remote.y + dy / 2)
      e.order(0, { type: 'build', id: worker.id, kind, x: remote.x + dx, y: remote.y + dy })
    }
  }
  const own = e.state.entities.filter((u) => u.p === 0)
  assert.equal(own.filter((u) => u.kind === 'mine').length, 7)
  assert.equal(own.filter((u) => u.kind === 'factory').length, 7)
  const balance = 10000 - 6 * (defs.mine.cost + defs.factory.cost)
  assert.equal(player.gold, balance)
  advanceTicks(e, defs.mine.seconds * TICKS_PER_SECOND)
  const before = balance + defs.mine.seconds * (defs.hq.income + defs.mine.income)
  assert.equal(player.gold, before)
  advanceTicks(e, TICKS_PER_SECOND)
  assert.equal(player.gold, before + defs.hq.income + 7 * defs.mine.income)
})

test('all new buildings have 1 HP until their last construction tick, unlike starting assets', () => {
  const engine = game(2)
  const { state, map } = engine
  assert.ok(state.entities.every((unit) => !unit.buildRemaining && unit.hp === defs[unit.kind].hp))
  state.players[0].gold = 10000
  const home = map.starts[0]
  const sites = structures.map((kind, index) => {
    const site = {
      x: home.x - 10 + 3 * index,
      y: home.y + (kind === 'repairTower' ? defs.repairTower.range : -6),
    }
    const worker = addWorker(engine, site.x, site.y + 2)
    map.tiles[idx(site.x, site.y)] = kind === 'port' ? Tile.Water : Tile.Land
    engine.order(0, { type: 'build', id: worker.id, kind, ...site })
    const entity = state.entities.at(-1)!
    assert.equal(entity.kind, kind)
    assert.equal(entity.hp, 1)
    assert.equal(buildProgress(entity), 0)
    assert.ok(defs[kind].seconds > 0)
    return entity
  })
  const duration = Math.max(...sites.map((s) => s.buildRemaining))
  for (let tick = 1; tick <= duration; tick++) {
    engine.step()
    for (const site of sites) {
      const total = defs[site.kind].seconds * TICKS_PER_SECOND
      assert.equal(site.buildRemaining, Math.max(0, total - tick))
      assert.equal(site.hp, tick < total ? 1 : defs[site.kind].hp)
      assert.equal(buildProgress(site), Math.min(1, tick / total))
    }
  }
})

test('a hit on the final construction tick destroys the site instead of completing it', () => {
  const engine = game(2)
  const { state } = engine
  const home = engine.map.starts[0]
  const order = {
    type: 'build',
    id: builder(engine).id,
    kind: 'mine',
    x: home.x,
    y: home.y - 6,
  } as const
  engine.order(0, order)
  const site = state.entities.at(-1)!
  advanceTicks(engine, site.buildRemaining - 2)
  const enemy = state.entities.find((unit) => unit.kind === 'tank' && unit.p === 1)!
  Object.assign(enemy, { x: site.x - 3, y: site.y, aim: 0 })
  engine.step()
  assert.equal(site.buildRemaining, 1)
  assert.ok(state.projectiles.some((shot) => shot.target === site.id))
  engine.step()
  assert.ok(!state.entities.includes(site))
  assert.ok(state.fx.some((fx) => fx.type === 'boom' && fx.source === site.id))
  assert.ok(!state.fx.some((fx) => fx.type === 'construction'))
  assert.equal(state.players[1].kills, 1)
  assert.equal(
    state.players[0].gold,
    480 - defs.mine.cost + defs.mine.seconds * (defs.hq.income + defs.mine.income),
  )
  engine.order(0, order)
  assert.equal(state.entities.at(-1)!.kind, 'mine')
  assert.notEqual(state.entities.at(-1)!.id, site.id)
})

test('unfinished factories ignore individual and batch orders without charging gold', () => {
  const engine = game(2)
  const { state } = engine
  const home = engine.map.starts[0]
  const factory = state.entities[1]
  engine.order(0, { type: 'build', id: builder(engine).id, kind: 'factory', x: home.x, y: home.y - 6 })
  const site = state.entities.at(-1)!
  engine.order(0, { type: 'train', kind: 'tank', id: site.id })
  engine.order(0, { type: 'train', kind: 'tank', ids: [site.id, factory.id] })
  assert.equal(state.players[0].gold, 480 - defs.factory.cost - defs.tank.cost)
  assert.deepEqual(site.queue, [])
  assert.deepEqual(factory.queue, ['tank'])
  advanceTicks(engine, site.buildRemaining)
  engine.order(0, { type: 'train', kind: 'tank', id: site.id })
  assert.deepEqual(site.queue, ['tank'])
})

test('defenses cannot aim or fire before completion', () => {
  const engine = game(2)
  const { state } = engine
  const home = engine.map.starts[0]
  engine.order(0, { type: 'build', id: builder(engine).id, kind: 'turret', x: home.x, y: home.y - 6 })
  const site = state.entities.at(-1)!
  const enemy = state.entities.find((unit) => unit.kind === 'mine' && unit.p === 1)!
  Object.assign(enemy, { x: site.x, y: site.y - 4 })
  assert.equal(visibleTowerRange(engine.config, site), undefined)
  while (site.buildRemaining) {
    engine.step()
    assert.equal(engine.snapshot().goals[site.id], undefined)
    assert.ok(!state.projectiles.some((shot) => shot.kind === 'turret'))
  }
  assert.equal(visibleTowerRange(engine.config, site), defs.turret.range)
  engine.step()
  assert.ok(state.projectiles.some((shot) => shot.kind === 'turret' && shot.target === enemy.id))
})

test('local placement still checks terrain, map edges, occupied sites and cost', () => {
  const e = game(2)
  const { players, entities } = e.state
  const land = { x: e.map.starts[0].x, y: e.map.starts[0].y - 5 }
  const water = cell(e.map.tiles.indexOf(Tile.Water))
  const rock = cell(e.map.tiles.indexOf(Tile.Rock))
  assert.ok(rock.x >= 0)
  const before = entities.length
  for (const point of [water, rock, e.map.starts[0], { x: W, y: 0 }, { x: -1, y: 5 }]) {
    e.order(0, { type: 'build', id: builder(e).id, kind: 'mine', ...point })
  }
  e.order(0, { type: 'build', id: builder(e).id, kind: 'port', ...land })
  assert.equal(players[0].gold, 480)
  players[0].gold = defs.mine.cost - 1
  e.order(0, { type: 'build', id: builder(e).id, kind: 'mine', ...land })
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
  e.order(0, { type: 'build', id: builder(e).id, kind: 'cannon', ...site })
  assert.equal(state.notice, '敌方大本营保护区内禁止建造')
  // The raw pointer is just outside the circle, but the chosen cell is on it.
  e.order(0, { type: 'build', id: builder(e).id, kind: 'mine', x: edge.x, y: edge.y - 0.45 })
  e.order(0, { type: 'build', id: builder(e).id, kind: 'turret', ...edge })
  e.order(1, { type: 'build', id: builder(e, 1).id, kind: 'mine', x: home.x, y: home.y - 5 })
  map.tiles[idx(otherEnemy.x, otherEnemy.y - 6)] = Tile.Water
  e.order(0, { type: 'build', id: builder(e).id, kind: 'port', x: otherEnemy.x, y: otherEnemy.y - 6 })
  assert.equal(state.entities.length, before)
  assert.equal(state.fx.length, 0)
  assert.deepEqual(
    state.players.map((pl) => pl.gold),
    [480, 480, 480, 480],
  )

  Object.assign(builder(e), { x: edge.x, y: edge.y - 2 })
  // The next intersection away from the HQ puts the tower outside the circle.
  e.order(0, { type: 'build', id: builder(e).id, kind: 'turret', x: edge.x, y: edge.y - 0.5 })
  assert.equal(state.players[0].gold, 480 - defs.turret.cost)
  const hq = state.entities.find((u) => u.p === 1 && u.kind === 'hq')!
  hq.hp = 0
  e.step()
  Object.assign(builder(e), { x: site.x, y: site.y - 3 })
  e.order(0, { type: 'build', id: builder(e).id, kind: 'turret', ...site })
  assert.equal(state.players[0].gold, 480 - 2 * defs.turret.cost)
  e.order(2, {
    type: 'build',
    id: builder(e, 2).id,
    kind: 'factory',
    x: otherEnemy.x,
    y: otherEnemy.y + 5,
  })
  assert.equal(state.players[2].gold, 480)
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
    CAP - 4,
  )
  assert.equal(players[0].gold, (100 - (CAP - 4 - 21)) * cost)
})

test('one train order fills the same 15 slots for land, air and every naval unit', () => {
  for (const [source, kind] of [
    ['factory', 'tank'],
    ['factory', 'aaTank'],
    ['factory', 'artillery'],
    ['airfield', 'heli'],
    ['airfield', 'bombPlane'],
    ['port', 'ship'],
    ['port', 'destroyer'],
    ['port', 'cruiser'],
    ['port', 'sub'],
    ['port', 'builderShip'],
  ] as const) {
    const e = game(2)
    const { entities, players } = e.state
    const factory = entities[1]
    factory.kind = source
    if (source === 'port') e.map.tiles[idx(factory.x, factory.y)] = Tile.Water
    const order = { type: 'train', id: factory.id, kind, count: 15 } as const
    const { cost, seconds } = defs[kind]
    players[0].gold = 16 * cost
    e.order(0, order)
    assert.deepEqual(factory.queue, Array(15).fill(kind))
    e.order(0, order)
    assert.equal(factory.queue.length, 15)
    assert.equal(players[0].gold, cost)
    advanceTicks(e, seconds * TICKS_PER_SECOND)
    assert.equal(e.state.entities.at(-1)!.kind, kind)
    assert.equal(factory.queue.length, 14)
    const before = players[0].gold
    e.order(0, order)
    assert.equal(factory.queue.length, 15)
    assert.equal(players[0].gold, before - cost)
  }
})

test('shipyard additions retain work and order and charge only for affordable, available slots', () => {
  const e = game(2)
  const player = e.state.players[0]
  const port = e.state.entities[1]
  port.kind = 'port'
  e.map.tiles[idx(port.x, port.y)] = Tile.Water
  const train = (kind: Kind, count?: number) => e.order(0, { type: 'train', id: port.id, kind, count })
  for (const count of [0, -1, 1.5, NaN, Infinity]) train('ship', count)
  assert.equal(port.queue.length, 0)
  assert.equal(player.gold, 480)
  train('ship')
  advanceTicks(e, 10)
  player.gold = 2 * defs.sub.cost + 1
  train('sub', 15)
  assert.equal(player.gold, 1)
  assert.equal(port.work, 10)
  assert.deepEqual(port.queue, ['ship', 'sub', 'sub'])
  advanceTicks(e, defs.ship.seconds * TICKS_PER_SECOND - 10)
  assert.equal(e.state.entities.at(-1)!.kind, 'ship')
  assert.deepEqual(port.queue, ['sub', 'sub'])
  // Other factories' pending orders also reserve population.
  player.gold = 100000
  for (let i = 0; i < 4; i++) {
    const other = createEntity(100 + i, 0, 'factory', e.map.starts[0])
    other.queue = Array(14).fill('tank')
    e.state.entities.push(other)
  }
  const free = CAP - 5 - 4 * 14 - port.queue.length
  train('builderShip', 15)
  train('cruiser', 15)
  assert.deepEqual(port.queue, ['sub', 'sub', ...Array(free).fill('builderShip')])
  assert.equal(player.gold, 100000 - free * defs.builderShip.cost)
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

test('placement and completion effects are emitted separately, once per accepted order', () => {
  const e = game(2)
  const { state } = e
  const home = e.map.starts[0]
  assert.equal(state.fx.length, 0)
  e.order(0, { type: 'build', id: builder(e).id, kind: 'turret', ...home })
  assert.equal(state.fx.length, 0)
  const site = { x: home.x, y: home.y - 5 }
  const second = addWorker(e, home.x + 5, home.y - 3)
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

test('airfields and shipyards produce every unit type on valid terrain', () => {
  const e = game(2),
    own = e.state.players[0],
    home = e.map.starts[0]
  const portCell = e.map.tiles.findIndex(
    (tile, i) => tile === Tile.Water && distance(cell(i), home) > 60,
  )
  assert.ok(portCell >= 0)
  own.gold = 8000
  e.order(0, { type: 'build', id: builder(e).id, kind: 'airfield', x: home.x, y: home.y - 4 })
  advanceTicks(e, defs.airfield.seconds * TICKS_PER_SECOND)
  const berth = cell(portCell)
  const shore = { x: berth.x + 2, y: berth.y }
  e.map.tiles[idx(shore.x, shore.y)] = Tile.Land
  Object.assign(builder(e), shore)
  e.order(0, {
    type: 'build',
    id: builder(e).id,
    kind: 'port',
    x: portCell % W,
    y: Math.floor(portCell / W),
  })
  const port = e.state.entities.find((u) => u.kind === 'port')!
  const air = e.state.entities.find((u) => u.kind === 'airfield')!
  const factory = e.state.entities.find((u) => u.kind === 'factory')!
  advanceTicks(e, Math.max(port.buildRemaining, air.buildRemaining))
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
