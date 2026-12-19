import { STARTING_GOLD } from '../src/game/rules'
import { TestEngine } from './fixtures'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sandbox } from '../src/ai/sandbox'
import { sample } from '../src/ai/sample'
import { Engine } from '../src/game/engine'
import { defs } from '../src/game/catalog'
import {
  BUILD_RANGE,
  distance,
  HQ_PROTECTION_RADIUS,
  idx,
  Tile,
  TICKS_PER_SECOND,
  type Controller,
} from '../src/game/model'
import { loadBots } from './bots'
import { createEntity } from '../src/game/scenario'

function duel(first: Controller, second: Controller) {
  return new Engine({
    seed: 427681,
    watch: true,
    slots: [first, second].map((controller, team) => ({
      name: '',
      color: team,
      controller,
      team,
      code: '',
    })),
  })
}

test('strong AI responds to enemy aircraft while ignoring nearby allies', async (t) => {
  for (const owner of [1, 2]) {
    const engine = new TestEngine({
      seed: 427681,
      watch: true,
      slots: [0, 1, 0].map((team) => ({ name: '', color: team, team, controller: 'strong', code: '' })),
    })
    const { entities, players } = engine.state
    const pos = engine.map.starts[owner === 1 ? 1 : 0]
    for (const id of [101, 102]) engine.include(createEntity(id, owner, 'heli', pos))
    const step = await loadBots(t, engine)
    step(0)
    assert.equal(
      entities.some((e) => e.p === 0 && e.kind === 'aa'),
      owner === 1,
    )
    const spent = owner === 1 ? defs.aa.cost + defs.heavy.cost : defs.mine.cost + defs.tank.cost
    assert.equal(players[0].gold, STARTING_GOLD - spent)
  }
})

test('every preset budgets for an interceptor and scrambles it without waiting for a wave', async (t) => {
  for (const level of ['easy', 'medium', 'strong'] as const) {
    const game = duel(level, 'medium')
    const { entities, players } = game.state
    const field = entities[1]
    field.kind = 'airfield'
    const enemy = entities.find((unit) => unit.p === 1 && unit.kind === 'tank')!
    enemy.kind = 'bombPlane'
    const step = await loadBots(t, game)
    players[0].gold = defs.jet.cost - 1
    step(0)
    assert.equal(players[0].gold, defs.jet.cost - 1, level)
    players[0].gold++
    step(0)
    assert.deepEqual(field.queue, ['jet'], level)
    assert.equal(players[0].gold, 0)
    for (let tick = 0; tick < 6 * TICKS_PER_SECOND; tick++) game.step()
    const jet = game.state.entities.find((unit) => unit.kind === 'jet')!
    step(0)
    assert.deepEqual(game.snapshot().goals[jet.id], { type: 'attack', target: enemy.id }, level)
  }
})

test('airfields count queued interceptors, reserve a bomber for submarines and dispatch it independently', async (t) => {
  const game = duel('strong', 'medium')
  const { entities, players } = game.state
  const [field, second] = [entities[1], entities[3]]
  field.kind = second.kind = 'airfield'
  field.queue = ['heli', 'jet']
  const [air, sub] = entities.filter((unit) => unit.p === 1 && unit.kind === 'tank')
  air.kind = 'jet'
  sub.kind = 'sub'
  players[0].gold = defs.bombPlane.cost
  const step = await loadBots(t, game)
  step(0)
  assert.deepEqual(second.queue, ['bombPlane'])
  for (let tick = 0; tick < defs.bombPlane.seconds * TICKS_PER_SECOND; tick++) game.step()
  const plane = game.state.entities.find((unit) => unit.kind === 'bombPlane')!
  step(0)
  assert.deepEqual(game.snapshot().goals[plane.id], { type: 'attack', target: sub.id })
})

test('a destroyer engages surface ships instead of being sent after a nearer submarine', async (t) => {
  const game = duel('medium', 'strong')
  const { entities } = game.state
  const port = entities[1]
  port.kind = 'port'
  const [sub, ship] = entities.filter((unit) => unit.p === 1 && unit.kind === 'tank')
  sub.kind = 'sub'
  ship.kind = 'ship'
  const friendlySub = entities[3]
  friendlySub.kind = 'sub'
  game.map.tiles.fill(Tile.Water)
  game.state.players[0].gold = 1500
  const step = await loadBots(t, game)
  step(0)
  assert.deepEqual(port.queue, ['destroyer'])
  const destroyer = entities[4]
  destroyer.kind = 'destroyer'
  sub.x = destroyer.x + 3
  sub.y = destroyer.y
  step(0)
  assert.deepEqual(game.snapshot().goals[destroyer.id], { type: 'attack', target: ship.id })
})

