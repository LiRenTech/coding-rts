import { Engine } from './engine'
import { scriptFor } from '../ai/presets'
import { TICKS_PER_SECOND, TICK_MS, type Config, type Order } from './model'
import { sandbox } from '../ai/sandbox'
import { testScript } from '../ai/testScript'
import wasmUrl from '@jitl/quickjs-wasmfile-release-sync/wasm?url'

export type SimulationRequest =
  | { type: 'start'; config: Config }
  | { type: 'test'; config: Config; p: number; source: string }
  | { type: 'order'; order: Order }
  | { type: 'speed'; speed: number }
  | { type: 'step' }
const wasmLocation = new URL(wasmUrl, self.location.href).href
let engine: Engine,
  speed = 1,
  ready = false
const bots = new Map<number, Awaited<ReturnType<typeof sandbox>>>()
let timer: ReturnType<typeof setTimeout>
function fail(p: number, err: unknown) {
  engine.state.players[p].error = err instanceof Error ? err.message.slice(0, 140) : '脚本异常'
  bots.get(p)?.close()
  bots.delete(p)
}
function tick() {
  const st = engine.state
  if (st.tick % TICKS_PER_SECOND === 0)
    for (let p = 0; p < st.players.length; p++) {
      const bot = bots.get(p)
      if (!bot || !st.players[p].alive) continue
      try {
        bot.step(engine, p)
      } catch (err) {
        fail(p, err)
      }
    }
  engine.step()
}
function schedule(previous = performance.now()) {
  clearTimeout(timer)
  if (!ready || !speed || engine.state.winner !== null) return
  // Schedule from the last deadline so script and pathfinding time doesn't
  // extend every tick. Drop accumulated lag after a long stall or backgrounding.
  const now = performance.now()
  const deadline = Math.max(now, previous + TICK_MS / Math.min(speed, 2))
  timer = setTimeout(() => {
    for (let i = 0; i < Math.max(1, speed / 2) && engine.state.winner === null; i++) tick()
    self.postMessage(engine.snapshot())
    schedule(deadline)
  }, deadline - now)
}
self.onmessage = async ({ data }: MessageEvent<SimulationRequest>) => {
  if (data.type === 'test') {
    self.postMessage(await testScript(data.config, data.p, data.source, wasmLocation))
    return
  }
  if (data.type === 'start') {
    engine = new Engine(data.config)
    const config = data.config
    await Promise.all(
      config.slots.map(async (slot, p) => {
        if (!config.watch && p === 0) return
        try {
          bots.set(p, await sandbox(scriptFor(slot), wasmLocation))
        } catch (err) {
          fail(p, err)
        }
      }),
    )
    ready = true
    self.postMessage(engine.snapshot())
    schedule()
  } else if (data.type === 'speed') {
    speed = data.speed
    schedule()
  } else if (data.type === 'order' && !engine.config.watch) {
    engine.order(0, data.order)
    self.postMessage(engine.snapshot())
  } else if (data.type === 'step' && ready && !speed && engine.state.winner === null) {
    tick()
    self.postMessage(engine.snapshot())
  }
}
