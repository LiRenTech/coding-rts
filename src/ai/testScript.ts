import { Engine } from '../game/engine'
import { TICKS_PER_SECOND, type Config } from '../game/model'
import { sandbox } from './sandbox'
import { scriptLimits } from './limits'

export type TestResult =
  { ok: true; calls: number; orders: number } | { ok: false; report: string; line?: number }

// Use a fresh engine and one bot. Other seats are present, but never execute saved scripts.
export async function testScript(
  config: Config,
  p: number,
  source: string,
  wasmLocation?: string,
): Promise<TestResult> {
  let bot: Awaited<ReturnType<typeof sandbox>> | undefined
  let calls = 0,
    orders = 0
  try {
    bot = await sandbox(source, wasmLocation)
    const engine = new Engine(config)
    while (calls < 10 && engine.state.winner === null && engine.state.players[p].alive) {
      orders += bot.step(engine, p)
      calls++
      for (let tick = 0; tick < TICKS_PER_SECOND; tick++) engine.step()
    }
    return { ok: true, calls, orders }
  } catch (err) {
    const error = err instanceof Error ? err : new Error('脚本异常')
    const phase = bot ? `第 ${calls} 秒 · onTick(state)` : '脚本初始化'
    // QuickJS may omit line numbers. Exclude the entry-point guard appended by the sandbox.
    const lines = source.split('\n').length
    const frames =
      error.stack
        ?.split('\n')
        .filter((frame) => {
          const match = /player\.js(?::(\d+))?/.exec(frame)
          return match && (!match[1] || Number(match[1]) <= lines)
        })
        .slice(0, 6) ?? []
    const line = Number(frames[0]?.match(/player\.js:(\d+)/)?.[1]) || undefined
    const report = [
      `Coding RTS · QuickJS · P${p + 1} · 地图种子 ${config.seed}`,
      phase + (line ? ` · 第 ${line} 行` : ''),
      `${error.name}: ${error.message}`,
      ...frames,
    ]
    if (error.message === '代码运行超时') {
      report.push(`单次执行限时 ${scriptLimits.milliseconds} 毫秒，请检查循环和每轮计算量。`)
    }
    return { ok: false, report: report.join('\n'), line }
  } finally {
    bot?.close()
  }
}
