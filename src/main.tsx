import { lazy, Suspense, useState, useEffect, useRef, useMemo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  X,
  Play,
  Pause,
  StepForward,
  Timer,
  Eye,
  Trophy,
  RotateCcw,
} from 'lucide-react'
import '@fontsource/rajdhani/latin-700.css'
import './style.css'
import { Battlefield, type Camera } from './ui/Battlefield'
import { Setup, defaults, Select } from './ui/Setup'
import { Match } from './ui/Match'
import { Engine } from './game/engine'
import {
  building,
  teams,
  placement,
  cell,
  idx,
  type State,
  type Config,
  type Kind,
  type Order,
} from './game/model'
const Editor = lazy(() => import('./ui/Editor'))
const storage = 'coding-rts.settings.v1'
const savedScript = (p: number) => {
  try {
    return localStorage.getItem(storage + '.script.' + p)
  } catch {
    return null
  }
}
function load() {
  try {
    const v = JSON.parse(localStorage.getItem(storage) ?? 'null')
    if (v && v.slots?.length >= 2 && v.slots.length <= 8 && Number.isInteger(v.seed)) return v as Config
  } catch {
    /* private mode */
  }
  return defaults()
}
function Modal({
  children,
  close,
  large,
}: {
  children: ReactNode
  close?: () => void
  large?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current!.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className={large ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close?.()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close?.()
      }}
    >
      <div>{children}</div>
    </dialog>
  )
}
function Guide({ close }: { close: () => void }) {
  return (
    <Modal close={close}>
      <div className="dialog-title">
        <BookOpen />
        操作指南
        <button className="icon" onClick={close} title="关闭">
          <X />
        </button>
      </div>
      <article>
        <h3>赢得对局</h3>
        <p>摧毁所有其他阵营的大本营。相同阵营互为盟友，资源独立。自己的大本营被摧毁后可以继续观战。</p>
        <h3>指挥部队</h3>
        <p>
          手动参战时你是 P1。左键单选、拖动框选、Shift 加选，右键移动或指定敌人，Shift +
          右键边走边打。单位停下后自动攻击。按 Q 全选部队，Esc 取消选择或建造。触屏可先点选再点目的地。
        </p>
        <h3>建造与生产</h3>
        <p>
          大本营每秒提供 9 金币，每座金矿提供 10 金币，最多 3
          座。点击侧栏建筑后在基地周围的平地放置，海军工厂需放在水上。选中己方工厂以生产单位，每座最多排队
          5 个。桥面通车，桥下通船，高山禁止通行。
        </p>
        <h3>镜头与时间</h3>
        <p>
          滚轮缩放，WASD、方向键或鼠标中键拖动平移，Home
          返回全图。观战时也可直接拖动画面。空格暂停或继续，暂停后可单步推进 0.1 秒。
        </p>
        <h3>自编 AI</h3>
        <p>
          对局设置中点击“编写 AI 脚本”，为指定玩家保存 JavaScript
          策略。每秒执行一次，脚本若报错或超时会停止，并在玩家列表显示原因。
        </p>
      </article>
      <footer>
        <button className="primary" onClick={close}>
          知道了
        </button>
      </footer>
    </Modal>
  )
}
let sound: AudioContext | undefined
function tone(freq: number, duration = 0.07, volume = 0.025) {
  try {
    sound ??= new AudioContext()
    const o = sound.createOscillator(),
      amp = sound.createGain(),
      t = sound.currentTime
    o.type = freq > 210 ? 'sine' : 'triangle'
    o.frequency.value = freq
    o.frequency.exponentialRampToValueAtTime(freq * 0.45, t + duration)
    amp.gain.setValueAtTime(volume, t)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    o.connect(amp)
    amp.connect(sound.destination)
    o.start()
    o.stop(t + duration)
  } catch {
    /* Audio can be unavailable in an embedded browser. */
  }
}
const format = (n: number) => String(Math.floor(n)).padStart(2, '0')
function App() {
  const [config, setConfig] = useState<Config>(load)
  function change(updated: Config) {
    const slots = updated.slots.map((slot, p) => {
      if (p < config.slots.length) return slot
      return { ...slot, code: savedScript(p) ?? slot.code }
    })
    setConfig({ ...updated, slots })
  }
  const initial = useMemo(() => new Engine(config), [config.seed, config.slots.length])
  const [snapshot, update] = useState<State | null>(null)
  const [speed, setSpeed] = useState(1),
    [paused, pause] = useState(false)
  const [selected, select] = useState<number[]>([]),
    [build, place] = useState<Kind>()
  const [editor, edit] = useState<number>(),
    [guide, help] = useState(false),
    [leave, confirmLeave] = useState(false)
  const [audio, mute] = useState(true),
    [full, fullscreen] = useState(false)
  const [failure, setFailure] = useState('')
  const cam = useRef<Camera>(null),
    worker = useRef<Worker | null>(null),
    audible = useRef(true)
  const live = snapshot !== null,
    state = snapshot ?? initial.state,
    finished = state.winner !== null
  const units = state.entities.filter((e) => selected.includes(e.id))
  const effective = paused || guide || leave || finished ? 0 : speed
  useEffect(() => {
    try {
      localStorage.setItem(storage, JSON.stringify(config))
      config.slots.forEach((slot, p) => localStorage.setItem(storage + '.script.' + p, slot.code))
    } catch {
      /* session only */
    }
  }, [config])
  useEffect(() => {
    audible.current = audio
  }, [audio])
  useEffect(() => {
    const sync = () => fullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      worker.current?.terminate()
    }
  }, [])
  useEffect(() => {
    worker.current?.postMessage({ type: 'speed', speed: effective })
  }, [effective, live])
  function start() {
    document.querySelector('.app')?.scrollTo(0, 0)
    worker.current?.terminate()
    if (audio) tone(790, 0.16)
    const w = new Worker(new URL('./game/simulation.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    let last = 0
    w.onmessage = ({ data }: MessageEvent<State>) => {
      if (worker.current !== w) return
      update(data)
      if (data.tick > last && audible.current) {
        const fx = data.fx.filter((f) => f.tick > last)
        if (data.winner !== null) tone(920, 0.6)
        else if (fx.some((f) => f.type === 'boom')) tone(100, 0.24, 0.055)
        else if (fx.some((f) => f.type === 'shot')) tone(185, 0.07, 0.02)
      }
      last = data.tick
    }
    w.onerror = (e) => {
      setFailure(e.message || '模拟线程载入异常')
      w.terminate()
    }
    w.postMessage({ type: 'start', config })
    setFailure('')
    update(initial.state)
    select([])
    place(undefined)
    pause(false)
    setSpeed(1)
    cam.current?.reset()
  }
  function back() {
    worker.current?.terminate()
    worker.current = null
    update(null)
    place(undefined)
    select([])
    confirmLeave(false)
    setFailure('')
  }
  function send(order: Order) {
    if (config.watch || !live || finished) return
    if (audio) tone(480)
    worker.current?.postMessage({ type: 'order', order })
    if (
      order.type === 'build' &&
      !placement(initial.map, state, 0, order.kind, cell(idx(order.x, order.y)))
    )
      place(undefined)
  }
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!live || finished || guide || leave || e.target instanceof HTMLSelectElement) return
      if (e.key === 'Escape') {
        select([])
        place(undefined)
      }
      if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) pause((v) => !v)
      }
      if (e.key.toLowerCase() === 'q' && !config.watch) {
        place(undefined)
        select(state.entities.filter((u) => u.p === 0 && !building(u.kind)).map((u) => u.id))
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [live, finished, guide, leave, state, config])
  const closeEditor = () => edit(undefined)
  return (
    <div className="app">
      <header>
        <div className="brand">
          <img src="./mark.svg" alt="" />
          <h1>
            CODING <em>RTS</em>
          </h1>
        </div>
        {live && (
          <div className="transport">
            <div className="clock">
              {config.watch ? <Eye size={17} /> : <Timer size={17} />}
              {format(state.tick / 600)}:{format((state.tick / 10) % 60)}
            </div>
            <button className="icon" title={paused ? '继续' : '暂停'} onClick={() => pause(!paused)}>
              {paused ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
            </button>
            {paused && (
              <button
                className="icon"
                title="单步推进"
                onClick={() => worker.current?.postMessage({ type: 'step' })}
              >
                <StepForward />
              </button>
            )}
            {[1, 2, 4, 8].map((n) => (
              <button
                key={n}
                className={speed === n ? 'speed active' : 'speed'}
                onClick={() => setSpeed(n)}
              >
                {n}×
              </button>
            ))}
          </div>
        )}
        <nav>
          <button className="guide" title="操作指南" onClick={() => help(true)}>
            <BookOpen size={18} />
            <span>操作指南</span>
          </button>
          <i />
          <button
            className="icon"
            title={audio ? '关闭音效' : '开启音效'}
            onClick={() => {
              if (!audio) tone(645)
              mute(!audio)
            }}
          >
            {audio ? <Volume2 /> : <VolumeX />}
          </button>
          {document.fullscreenEnabled && (
            <button
              className="icon"
              title={full ? '退出全屏' : '全屏'}
              onClick={() =>
                full ? document.exitFullscreen() : document.documentElement.requestFullscreen()
              }
            >
              {full ? <Minimize /> : <Maximize />}
            </button>
          )}
        </nav>
      </header>
      <div className="layout">
        <Battlefield
          ref={cam}
          config={config}
          map={initial.map}
          state={state}
          speed={effective}
          live={live}
          build={build}
          selected={selected}
          seed={(seed) => change({ ...config, seed })}
          select={(ids) => {
            select(ids)
            place(undefined)
          }}
          send={send}
          cancel={() => place(undefined)}
        />
        {!live ? (
          <Setup config={config} change={change} edit={edit} start={start} />
        ) : (
          <Match
            state={state}
            config={config}
            units={units}
            select={(ids) => {
              select(ids)
              place(undefined)
            }}
            send={send}
            focus={(p) => cam.current?.focus(p)}
            build={build}
            place={place}
            exit={() => confirmLeave(true)}
          />
        )}
      </div>
      {guide && <Guide close={() => help(false)} />}
      {editor !== undefined && (
        <Modal close={closeEditor} large>
          <div className="edit-slot">
            <Select
              label="脚本玩家"
              items={config.slots.flatMap((_, i) =>
                !i && !config.watch
                  ? []
                  : [
                      ['' + i, 'P' + (i + 1) + ' · ' + teams[config.slots[i].team] + ' 队'] as [
                        string,
                        string,
                      ],
                    ],
              )}
              value={editor}
              change={(s) => edit(Number(s))}
            />
          </div>
          <Suspense fallback={<article>正在加载编辑器…</article>}>
            <Editor
              key={editor}
              p={editor}
              value={config.slots[editor].code}
              close={closeEditor}
              save={(code) => {
                change({
                  ...config,
                  slots: config.slots.map((s, i) =>
                    i === editor ? { ...s, style: 'custom', code } : s,
                  ),
                })
                closeEditor()
              }}
            />
          </Suspense>
        </Modal>
      )}
      {leave && (
        <Modal close={() => confirmLeave(false)}>
          <article>
            <h2>结束当前对局？</h2>
            <p>阵营、地图种子和 AI 脚本会保留，当前战斗进度将丢失。</p>
          </article>
          <footer>
            <button className="secondary" onClick={() => confirmLeave(false)}>
              继续对局
            </button>
            <button className="primary" onClick={back}>
              返回设置
            </button>
          </footer>
        </Modal>
      )}
      {finished && (
        <Modal>
          <div className="result">
            <Trophy size={44} />
            <h2>{state.winner === -1 ? '平局' : teams[state.winner!] + ' 队获胜'}</h2>
            <p>
              战斗用时 {format(state.tick / 600)}:{format((state.tick / 10) % 60)} · 共击毁{' '}
              {state.players.reduce((t, p) => t + p.kills, 0)} 个目标
            </p>
          </div>
          <footer>
            <button className="secondary" onClick={back}>
              返回设置
            </button>
            <button className="primary" onClick={start}>
              <RotateCcw />
              再来一局
            </button>
          </footer>
        </Modal>
      )}
      {failure && (
        <Modal>
          <article>
            <h2>游戏未能运行</h2>
            <p>{failure}</p>
          </article>
          <footer>
            <button className="primary" onClick={back}>
              返回设置
            </button>
          </footer>
        </Modal>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
