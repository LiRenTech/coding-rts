import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sandbox } from '../src/ai/sandbox'
import { buildingHalfSize, defs } from '../src/game/catalog'
import { Engine } from '../src/game/engine'
import { TICKS_PER_SECOND, Tile, visibleTowerRange } from '../src/game/model'
import { newSlot } from '../src/ui/settings'

function setup(watch = false) {
  const engine = new Engine({ seed: 427681, watch, slots: [0, 1, 2].map(newSlot) })
  engine.config.slots[2].team = 0
  engine.map.tiles.fill(Tile.Land)
  engine.state.players[0].gold = 5000
  const worker = engine.state.entities.find((unit) => unit.p === 0 && unit.kind === 'builder')!
  Object.assign(worker, { x: 100.5, y: 83.5 })
  engine.order(0, { type: 'build', id: worker.id, x: 100, y: 80, kind: 'repairTower' })
  const tower = engine.state.entities.at(-1)!
  assert.equal(tower.kind, 'repairTower')
  const [own, enemy, ally] = [0, 1, 2].map((owner) =>
    engine.state.entities.find((unit) => unit.p === owner && unit.kind === 'mine')!,
  )
  Object.assign(own, { x: tower.x - defs.repairTower.range, y: tower.y })
  Object.assign(enemy, { x: tower.x + 6, y: tower.y })
  Object.assign(ally, { x: tower.x, y: tower.y - 5 })
  return { engine, tower, worker, own, enemy, ally }
}

function completeTower(engine: Engine) {
  for (let tick = 0; tick < defs.repairTower.seconds * TICKS_PER_SECOND; tick++) engine.step()
}

test('a 3×3 repair tower activates after completion and services only one friendly target at a time', () => {
  const { engine, tower, worker, own, enemy, ally } = setup()
  assert.equal(buildingHalfSize(tower.kind), 1.5)
  assert.deepEqual([tower.x, tower.y], [100.5, 80.5])
  assert.equal(engine.state.players[0].gold, 5000 - defs.repairTower.cost)
  assert.equal(visibleTowerRange(engine.config, tower), undefined)
  own.hp = 100
  ally.hp = 150
  enemy.hp = 1
  engine.order(0, { type: 'repair', id: tower.id, target: enemy.id })
  assert.equal(engine.repairGoal(tower.id), undefined)
  completeTower(engine)
  assert.equal(own.hp, 100)
  tower.hp = 10
  for (let tick = 0; tick < TICKS_PER_SECOND; tick++) engine.step()
  assert.equal(own.hp, 100 + defs.repairTower.repairPerSecond)
  assert.equal(tower.hp, 10)
  assert.equal(ally.hp, 150)
  assert.equal(enemy.hp, 1)
  assert.deepEqual(engine.snapshot().goals[tower.id], {
    type: 'repair',
    target: own.id,
    manual: false,
    active: true,
  })
  ally.hp = 25
  own.hp = defs.mine.hp - 1
  engine.step()
  assert.equal(own.hp, defs.mine.hp)
  assert.equal(ally.hp, 25)
  engine.step()
  assert.equal(engine.repairGoal(tower.id)?.target, ally.id)
  worker.hp = 50
  engine.order(0, { type: 'repair', ids: [tower.id], target: worker.id })
  engine.step()
  assert.equal(worker.hp, 52)
  assert.equal(ally.hp, 27)
})

test('manual repair can target enemies, rejects invalid overrides and releases targets leaving range', () => {
  const { engine, tower, own, enemy } = setup()
  completeTower(engine)
  own.hp = enemy.hp = 100
  const order = { type: 'repair', id: tower.id, target: enemy.id } as const
  engine.order(1, order)
  assert.equal(engine.repairGoal(tower.id), undefined)
  engine.order(0, order)
  engine.order(0, { ...order, target: tower.id })
  engine.order(0, { ...order, target: -1 })
  engine.step()
  assert.equal(enemy.hp, 102)
  assert.equal(own.hp, 100)
  assert.equal(engine.repairGoal(tower.id)?.manual, true)
  engine.order(0, { ...order, target: null })
  engine.step()
  assert.equal(own.hp, 102)
  engine.order(0, order)
  enemy.x = tower.x + defs.repairTower.range + 0.01
  engine.step()
  assert.equal(own.hp, 104)
  assert.equal(enemy.hp, 102)
  engine.order(0, order)
  assert.match(engine.state.notice, /范围/)
  own.hp = 0
  engine.step()
  assert.equal(own.hp, 0)
  assert.equal(engine.repairGoal(tower.id), undefined)
})

