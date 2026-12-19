import type { TestContext } from 'node:test'
import { scriptFor } from '../src/ai/presets'
import { sandbox } from '../src/ai/sandbox'
import type { Engine } from '../src/game/engine'

// Strategy tests run thousands of turns. Count the time spent executing, excluding
// pauses by the OS scheduler. Sandbox timeout tests still use the live wall clock.
function cpuMilliseconds() {
  const { user, system } = process.threadCpuUsage?.() ?? process.cpuUsage()
  return (user + system) / 1000
}

export async function loadBots(t: TestContext, engine: Engine) {
  const { seed, slots } = engine.config
  // QuickJS supplies a guest stack without the error message in Node's test output.
  function failure(p: number, cause: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause)
    return new Error(
      `P${p + 1} (${slots[p].controller}) seed=${seed} tick=${engine.state.tick} — ${message}`,
      { cause },
    )
  }
  const bots = await Promise.all(
    slots.map(async (slot, p) => {
      const bot = await sandbox(scriptFor(slot), undefined, cpuMilliseconds).catch((cause) => {
        throw failure(p, cause)
      })
      t.after(() => bot.close())
      return bot
    }),
  )
  return (p: number) => {
    if (!engine.state.players[p].alive) return
    try {
      bots[p].step(engine, p)
    } catch (cause) {
      throw failure(p, cause)
    }
  }
}
