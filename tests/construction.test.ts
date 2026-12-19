import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planBuild } from '../src/game/construction'
import { defs, structures } from '../src/game/catalog'
import {
  W,
  distance,
  cell,
  buildingCenter,
  idx,
  Tile,
  buildProgress,
  visibleTowerRange,
  TICKS_PER_SECOND,
  HQ_PROTECTION_RADIUS,
  BUILD_RANGE,
} from '../src/game/model'
import { STARTING_GOLD } from '../src/game/rules'
import { game, builder, advanceTicks } from './fixtures'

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
  assert.equal(e.state.players[0].gold, STARTING_GOLD)
  worker.hp = defs.builder.hp
  e.order(0, { ...order, x: order.x + 0.49 })
  const site = e.state.entities.at(-1)!
  assert.equal(site.kind, 'mine')
  assert.equal(site.x, order.x)
  assert.equal(e.state.players[0].gold, STARTING_GOLD - defs.mine.cost)
  e.step()
  assert.equal(site.buildRemaining, defs.mine.seconds * TICKS_PER_SECOND - 1)
  worker.hp = 0
  const remaining = site.buildRemaining
  advanceTicks(e, remaining)
  assert.equal(site.buildRemaining, remaining)
  assert.equal(site.hp, 1)
  const replacement = e.addWorker(site.x, site.y + 2)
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
  assert.equal(e.state.players[0].gold, STARTING_GOLD - defs.mine.cost)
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
    STARTING_GOLD -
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
  const other = e.addWorker(w.x + 2, w.y)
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
  const b = e.addWorker(a.x - 1, a.y)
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
  const ship = e.addWorker(x + 20, y - 6, 'builderShip')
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
      const worker = e.addWorker(remote.x + dx, remote.y + dy / 2)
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
    const worker = engine.addWorker(site.x, site.y + 2)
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
    STARTING_GOLD - defs.mine.cost + defs.mine.seconds * (defs.hq.income + defs.mine.income),
  )
  engine.order(0, order)
  assert.equal(state.entities.at(-1)!.kind, 'mine')
  assert.notEqual(state.entities.at(-1)!.id, site.id)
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
  assert.equal(players[0].gold, STARTING_GOLD)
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
    Array(4).fill(STARTING_GOLD),
  )

  Object.assign(builder(e), { x: edge.x, y: edge.y - 2 })
  // The next intersection away from the HQ puts the tower outside the circle.
  e.order(0, { type: 'build', id: builder(e).id, kind: 'turret', x: edge.x, y: edge.y - 0.5 })
  assert.equal(state.players[0].gold, STARTING_GOLD - defs.turret.cost)
  const hq = state.entities.find((u) => u.p === 1 && u.kind === 'hq')!
  hq.hp = 0
  e.step()
  Object.assign(builder(e), { x: site.x, y: site.y - 3 })
  e.order(0, { type: 'build', id: builder(e).id, kind: 'turret', ...site })
  assert.equal(state.players[0].gold, STARTING_GOLD - 2 * defs.turret.cost)
  e.order(2, {
    type: 'build',
    id: builder(e, 2).id,
    kind: 'factory',
    x: otherEnemy.x,
    y: otherEnemy.y + 5,
  })
  assert.equal(state.players[2].gold, STARTING_GOLD)
})
