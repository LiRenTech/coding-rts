import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sandbox } from '../src/ai/sandbox'
import { sample } from '../src/ai/sample'
import { Engine } from '../src/game/engine'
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

test('custom AI can place a building on open land across the map', async () => {
  const code = `function onTick({enemies}) {
    const base = enemies.find(e => e.kind === 'hq')
    return [{type:'build', kind:'mine',x:base.x,y:base.y-5}]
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
    assert.deepEqual([mine.x, mine.y], [remote.x, remote.y - 5])
  } finally {
    bot.close()
  }
})
