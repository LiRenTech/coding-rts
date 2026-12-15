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