test('presets hold small reinforcements until the lead group reaches HQ range', async (t) => {
  for (const level of ['easy', 'medium', 'strong'] as const) {
    const engine = duel(level, 'medium')
    const step = await loadBots(t, engine)
    const target = engine.state.entities.find((unit) => unit.p === 1 && unit.kind === 'hq')!
    const [lead, reserve] = engine.state.entities.filter((unit) => unit.p === 0 && unit.kind === 'tank')
    engine.order(0, { type: 'attack', ids: [lead.id], target: target.id })
    engine.state.tick = 30 * TICKS_PER_SECOND
    lead.x = target.x - HQ_PROTECTION_RADIUS - 0.01
    lead.y = target.y
    step(0)
    assert.equal(engine.hasDestination(reserve.id), false, level)
    lead.x = target.x - HQ_PROTECTION_RADIUS
    step(0)
    assert.deepEqual(engine.snapshot().goals[reserve.id], { type: 'attack', target: target.id }, level)
  }
})

test('presets wait for a replacement factory without rebuilding or sending early train orders', async (t) => {
  for (const level of ['easy', 'medium', 'strong'] as const) {
    const engine = duel(level, 'medium')
    engine.state.entities = engine.state.entities.filter(
      (unit) => unit.p !== 0 || unit.kind !== 'factory',
    )
    engine.state.players[0].gold = 2000
    const step = await loadBots(t, engine)
    const order = t.mock.method(engine, 'order')
    for (let second = 0; second <= defs.factory.seconds; second++) {
      step(0)
      if (second < defs.factory.seconds) {
        assert.ok(
          order.mock.calls.every(({ arguments: [, cmd] }) => cmd.type !== 'train'),
          level,
        )
        for (let tick = 0; tick < TICKS_PER_SECOND; tick++) engine.step()
      }
    }
    const factories = engine.state.entities.filter((unit) => unit.p === 0 && unit.kind === 'factory')
    assert.equal(factories.length, 1, level)
    assert.equal(factories[0].queue.length, 1, level)
  }
})

test('higher difficulties win the reference duels from either starting position', async (t) => {
  for (const [lower, higher] of [
    ['easy', 'medium'],
    ['medium', 'strong'],
  ] as const) {
    for (const side of [0, 1]) {
      const engine = side === 0 ? duel(higher, lower) : duel(lower, higher)
      const step = await loadBots(t, engine)
      while (engine.state.tick < 600 * TICKS_PER_SECOND && engine.state.winner === null) {
        if (engine.state.tick % TICKS_PER_SECOND === 0) {
          step(0)
          step(1)
        }
        engine.step()
      }
      assert.equal(engine.state.winner, side, `${higher} vs ${lower}, side ${side}`)
    }
  }
})

test('sample script runs, cannot access network and cannot block another AI', async () => {
  const engine = new Engine({
    seed: 42,
    watch: true,
    slots: [0, 1].map((team) => ({ name: '', color: team, team, controller: 'custom', code: sample })),
  })
  const a = await sandbox(sample),
    b = await sandbox('function onTick() {while (true) {}}')
  assert.throws(() => b.step(engine, 1), /超时|interrupted/)
  b.close()
  a.step(engine, 0)
  assert.equal(engine.state.players[0].gold, STARTING_GOLD - defs.tank.cost)
  a.close()
  await assert.rejects(sandbox('fetch("https://example.org")'), /fetch/)
})

