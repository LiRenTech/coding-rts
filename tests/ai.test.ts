import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sandbox } from '../src/ai/sandbox'
import { sample } from '../src/ai/sample'
import { Engine } from '../src/game/engine'
import { defs } from '../src/game/catalog'
import { HQ_PROTECTION_RADIUS } from '../src/game/model'
test('sample script runs, cannot access network and cannot block another AI', async () => {
  const engine = new Engine({
    seed: 42,
    watch: true,
    slots: [0, 1].map((team) => ({ team, style: 'custom', code: sample })),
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
    slots: [0, 1].map((team) => ({ team, style: 'custom', code })),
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
