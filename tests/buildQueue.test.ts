import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildingRow, planRow } from '../src/game/construction'
import { Engine } from '../src/game/engine'
import { defs } from '../src/game/catalog'
import { idx, Tile, TICKS_PER_SECOND } from '../src/game/model'

function setup() {
  const game = new Engine({
    seed: 427681,
    watch: false,
    slots: [0, 1].map((team) => ({ controller: 'medium', name: '', color: team, team, code: '' })),
  })
  game.map.tiles.fill(Tile.Land)
  const worker = game.state.entities.find((u) => !u.p && u.kind === 'builder')!
  Object.assign(worker, { x: 90.5, y: 76.5 })
  const player = game.state.players[0]
  player.gold = 3000
  const row = {
    type: 'build',
    kind: 'turret',
    id: worker.id,
    x: 90,
    y: 80,
    end: { x: 98, y: 80 },
  } as const
  const queue = () => game.snapshot().buildQueues[worker.id] ?? []
  const advance = (ticks: number) => {
    for (let i = 0; i < ticks; i++) game.step()
  }
  return { game, worker, player, row, queue, advance }
}

test('dragging uses full footprints in gesture order, including reverse and diagonal rows', () => {
  const drag = { type: 'build', kind: 'mine', id: 1, x: 12.2, y: 18.4, end: { x: 12, y: 11 } } as const
  assert.deepEqual(buildingRow(drag), [
    { x: 12.5, y: 18.5 },
    { x: 12.5, y: 15.5 },
    { x: 12.5, y: 12.5 },
  ])
  assert.deepEqual(buildingRow({ ...drag, kind: 'aa', end: { x: 6, y: 21 } }), [
    { x: 12, y: 18 },
    { x: 10, y: 19 },
    { x: 8, y: 20 },
    { x: 6, y: 21 },
  ])
  assert.deepEqual(buildingRow({ ...drag, end: { x: 14, y: 18 } }), [{ x: 12.5, y: 18.5 }])
})

test('dragging HQs cannot create sites or reserve space in the manual queue', () => {
  const { game, player, row, queue } = setup()
  const order = { ...row, kind: 'hq' } as const
  assert.deepEqual(buildingRow(order), [])
  game.order(0, order)
  assert.deepEqual(queue(), [])
  assert.deepEqual(game.snapshot().plans, [])
  assert.deepEqual(game.state.clearedSites, [])
  assert.equal(player.gold, 3000)
})

test('FGH precedes ABCDE as a group and restores A without resetting progress or paying twice', () => {
  const { game, worker, player, row, queue, advance } = setup()
  const cost = defs.turret.cost
  game.order(0, row)
  const first = queue()
  assert.equal(first.length, 5)
  assert.deepEqual(
    game.snapshot().plans.map((p) => p.x),
    [92, 94, 96, 98],
  )
  assert.equal(game.state.clearedSites.length, 1)
  assert.equal(player.gold, 3000 - cost)
  advance(7)
  const a = game.state.entities.find((e) => e.id === first[0])!
  const remaining = a.buildRemaining
  assert.equal(remaining, defs.turret.seconds * TICKS_PER_SECOND - 7)
  game.order(0, { ...row, y: 74, end: { x: 94, y: 74 } })
  const ahead = queue().slice(0, 3)
  const expected = [...ahead, ...first]
  assert.deepEqual(queue(), expected)
  assert.equal(game.snapshot().plans.length, 6)
  assert.equal(player.gold, 3000 - 2 * cost)
  const visits: number[] = []
  for (let ticks = 0; ticks < 600; ticks++) {
    const id = game.buildTarget(worker.id)
    if (id === null) break
    if (id !== visits.at(-1)) {
      visits.push(id)
      if (id === a.id) assert.equal(a.buildRemaining, remaining)
    }
    game.step()
  }
  assert.deepEqual(visits, expected)
  assert.deepEqual(queue(), [])
  assert.equal(game.state.entities.filter((e) => e.kind === 'turret' && !e.buildRemaining).length, 8)
  assert.equal(game.snapshot().plans.length, 0)
  assert.equal(game.state.clearedSites.length, 8)
  const income = Math.floor(game.state.tick / TICKS_PER_SECOND) * (defs.hq.income + defs.mine.income)
  assert.equal(player.gold, 3000 + income - 8 * cost)
})