test('scripts cannot bypass builder ownership, type or reachability by submitting raw orders', async (t) => {
  const engine = duel('custom', 'medium')
  const worker = engine.state.entities.find((u) => u.p === 0 && u.kind === 'builder')!
  engine.map.tiles.fill(Tile.Land)
  for (const dx of [-1, 1])
    for (const dy of [0, 1])
      engine.map.tiles[idx(worker.x + dx * (1 - dy), worker.y + dx * dy)] = Tile.Rock
  const bot = await sandbox(`function onTick({units, enemies, buildRange}) {
    const worker = units.find(u => u.kind === 'builder')
    const other = enemies.find(u => u.kind === 'builder')
    const order = {type:'build', kind:'mine', x:worker.x, y:worker.y-3}
    return [
      order,
      {...order, id: units.find(u => u.kind === 'tank').id},
      {...order, id: other.id},
      {...order, id: worker.id, x: worker.x + buildRange + 1}
    ]
  }`)
  t.after(() => bot.close())
  bot.step(engine, 0)
  assert.equal(engine.state.players[0].gold, STARTING_GOLD)
  assert.deepEqual(engine.state.clearedSites, [])
})

test('scripts cannot rebuild a destroyed HQ even on its original site with ample gold', async (t) => {
  const engine = duel('custom', 'medium')
  const { state } = engine
  const base = state.entities.find((unit) => unit.p === 0 && unit.kind === 'hq')!
  base.hp = 0
  engine.step()
  state.players[0].gold = 2000
  const bot = await sandbox(`function onTick({units, canBuild}) {
    const {id} = units.find(unit => unit.kind === 'builder')
    const x = ${base.x}, y = ${base.y}
    if (!canBuild(id, 'mine', x, y) || canBuild(id, 'hq', x, y)) throw Error('invalid HQ rule')
    return [{type: 'build', id, kind: 'hq', x, y}]
  }`)
  t.after(() => bot.close())
  bot.step(engine, 0)
  assert.equal(
    state.entities.some((unit) => unit.p === 0 && unit.kind === 'hq'),
    false,
  )
  assert.equal(state.players[0].gold, 2000)
  assert.deepEqual(state.clearedSites, [])
})

test('presets restore income with a mine after losing both HQ and mine', async (t) => {
  for (const level of ['easy', 'medium', 'strong'] as const) {
    const engine = duel(level, 'medium')
    const { state } = engine
    state.entities = state.entities.filter(
      (unit) => unit.p !== 0 || (unit.kind !== 'hq' && unit.kind !== 'mine'),
    )
    state.players[0].gold = 2000
    const step = await loadBots(t, engine)
    step(0)
    assert.deepEqual(
      state.clearedSites.map((site) => site.kind),
      ['mine'],
      level,
    )
  }
})

test('presets replace lost builders and fight on after both HQs fall', async (t) => {
  for (const level of ['easy', 'medium', 'strong'] as const) {
    const e = duel(level, 'medium')
    const step = await loadBots(t, e)
    const { state } = e
    const own = (kind: string) => state.entities.find((u) => u.kind === kind && u.p === 0)!
    const enemy = (kind: string) => state.entities.find((u) => u.kind === kind && u.p === 1)!
    own('builder').hp = 0
    e.step()
    state.tick = 0
    step(0)
    assert.deepEqual(own('hq').queue, ['builder'])
    own('hq').hp = enemy('hq').hp = 0
    own('factory').queue = []
    state.players[0].gold = 500
    for (let i = 0; i < 3 * TICKS_PER_SECOND; i++) e.step()
    step(0)
    assert.deepEqual(own('factory').queue, ['builder'])
    assert.deepEqual(e.snapshot().goals[own('tank').id], { type: 'attack', target: enemy('factory').id })
    enemy('factory').hp = 0
    for (let i = 0; i < 3 * TICKS_PER_SECOND; i++) e.step()
    step(0)
    const goal = e.snapshot().goals[own('tank').id]
    assert.ok(
      goal?.type === 'attack' &&
        state.entities.some(
          (u) => u.p === 1 && u.id === goal.target && (u.kind === 'tank' || u.kind === 'builder'),
        ),
    )
  }
})

