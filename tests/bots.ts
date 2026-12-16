import type { TestContext } from 'node:test'
import { scriptFor } from '../src/ai/presets'
import { sandbox } from '../src/ai/sandbox'
import type { Engine } from '../src/game/engine'

export async function loadBots(t: TestContext, engine: Engine) {
  const bots = await Promise.all(
    engine.config.slots.map(async (slot) => {
      const bot = await sandbox(scriptFor(slot))
      t.after(() => bot.close())
      return bot
    }),
  )
  return (p: number) => {
    if (engine.state.players[p].alive) bots[p].step(engine, p)
  }
}
