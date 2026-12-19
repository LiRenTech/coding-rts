import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultStrategy, promptFor } from '../src/ai/prompt'
import { commands } from '../src/ai/reference'
import { mineExample, sample } from '../src/ai/sample'
import { sandbox } from '../src/ai/sandbox'
import { defs, production } from '../src/game/catalog'
import { STARTING_GOLD } from '../src/game/rules'
import { TICKS_PER_SECOND } from '../src/game/model'
import { Engine } from '../src/game/engine'
import { newSlot } from '../src/ui/settings'

test('the copy-ready prompt includes the live catalogue, production rules and both train forms', () => {
  const prompt = promptFor('  ')
  assert.ok(prompt.includes(defaultStrategy))
  assert.ok(prompt.includes(`开局有 ${STARTING_GOLD} 金币`))
  assert.match(prompt, /state.canBuild\(id, kind, x, y\)/)
  assert.match(prompt, /大本营，不能增建，被摧毁后也不能重建/)
  assert.match(prompt, /玩家失去大本营、所有陆海空工厂和全部可移动单位后才会被淘汰/)
  assert.match(prompt, /建造船 builderShip/)
  assert.match(prompt, /targets\.includes\(enemy\.kind\)/)
  assert.match(prompt, /只有潜艇和轰炸机能攻击潜艇/)
  assert.match(prompt, /拦截机 jet/)
  assert.match(prompt, /轰炸机 bombPlane/)
  assert.equal(prompt.split('builder 建造者 land').length, 2)
  assert.match(prompt, /function onTick\(state\)/)
  assert.match(prompt, /buildRemaining === 0/)
  assert.match(prompt, /buildTarget/)
  assert.match(prompt, /两人同时施工用时减半/)
  assert.match(prompt, /建造中只有 1 点生命/)
  assert.ok(prompt.includes(`大本营每秒产 ${defs.hq.income} 金币`))
  assert.ok(prompt.includes(`金矿建造耗时 ${defs.mine.seconds} 秒`))
  assert.ok(prompt.includes(`每座每秒产 ${defs.mine.income} 金币`))
  assert.ok(prompt.includes(`等于 state.defs.hq.range（${defs.hq.range} 格）`))
  assert.ok(
    prompt.includes(`单发伤害 ${defs.hq.damage}，冷却 ${defs.hq.cooldown / TICKS_PER_SECOND} 秒`),
  )
  for (const [kind, d] of Object.entries(defs)) {
    assert.ok(
      prompt.includes(`${kind} ${d.name} ${d.layer} ${d.cost} ${d.hp} ${d.seconds} ${d.income} `),
    )
  }
  for (const [factory, kinds] of Object.entries(production)) {
    assert.ok(prompt.includes(factory + ' 只能生产 ' + kinds.join('、')))
  }
  const orders = commands.flatMap((c) => c.examples)
  assert.deepEqual(orders.map((order) => order.type).sort(), [
    'advance',
    'assist',
    'attack',
    'build',
    'build',
    'move',
    'repair',
    'repair',
    'stop',
    'train',
    'train',
    'train',
  ])
  for (const order of orders) assert.ok(prompt.includes(JSON.stringify(order)))
  const custom = promptFor('  优先造船  ')
  assert.equal(custom, prompt.replace(defaultStrategy, '优先造船'))
})

test('the manual opening produces two tanks and advances at six seconds in QuickJS', async (t) => {
  const engine = new Engine({ seed: 427681, watch: true, slots: [0, 1].map(newSlot) })
  const bot = await sandbox(sample)
  t.after(() => bot.close())
  for (let second = 0; second <= 6; second++) {
    if (second) for (let i = 0; i < TICKS_PER_SECOND; i++) engine.step()
    bot.step(engine, 0)
    const tanks = engine.state.entities.filter((e) => e.p === 0 && e.kind === 'tank')
    assert.equal(tanks.length, 3 + Math.floor(second / 3))
    assert.ok(tanks.every((tank) => engine.hasDestination(tank.id) === (second === 6)))
  }
})

test('the placement example adds a second mine and stops even with more gold', async (t) => {
  const engine = new Engine({ seed: 427681, watch: true, slots: [0, 1].map(newSlot) })
  const bot = await sandbox(mineExample)
  t.after(() => bot.close())
  const mines = () => engine.state.entities.filter((e) => e.p === 0 && e.kind === 'mine')
  bot.step(engine, 0)
  assert.equal(mines().length, 2)
  const site = mines()[1]
  assert.equal(site.buildRemaining, defs.mine.seconds * TICKS_PER_SECOND)
  assert.equal(site.hp, 1)
  engine.state.players[0].gold = 1000
  bot.step(engine, 0)
  assert.equal(mines().length, 2)
  assert.equal(engine.state.players[0].gold, 1000)
})
