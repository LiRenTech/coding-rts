import { Engine } from './engine'
import { runBuiltin } from '../ai/builtin'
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
    engine.config.slots.forEach((slot, p) => {
      if ((!engine.config.watch && p === 0) || !st.players[p].alive) return
      if (slot.controller !== 'custom') runBuiltin(engine, p)
      else {
        try {
          bots.get(p)?.step(engine, p)
        } catch (err) {
          fail(p, err)
        }
      }
    })
  engine.step()
}
function schedule() {
  clearTimeout(timer)
  if (!ready || !speed || engine.state.winner !== null) return
  timer = setTimeout(
    () => {
      for (let i = 0; i < Math.max(1, speed / 2) && engine.state.winner === null; i++) tick()
      self.postMessage(engine.snapshot())
      schedule()
    },
    TICK_MS / Math.min(speed, 2),
  )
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
        if (slot.controller !== 'custom' || (!config.watch && p === 0)) return
        try {
          bots.set(p, await sandbox(slot.code, wasmLocation))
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
