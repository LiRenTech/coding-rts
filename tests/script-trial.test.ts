import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testScript } from '../src/ai/testScript'
import { defaults } from '../src/ui/settings'
import { scriptLimits } from '../src/ai/limits'

test('test run uses the selected seat, respects teams and simulates consecutive seconds in isolation', async () => {
  const config = defaults()
  config.slots[0].team = config.slots[1].team
  config.slots[2].controller = 'custom'
  config.slots[2].code = 'throw Error("other player")'
  const before = structuredClone(config)
  const result = await testScript(
    config,
    1,
    `
    let next = 0
    function onTick(state) {
      if (state.time !== next++ || state.me !== 1 || state.enemies.some(e => e.p === 0)) throw Error("wrong state")
      if (state.time === 0) {
        const f = state.units.find(u => u.kind === "factory")
        return [{type: "train", id: f.id, kind: "tank"}]
      }
      if (state.time === 3 && state.units.filter(u => u.kind === "tank").length !== 4) throw Error("no tank")
      return []
    }
  `,
  )
  assert.deepEqual(result, { ok: true, calls: 10, orders: 1 })
  assert.deepEqual(config, before)
})

test('test run reports QuickJS syntax and runtime locations without the host stack', async () => {
  const config = defaults()
  const syntax = await testScript(config, 1, 'function onTick() {\n  const a = ;\n}')
  assert.ok(!syntax.ok)
  assert.equal(syntax.line, 2)
  assert.match(syntax.report, /脚本初始化.*第 2 行\nSyntaxError/)
  const runtime = await testScript(
    config,
    1,
    `function onTick(state) {
    if (state.time === 7) {
      return state.players.map(player => player.gold)
    }
    return []
  }`,
  )
  assert.ok(!runtime.ok)
  assert.equal(runtime.line, 3)
  assert.match(runtime.report, /P2.*427681/)
  assert.match(runtime.report, /第 7 秒.*第 3 行\nTypeError/)
  assert.doesNotMatch(runtime.report, /<eval>|sandbox.ts|testScript.ts/)
})

test('test run catches missing entry, invalid output and timeout, and can run again after failure', async () => {
  const config = defaults()
  for (const [source, message] of [
    ['const x = 1', '请定义 onTick 函数'],
    ['function onTick(){return {}}', '应返回指令数组'],
    ['function onTick(){while(true){}}', '代码运行超时'],
    [' '.repeat(scriptLimits.sourceLength + 1), '脚本过长'],
  ]) {
    const failed = await testScript(config, 0, source)
    assert.ok(!failed.ok)
    assert.ok(failed.report.includes(message), failed.report)
    assert.equal(failed.line, undefined)
  }
  const retry = await testScript(config, 0, 'function onTick(){return []}')
  assert.deepEqual(retry, { ok: true, calls: 10, orders: 0 })
})
