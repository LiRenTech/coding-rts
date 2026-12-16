import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sandbox } from '../src/ai/sandbox'
import { sample } from '../src/ai/sample'
import { Engine } from '../src/game/engine'
import { defs } from '../src/game/catalog'
import { HQ_PROTECTION_RADIUS, TICKS_PER_SECOND, type Controller } from '../src/game/model'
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
    const engine = new Engine({
      seed: 427681,
      watch: true,
      slots: [0, 1, 0].map((team) => ({ name: '', color: team, team, controller: 'strong', code: '' })),
    })
    const { entities, players } = engine.state
    const pos = engine.map.starts[owner === 1 ? 1 : 0]
    for (const id of [101, 102]) entities.push(createEntity(id, owner, 'heli', pos))
    const step = await loadBots(t, engine)
    step(0)
    assert.equal(
      entities.some((e) => e.p === 0 && e.kind === 'aa'),
      owner === 1,
    )
    const spent = owner === 1 ? defs.aa.cost + defs.heavy.cost : defs.mine.cost + defs.tank.cost
    assert.equal(players[0].gold, 480 - spent)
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
  assert.equal(engine.state.players[0].gold, 390)
  a.close()
  await assert.rejects(sandbox('fetch("https://example.org")'), /fetch/)
})

test('custom AI can build across the map only outside enemy HQ protection', async () => {
  const code = `function onTick({enemies, hqProtectionRadius}) {
    const base = enemies.find(e => e.kind === 'hq')
    return [
      {type:'build', kind:'mine',x:base.x,y:base.y-5},
      {type:'build', kind:'mine',x:base.x,y:base.y-hqProtectionRadius-4}
    ]
  }`
  const engine = new Engine({
    seed: 427681,
    watch: true,
    slots: [0, 1].map((team) => ({ name: '', color: team, team, controller: 'custom', code })),
  })
  const bot = await sandbox(code)
  try {
    bot.step(engine, 0)
    const remote = engine.map.starts[1]
    const mine = engine.state.entities.at(-1)!
    assert.equal(mine.p, 0)
    assert.equal(mine.kind, 'mine')
    assert.deepEqual([mine.x, mine.y], [remote.x, remote.y - HQ_PROTECTION_RADIUS - 4])
    assert.equal(engine.state.players[0].gold, 480 - defs.mine.cost)
  } finally {
    bot.close()
  }
})

test('script queries match the live construction rules and expose only own destinations', async (t) => {
  const e = duel('custom', 'medium')
  const unit = e.state.entities.find((u) => u.p === 0 && u.kind === 'tank')!
  e.order(0, { type: 'move', ids: [unit.id], x: unit.x + 6, y: unit.y })
  const bot = await sandbox(`
    function onTick({units, enemies, canBuild, defs}) {
      const {x, y} = units.find(u => u.kind === 'hq')
      const enemy = enemies.find(u => u.kind === 'hq')
      if (!units.find(u => u.kind === 'tank').hasDestination ||
          enemies.some(u => 'hasDestination' in u)) throw Error('unexpected destination data')
      if (canBuild('mine', x, y) || canBuild('mine', enemy.x + 4, enemy.y) ||
          canBuild('tank', x+8, y) || canBuild('port', x+8, y) ||
          canBuild('mine', -1, y) || canBuild('mine', NaN, y) ||
          canBuild() || !canBuild('mine', x+8, y)) throw Error('invalid placement')
      if (defs.tank.layer !== 'land' || defs.mine.cost !== 320) throw Error('catalog mismatch')
      defs.mine.cost = 0
      return [{type: 'build', kind: 'mine', x: x+8, y}]
    }
  `)
  t.after(() => bot.close())
  bot.step(e, 0)
  assert.equal(e.state.players[0].gold, 160)
  assert.equal(defs.mine.cost, 320)
  const check = await sandbox(`function onTick({ units, canBuild }) {
    const {x,y} = units.find(u => u.kind === 'hq')
    if (canBuild('mine', x-8, y)) throw Error('not affordable')
    return []
  }`)
  t.after(() => check.close())
  check.step(e, 0)
})
