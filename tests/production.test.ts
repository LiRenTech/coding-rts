import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Paths } from '../src/game/pathfinding'
import { createEntity } from '../src/game/scenario'
import { defs, type Kind } from '../src/game/catalog'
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
  BUILD_RANGE,
} from '../src/game/model'
import { STARTING_GOLD } from '../src/game/rules'
import { game, builder, advanceTicks } from './fixtures'
import { planProduction } from '../src/game/production'

test('production preview is pure and matches actual allocation and debit', () => {
  const e = game(2)
  const first = e.state.entities[1]
  first.queue.push('tank')
  const second = createEntity(100, 0, 'factory', e.map.starts[0])
  e.include(second)
  const player = e.state.players[0]
  player.gold = defs.tank.cost
  const before = player.gold
  const factories = [first, second]
  const plan = planProduction('tank', factories, 1, player.gold, CAP)
  assert.deepEqual(plan.assignments, [{ factory: second, count: 1 }])
  assert.equal(plan.total, 1)
  assert.deepEqual(second.queue, [])
  assert.equal(factories[0], first)
  e.order(0, { type: 'train', ids: factories.map((f) => f.id), kind: 'tank' })
  assert.deepEqual(second.queue, ['tank'])
  assert.equal(player.gold, before - plan.price)
})

test('only the correct producers can train construction units and both consume population', () => {
  const e = game(2)
  const { entities, players } = e.state
  const [hq, factory] = entities
  const port = createEntity(100, 0, 'port', cell(e.map.tiles.indexOf(Tile.Water)))
  const airfield = createEntity(101, 0, 'airfield', e.map.starts[0])
  e.include(port, airfield)
  for (const kind of ['builder', 'builderShip'] as const)
    e.order(0, { type: 'train', ids: [hq.id, factory.id, port.id, airfield.id], kind })
  assert.deepEqual(
    [hq.queue, factory.queue, port.queue, airfield.queue],
    [['builder'], ['builder'], ['builderShip'], []],
  )
  assert.equal(players[0].gold, STARTING_GOLD - 2 * defs.builder.cost - defs.builderShip.cost)
  advanceTicks(e, defs.builderShip.seconds * TICKS_PER_SECOND)
  assert.equal(e.state.entities.filter((u) => u.p === 0 && u.kind === 'builder').length, 3)
  assert.equal(e.state.entities.filter((u) => u.p === 0 && u.kind === 'builderShip').length, 1)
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

test('unfinished factories ignore individual and batch orders without charging gold', () => {
  const engine = game(2)
  const { state } = engine
  const home = engine.map.starts[0]
  const factory = state.entities[1]
  engine.order(0, { type: 'build', id: builder(engine).id, kind: 'factory', x: home.x, y: home.y - 6 })
  const site = state.entities.at(-1)!
  engine.order(0, { type: 'train', kind: 'tank', id: site.id })
  engine.order(0, { type: 'train', kind: 'tank', ids: [site.id, factory.id] })
  assert.equal(state.players[0].gold, STARTING_GOLD - defs.factory.cost - defs.tank.cost)
  assert.deepEqual(site.queue, [])
  assert.deepEqual(factory.queue, ['tank'])
  advanceTicks(engine, site.buildRemaining)
  engine.order(0, { type: 'train', kind: 'tank', id: site.id })
  assert.deepEqual(site.queue, ['tank'])
})

test('batch production charges once per eligible factory and respects both capacity limits', () => {
  const e = game(2)
  const { players } = e.state
  const home = e.map.starts[0]
  const factories = Array.from({ length: 5 }, (_, i) => createEntity(100 + i, 0, 'factory', home))
  const air = createEntity(105, 0, 'airfield', home)
  const enemy = createEntity(106, 1, 'factory', home)
  e.include(...factories, air, enemy)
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
  assert.equal(player.gold, STARTING_GOLD)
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
    e.include(other)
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