test('single orders preempt, reselecting a blueprint promotes it, and cancellation releases its footprint', () => {
  const { game, worker, row, queue, player } = setup()
  game.order(0, row)
  const [a, b, c, d, e] = queue()
  const f = { ...row, kind: 'mine', y: 73, end: undefined } as const
  game.order(0, f)
  const current = game.buildTarget(worker.id)!
  assert.deepEqual(queue(), [current, a, b, c, d, e])
  const overlap = { ...row, x: 93, end: undefined }
  game.order(0, overlap)
  assert.deepEqual(queue(), [current, a, b, c, d, e])
  assert.match(game.state.notice, /重叠/)
  const before = player.gold
  game.order(0, { ...row, x: 94, end: undefined })
  assert.deepEqual(queue(), [c, current, a, b, d, e])
  game.order(0, { ...row, x: 94, end: undefined })
  assert.equal(player.gold, before - defs.turret.cost)
  assert.deepEqual(queue(), [c, current, a, b, d, e])
  game.order(0, { type: 'cancelBuild', ids: [worker.id], target: d })
  assert.deepEqual(queue(), [c, current, a, b, e])
  assert.deepEqual(
    game.snapshot().plans.map((p) => p.id),
    [b, e],
  )
  game.order(0, { type: 'move', ids: [worker.id], x: 86, y: 75 })
  assert.deepEqual(queue(), [])
  assert.deepEqual(game.snapshot().plans, [])
  assert.equal(game.state.entities.filter((e) => e.buildRemaining).length, 3)
})

test('unfunded plans wait for income, skip blocked cells and can be cancelled before breaking ground', () => {
  const { game, worker, row, queue, player, advance } = setup()
  game.map.tiles[idx(92, 80)] = Tile.Water
  player.gold = defs.turret.cost - 15
  const preview = planRow(game, row, [])
  assert.deepEqual(
    preview.map((p) => 'plan' in p),
    [true, false, true, true, true],
  )
  game.order(0, row)
  const [a, b, c, d] = queue()
  assert.equal(queue().length, 4)
  assert.equal(game.buildTarget(worker.id), null)
  assert.equal(game.state.clearedSites.length, 0)
  assert.ok(!game.state.entities.some((e) => e.id === a))
  game.order(0, { type: 'cancelBuild', ids: [worker.id], target: a })
  assert.deepEqual(queue(), [b, c, d])
  advance(TICKS_PER_SECOND)
  assert.equal(game.buildTarget(worker.id), b)
  assert.equal(player.gold, 0)
  game.order(0, { type: 'stop', ids: [worker.id] })
  assert.deepEqual(queue(), [])
  assert.deepEqual(game.snapshot().plans, [])
})

test('shared land and sea building queues promote one site and survive loss of a helper', () => {
  const { game, worker, player, row, queue, advance } = setup()
  const ship = game.state.entities.find((e) => !e.p && e.kind === 'tank')!
  Object.assign(ship, { kind: 'builderShip', x: 91.5, y: 77.5 })
  for (let x = 80; x <= 110; x++) game.map.tiles[idx(x, 77)] = Tile.Water
  game.order(0, {
    type: 'build',
    kind: row.kind,
    ids: [worker.id, ship.id],
    x: row.x,
    y: row.y,
    end: row.end,
  })
  const [a, b] = queue()
  assert.deepEqual(game.snapshot().buildQueues[ship.id], queue())
  assert.equal(player.gold, 3000 - defs.turret.cost)
  advance((defs.turret.seconds * TICKS_PER_SECOND) / 2)
  assert.equal(game.buildTarget(worker.id), b)
  assert.equal(game.buildTarget(ship.id), b)
  assert.equal(game.state.entities.find((e) => e.id === a)?.buildRemaining, 0)
  assert.equal(player.gold, 3000 + 30 - 2 * defs.turret.cost)
  assert.equal(
    game.state.entities.find((e) => e.id === b)?.buildRemaining,
    defs.turret.seconds * TICKS_PER_SECOND,
  )
  worker.hp = 0
  game.step()
  assert.equal(game.snapshot().plans.length, 3)
  ship.hp = 0
  game.step()
  assert.deepEqual(game.snapshot().plans, [])
})

test('an enemy can occupy a planned position and a destroyed active site does not stall the queue', () => {
  const { game, row, worker, queue, player } = setup()
  game.order(0, row)
  const [a, , c, d, e] = queue()
  const enemy = game.state.entities.find((u) => u.p === 1 && u.kind === 'builder')!
  Object.assign(enemy, { x: 92.5, y: 84.5 })
  game.order(1, { ...row, id: enemy.id, x: 92, end: undefined })
  assert.ok(game.state.entities.some((u) => u.p === 1 && u.kind === 'turret' && u.x === 92))
  game.state.entities.find((u) => u.id === a)!.hp = 0
  game.step()
  assert.deepEqual(queue(), [c, d, e])
  assert.equal(game.buildTarget(worker.id), c)
  assert.equal(player.gold, 3000 - 2 * defs.turret.cost)
  assert.deepEqual(
    game.snapshot().plans.map((p) => p.id),
    [d, e],
  )
})

test('a paused site destroyed during a priority job vanishes from the same snapshot as its entity', () => {
  const { game, row, queue } = setup()
  game.order(0, row)
  const [a, ...rest] = queue()
  game.order(0, { ...row, y: 74, end: undefined })
  const [f] = queue()
  game.state.entities.find((e) => e.id === a)!.hp = 0
  game.step()
  assert.deepEqual(queue(), [f, ...rest])
  assert.ok(!game.snapshot().entities.some((e) => e.id === a))
})
