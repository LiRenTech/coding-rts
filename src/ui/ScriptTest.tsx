import { useEffect, useRef, useState } from 'react'
import { CircleAlert, CircleCheck, X } from 'lucide-react'
import type { TestResult } from '../ai/testScript'
import type { Config } from '../game/model'
import type { SimulationRequest } from '../game/simulation.worker'
import { CopyButton } from './CopyButton'

type Trial = { source: string; result?: TestResult }

export function useScriptTest(config: Config, p: number) {
  const [trial, setTrial] = useState<Trial>()
  useEffect(() => {
    if (!trial || trial.result) return
    const request = trial
    function finish(result: TestResult) {
      setTrial((current) => (current === request ? { ...request, result } : current))
    }

    // This worker has no connection to a live match or the saved player settings.
    let worker: Worker | undefined
    const timer = setTimeout(
      () => finish({ ok: false, report: '测试线程未响应，已停止。请重试。' }),
      10000,
    )
    try {
      worker = new Worker(new URL('../game/simulation.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<TestResult>) => finish(data)
      worker.onerror = (e) => finish({ ok: false, report: e.message || '测试线程载入失败，请重试。' })
      worker.postMessage({ type: 'test', config, p, source: request.source } satisfies SimulationRequest)
    } catch (err) {
      finish({ ok: false, report: err instanceof Error ? err.message : '无法启动测试线程。' })
    }
    return () => {
      clearTimeout(timer)
      worker?.terminate()
    }
  }, [trial, config, p])
  return { trial, setTrial }
}

export function ScriptTest({
  result,
  locate,
  close,
}: {
  result: TestResult
  locate: (line: number) => void
  close: () => void
}) {
  const report = useRef<HTMLPreElement>(null)
  return (
    <div className={'test-result ' + (result.ok ? 'passed' : 'failed')} role="status">
      <div>
        {result.ok ? <CircleCheck size={18} /> : <CircleAlert size={18} />}
        <strong>{result.ok ? '测试通过' : '测试未通过'}</strong>
        {result.ok ? (
          <span>
            开局调用 onTick {result.calls} 次，提交 {result.orders} 条指令。仅试跑当前脚本。
          </span>
        ) : (
          <>
            {result.line && (
              <button className="subtle" onClick={() => locate(result.line!)}>
                定位第 {result.line} 行
              </button>
            )}
            <CopyButton className="secondary" text={result.report} source={report} label="复制报错" />
          </>
        )}
        <button className="icon" title="关闭测试结果" onClick={close}>
          <X />
        </button>
      </div>
      {!result.ok && <pre ref={report}>{result.report}</pre>}
    </div>
  )
}