test('construction support requires an active crew and completes once without healing a site', () => {
  const { engine, tower, worker, own } = setup()
  completeTower(engine)
  own.hp = 100
  engine.order(0, { type: 'build', id: worker.id, kind: 'factory', x: 104, y: 84 })
  const site = engine.state.entities.at(-1)!
  const remaining = site.buildRemaining
  engine.step()
  assert.equal(site.buildRemaining, remaining - 2)
  assert.equal(site.hp, 1)
  assert.equal(own.hp, 100)
  engine.order(0, { type: 'stop', ids: [worker.id] })
  engine.step()
  assert.equal(site.buildRemaining, remaining - 2)
  assert.equal(own.hp, 102)
  engine.order(0, { type: 'repair', id: tower.id, target: site.id })
  engine.step()
  assert.equal(engine.repairGoal(tower.id)?.active, false)
  assert.equal(site.buildRemaining, remaining - 2)
  engine.order(0, { type: 'assist', ids: [worker.id], target: site.id })
  for (let tick = 0; tick < (remaining - 2) / 2; tick++) engine.step()
  assert.equal(site.buildRemaining, 0)
  assert.equal(site.hp, defs.factory.hp)
  assert.equal(engine.buildTarget(worker.id), null)
  assert.equal(
    engine.state.fx.filter((fx) => fx.type === 'construction' && fx.source === site.id).length,
    1,
  )
})

test('multiple towers can help a crew without carrying work over to the next queued site', () => {
  const { engine, tower, worker } = setup()
  completeTower(engine)
  engine.order(0, { type: 'build', id: worker.id, kind: 'repairTower', x: 103, y: 80 })
  const second = engine.state.entities.at(-1)!
  assert.equal(second.kind, 'repairTower')
  assert.notEqual(second.id, tower.id)
  for (let tick = 0; tick < (defs.repairTower.seconds * TICKS_PER_SECOND) / 2; tick++) engine.step()
  assert.equal(second.buildRemaining, 0)
  engine.order(0, { type: 'build', id: worker.id, kind: 'mine', x: 100, y: 86, end: { x: 103, y: 86 } })
  const site = engine.state.entities.at(-1)!
  const total = defs.mine.seconds * TICKS_PER_SECOND
  engine.step()
  assert.equal(site.buildRemaining, total - 3)
  for (const source of [tower, second]) assert.equal(engine.repairGoal(source.id)?.target, site.id)
  for (let tick = 1; tick < total / 3; tick++) engine.step()
  assert.equal(site.buildRemaining, 0)
  const next = engine.state.entities.at(-1)!
  assert.equal(next.buildRemaining, total)
  assert.equal(engine.buildTarget(worker.id), next.id)
  tower.hp = 0
  engine.step()
  assert.equal(next.buildRemaining, total - 2)
})

test('QuickJS can inspect repair status, select an enemy unit and switch back to automatic mode', async (context) => {
  const { engine, tower } = setup(true)
  completeTower(engine)
  const enemy = engine.state.entities.find((unit) => unit.p === 1 && unit.kind === 'builder')!
  Object.assign(enemy, { x: tower.x + 2, y: tower.y, hp: 30 })
  const bot = await sandbox(`function onTick(state) {
    const tower = state.units.find(unit => unit.kind === 'repairTower')
    const enemy = state.enemies.find(unit => unit.kind === 'builder')
    if (!state.allies.some(unit => unit.kind === 'mine' && unit.p === 2)) throw Error('allies')
    if (state.defs.repairTower.footprint !== 3 || enemy.repairTarget !== undefined) throw Error('snapshot')
    if (tower.repairTarget === null) return [{type:'repair', id:tower.id, target:enemy.id}]
    if (tower.repairTarget !== enemy.id || !tower.repairActive || !tower.repairManual) throw Error('goal')
    return [{type:'repair', ids:[tower.id], target:null}]
  }`)
  context.after(() => bot.close())
  bot.step(engine, 0)
  engine.step()
  assert.equal(enemy.hp, 32)
  bot.step(engine, 0)
  engine.step()
  assert.equal(enemy.hp, 32)
  assert.equal(engine.repairGoal(tower.id), undefined)
})
