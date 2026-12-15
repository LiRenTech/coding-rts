import {
  newQuickJSWASMModuleFromVariant as newQuickJSWASMModule,
  newVariant,
  type QuickJSContext,
} from 'quickjs-emscripten-core'
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync'
import { building } from '../game/catalog'
import { W, H, HQ_PROTECTION_RADIUS, TICKS_PER_SECOND, type Order } from '../game/model'
import type { Engine } from '../game/engine'

export async function sandbox(source: string, wasmLocation?: string) {
  const mod = await newQuickJSWASMModule(
    wasmLocation ? newVariant(RELEASE_SYNC, { wasmLocation }) : RELEASE_SYNC,
  )
  const vm = mod.newContext()
  vm.runtime.setMemoryLimit(16 * 1024 * 1024)
  vm.runtime.setMaxStackSize(512 * 1024)
  let until = 0
  vm.runtime.setInterruptHandler(() => performance.now() > until)
  function run(js: string) {
    until = performance.now() + 25
    const result: ReturnType<QuickJSContext['evalCode']> = vm.evalCode(js)
    if (result.error) {
      let message = '脚本异常'
      try {
        const err = vm.dump(result.error)
        message = String(err?.message ?? err).slice(0, 140)
      } finally {
        result.error.dispose()
      }
      throw new Error(performance.now() > until ? '代码运行超时' : message)
    }
    try {
      return vm.getString(result.value)
    } finally {
      result.value.dispose()
    }
  }
  try {
    if (source.length > 32000) throw new Error('脚本过长')
    run(source + '\n;if (typeof onTick !== "function") throw Error("请定义 onTick 函数"); "ok"')
  } catch (err) {
    vm.dispose()
    throw err
  }
  return {
    close() {
      vm.dispose()
    },
    step(engine: Engine, me: number) {
      const { entities, tick, players } = engine.state
      const view = entities.map((u) => ({ ...u, building: building(u.kind) }))
      const data = {
        width: W,
        height: H,
        hqProtectionRadius: HQ_PROTECTION_RADIUS,
        time: tick / TICKS_PER_SECOND,
        me,
        gold: players[me].gold,
        units: view.filter((u) => u.p === me),
        enemies: view.filter((u) => engine.isEnemy(me, u.p)),
      }
      const raw = run('JSON.stringify(onTick(' + JSON.stringify(data) + ') ?? [])')
      if (raw.length > 32768) throw new Error('单次指令过长')
      const commands: Order[] = JSON.parse(raw)
      if (!Array.isArray(commands)) throw new Error('onTick 应返回指令数组')
      for (const cmd of commands.slice(0, 64)) engine.order(me, cmd)
    },
  }
}