test('presets send idle workers back to a stalled site without paying again or interrupting work', async (t) => {
  for (const level of ['easy', 'medium', 'strong'] as const) {
    const e = duel(level, 'medium')
    const worker = e.state.entities.find((u) => u.p === 0 && u.kind === 'builder')!
    const second = e.state.entities[3]
    second.kind = 'builder'
    Object.assign(second, { x: worker.x + 2, y: worker.y })
    e.order(0, { type: 'build', id: worker.id, kind: 'mine', x: worker.x, y: worker.y - 3 })
    const site = e.state.entities.at(-1)!
    e.order(0, { type: 'stop', ids: [worker.id] })
    e.state.players[0].gold = 0
    const step = await loadBots(t, e)
    step(0)
    for (const u of [worker, second]) assert.equal(e.buildTarget(u.id), site.id, level)
    e.state.players[0].gold = 2000
    for (let i = 0; i < 3 * TICKS_PER_SECOND; i++) e.step()
    step(0)
    assert.equal(site.buildRemaining, (defs.mine.seconds - 6) * TICKS_PER_SECOND, level)
    for (const u of [worker, second]) assert.equal(e.buildTarget(u.id), site.id, level)
  }
})

test('a lone port can produce a construction ship and restore the AI economy on shore', async (t) => {
  const e = duel('strong', 'medium')
  const step = await loadBots(t, e)
  const port = e.state.entities[1]
  port.kind = 'port'
  e.map.tiles[idx(port.x, port.y)] = Tile.Water
  e.map.tiles[idx(port.x + 1, port.y)] = Tile.Water
  e.state.entities = e.state.entities.filter((u) => u.p !== 0 || u === port)
  step(0)
  assert.deepEqual(port.queue, ['builderShip'])
  const own = (kind: string) => e.state.entities.find((u) => u.kind === kind && u.p === 0)!
  for (let second = 1; second <= 90 && !own('factory')?.queue.length; second++) {
    for (let i = 0; i < TICKS_PER_SECOND; i++) e.step()
    step(0)
    if (second === defs.builderShip.seconds) {
      const ship = own('builderShip')
      const mine = own('mine')
      assert.equal(e.map.tiles[idx(ship.x, ship.y)], Tile.Water)
      assert.equal(e.map.tiles[idx(mine.x, mine.y)], Tile.Land)
      assert.ok(distance(ship, mine) <= BUILD_RANGE)
    }
  }
  assert.ok(own('factory') && !own('factory').buildRemaining)
})

test('script queries match the live construction rules and expose only own destinations', async (t) => {
  const e = duel('custom', 'medium')
  const unit = e.state.entities.find((u) => u.p === 0 && u.kind === 'tank')!
  e.order(0, { type: 'move', ids: [unit.id], x: unit.x + 6, y: unit.y })
  const cost = defs.mine.cost
  const balance = e.state.players[0].gold
  const bot = await sandbox(`
    function onTick({units, enemies, canBuild, defs}) {
      const {id, x, y} = units.find(u => u.kind === 'builder')
      const enemy = enemies.find(u => u.kind === 'hq')
      if (!units.find(u => u.kind === 'tank').hasDestination ||
          enemies.some(u => 'hasDestination' in u || 'buildTarget' in u)) throw Error('unexpected destination data')
      if (canBuild(id, 'mine', x, y+3) || canBuild(id, 'mine', enemy.x + 4, enemy.y) ||
          canBuild(id, 'tank', x+5, y) || canBuild(id, 'port', x+5, y) ||
          canBuild(id, 'mine', -1, y) || canBuild(id, 'mine', NaN, y) ||
          !canBuild(id, 'mine', x+7, y) || canBuild('mine', x+5, y) ||
          canBuild() || !canBuild(id, 'mine', x+5, y)) throw Error('invalid placement')
      if (defs.tank.layer !== 'land' || defs.mine.cost !== ${defs.mine.cost}) throw Error('catalog mismatch')
      defs.mine.cost = 0
      return [{type: 'build', id, kind: 'mine', x: x+5, y}]
    }
  `)
  t.after(() => bot.close())
  bot.step(e, 0)
  assert.equal(e.state.players[0].gold, balance - cost)
  assert.equal(defs.mine.cost, cost)
  const check = await sandbox(`function onTick({ units, canBuild }) {
    const {id,x,y,buildTarget} = units.find(u => u.kind === 'builder')
    const site = units.find(u => u.buildRemaining)
    if (buildTarget !== site.id || !canBuild(id, 'mine', site.x, site.y)) throw Error('cannot resume')
    if (canBuild(id, 'mine', x-5, y)) throw Error('not affordable')
    return []
  }`)
  t.after(() => check.close())
  check.step(e, 0)
})
