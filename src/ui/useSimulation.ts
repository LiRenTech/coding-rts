import { useEffect, useMemo, useRef, useState } from 'react'
import { gameAudio } from '../audio'
import type { Config, Order, Snapshot } from '../game/model'
import { createScenario } from '../game/scenario'
import type { SimulationRequest } from '../game/simulation.worker'

export function useSimulation(config: Config, suspended: boolean) {
  const { seed, slots, watch } = config
  const playerCount = slots.length
  const initial = useMemo(() => {
    const { map, state } = createScenario(seed, playerCount)
    return { map, state: { ...state, goals: {}, plans: [], buildQueues: {} } }
  }, [seed, playerCount])
  const [snapshot, update] = useState<Snapshot | null>(null)
  const [speed, setSpeed] = useState(1)
  const [paused, setPaused] = useState(false)
  const [failure, setFailure] = useState('')
  const worker = useRef<Worker | null>(null)
  const state: Snapshot = snapshot ?? initial.state
  const live = snapshot !== null
  const finished = state.winner !== null
  const effective = paused || suspended || finished ? 0 : speed

  function post(message: SimulationRequest) {
    worker.current?.postMessage(message)
  }

  function terminate() {
    worker.current?.terminate()
    worker.current = null
    gameAudio.stop()
  }

  useEffect(() => terminate, [])
  useEffect(() => {
    post({ type: 'speed', speed: effective })
  }, [effective, live])

  function start() {
    terminate()
    gameAudio.play('start')
    const w = new Worker(new URL('../game/simulation.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    let lastEffect = 0
    let ended = false
    w.onmessage = ({ data }: MessageEvent<Snapshot>) => {
      if (worker.current !== w) return
      update(data)
      // Orders may create multiple buildings while paused, all at the same tick.
      const fresh = data.fx.filter((f) => f.id > lastEffect)
      if (fresh.length) {
        lastEffect = fresh[fresh.length - 1].id
        gameAudio.events(fresh, watch ? undefined : 0)
      }
      if (!ended && data.winner !== null) {
        ended = true
        gameAudio.play('end', { delay: 0.24 })
      }
    }
    w.onerror = (e) => {
      if (worker.current !== w) return
      setFailure(e.message || '模拟线程载入异常')
      terminate()
    }
    post({ type: 'start', config })
    setFailure('')
    update(initial.state)
    setPaused(false)
    setSpeed(1)
  }

  function stop() {
    terminate()
    update(null)
    setFailure('')
  }

  function send(order: Order) {
    if (watch || !live || finished || failure) return
    if (order.type === 'train') {
      const id = 'id' in order ? order.id : order.ids[0]
      gameAudio.play('build', { point: state.entities.find((e) => e.id === id) })
    } else if (order.type !== 'build' && order.type !== 'cancelBuild') {
      const point =
        order.type === 'attack' || order.type === 'assist'
          ? state.entities.find((e) => e.id === order.target)
          : order.type === 'stop'
            ? undefined
            : order
      gameAudio.play('order', { point })
    }
    post({ type: 'order', order })
  }

  return {
    map: initial.map,
    state,
    live,
    finished,
    failure,
    start,
    stop,
    send,
    speed,
    setSpeed,
    paused,
    effective,
    togglePause: () => setPaused((p) => !p),
    step: () => post({ type: 'step' }),
  }
}
