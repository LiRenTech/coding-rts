import {
  newQuickJSWASMModuleFromVariant as newQuickJSWASMModule,
  newVariant,
  type QuickJSContext,
  type QuickJSHandle,
} from 'quickjs-emscripten-core'
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync'
import { building, canAttack, defs, type Kind } from '../game/catalog'
import { W, H, BUILD_RANGE, HQ_PROTECTION_RADIUS, TICKS_PER_SECOND, type Order } from '../game/model'
import { planBuild } from '../game/construction'
import type { Engine } from '../game/engine'
import { scriptLimits } from './limits'

const kinds = Object.keys(defs) as Kind[]
const scriptDefs = Object.fromEntries(
  kinds.map((kind) => [
    kind,
    { ...defs[kind], targets: kinds.filter((other) => canAttack(kind, other)) },
  ]),
)

export async function sandbox(source: string, wasmLocation?: string) {
  const mod = await newQuickJSWASMModule(
    wasmLocation ? newVariant(RELEASE_SYNC, { wasmLocation }) : RELEASE_SYNC,
  )
  const vm = mod.newContext()
  vm.runtime.setMemoryLimit(scriptLimits.memoryMiB * 1024 * 1024)
  vm.runtime.setMaxStackSize(scriptLimits.stackKiB * 1024)
  let until = 0
  vm.runtime.setInterruptHandler(() => performance.now() > until)
  function unwrap(result: ReturnType<QuickJSContext['evalCode']>) {
    if (result.error) {
      const error = new Error('脚本异常')
      try {
        const err = vm.dump(result.error)
        error.message = String(err?.message ?? err).slice(0, 1200)
        if (typeof err?.name === 'string') error.name = err.name.slice(0, 80)
        // Retain the guest stack for editor diagnostics, never the host's call stack.
        error.stack = typeof err?.stack === 'string' ? err.stack.slice(0, 2000) : ''
      } finally {
        result.error.dispose()
      }
      if (performance.now() > until) error.message = '代码运行超时'
      throw error
    }
    return result.value
  }

  // Compile once per seat. Pass snapshots as data, never as executable source.
  let invoke: QuickJSHandle
  try {
    if (source.length > scriptLimits.sourceLength) throw new Error('脚本过长')
    until = performance.now() + scriptLimits.milliseconds
    unwrap(
      vm.evalCode(
        source + '\n;if (typeof onTick !== "function") throw Error("请定义 onTick 函数")',
        'player.js',
      ),
    ).dispose()
    invoke = unwrap(
      vm.evalCode(`(json, canBuild) => {
      const state = JSON.parse(json)
      state.canBuild = canBuild
      return JSON.stringify(onTick(state) ?? [])
    }`),
    )
  } catch (err) {
    vm.dispose()
    throw err
  }

  let active: { engine: Engine; me: number } | undefined
  const canBuild = vm.newFunction('canBuild', (id, kind, x, y) => {
    if (
      !active ||
      !id ||
      vm.typeof(id) !== 'number' ||
      !kind ||
      !x ||
      !y ||
      vm.typeof(kind) !== 'string' ||
      vm.typeof(x) !== 'number' ||
      vm.typeof(y) !== 'number'
    )
      return vm.false
    const plan = planBuild(active.engine, active.me, {
      type: 'build',
      id: vm.getNumber(id),
      kind: vm.getString(kind) as Kind,
      x: vm.getNumber(x),
      y: vm.getNumber(y),
    })
    return typeof plan === 'string' ? vm.false : vm.true
  })

  return {
    close() {
      canBuild.dispose()
      invoke.dispose()
      vm.dispose()
    },
    step(engine: Engine, me: number) {
      const { entities, tick, players } = engine.state
      const data = {
        width: W,
        height: H,
        hqProtectionRadius: HQ_PROTECTION_RADIUS,
        buildRange: BUILD_RANGE,
        time: tick / TICKS_PER_SECOND,
        me,
        gold: players[me].gold,
        defs: scriptDefs,
        units: entities
          .filter((u) => u.p === me)
          .map((u) => {
            const unit = {
              ...u,
              building: building(u.kind),
              hasDestination: engine.hasDestination(u.id),
              buildTarget: engine.buildTarget(u.id),
            }
            if (u.kind !== 'repairTower') return unit
            const goal = engine.repairGoal(u.id)
            return {
              ...unit,
              repairTarget: goal?.target ?? null,
              repairManual: goal?.manual ?? false,
              repairActive: goal?.active ?? false,
            }
          }),
        enemies: entities
          .filter((u) => engine.isEnemy(me, u.p))
          .map((u) => ({
            ...u,
            building: building(u.kind),
          })),
        allies: entities
          .filter((unit) => unit.p !== me && !engine.isEnemy(me, unit.p))
          .map((unit) => ({ ...unit, building: building(unit.kind) })),
      }
      const input = vm.newString(JSON.stringify(data))
      let raw: string
      try {
        active = { engine, me }
        until = performance.now() + scriptLimits.milliseconds
        const output = unwrap(vm.callFunction(invoke, vm.undefined, input, canBuild))
        try {
          raw = vm.getString(output)
        } finally {
          output.dispose()
        }
      } finally {
        active = undefined
        input.dispose()
      }
      if (raw.length > scriptLimits.outputLength) throw new Error('单次指令过长')
      const commands: Order[] = JSON.parse(raw)
      if (!Array.isArray(commands)) throw new Error('onTick 应返回指令数组')
      const submitted = commands.slice(0, scriptLimits.orders)
      for (const cmd of submitted) engine.order(me, cmd)
      return submitted.length
    },
  }
}
