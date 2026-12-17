import { useState, useEffect, useEffectEvent, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  Maximize,
  Minimize,
  Play,
  Pause,
  StepForward,
  Timer,
  Eye,
  Settings,
} from 'lucide-react'
import '@fontsource/rajdhani/latin-700.css'
import './style.css'
import { VolumeControl } from './ui/VolumeControl'
import { isBuilder, type Kind } from './game/catalog'
import { planRow } from './game/construction'
import { Tile, TICKS_PER_SECOND, type Controller, type Order } from './game/model'
import { Battlefield, type Camera } from './ui/Battlefield'
import { Setup } from './ui/Setup'
import { Match } from './ui/Match'
import { StrengthBar } from './ui/StrengthBar'
import { summarizePlayers } from './ui/playerStats'
import { Guide, ScriptDialog, LeaveDialog, ResultDialog, FailureDialog } from './ui/Dialogs'
import { useSettings, useSelectionRules } from './ui/settings'
import { SettingsDialog } from './ui/SettingsDialog'
import { useSimulation } from './ui/useSimulation'

function formatTime(tick: number) {
  const seconds = Math.floor(tick / TICKS_PER_SECOND)
  const pad = (n: number) => String(n).padStart(2, '0')
  return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60)
}

function App() {
  const { config, change } = useSettings()
  const [rules, setRules] = useSelectionRules()
  const [settingsOpen, showSettings] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [selected, setSelected] = useState<number[]>([]),
    [blueprint, place] = useState<Kind>()
  const [editor, edit] = useState<{ p: number; source: Controller }>(),
    [guide, help] = useState(false),
    [leave, confirmLeave] = useState(false)
  const [full, fullscreen] = useState(false)
  const cam = useRef<Camera>(null)
  const simulation = useSimulation(config, guide || settingsOpen || leave)
  const { map, state, live, finished, paused, speed, failure } = simulation
  const selection = new Set(selected)
  const units = state.entities.filter((e) => selection.has(e.id))
  const builders = units.filter((e) => e.p === 0 && isBuilder(e.kind))
  const build = builders.length && !config.watch ? blueprint : undefined
  const elapsed = formatTime(state.tick)
  const rows = live ? summarizePlayers(state) : []

  useEffect(() => {
    const sync = () => fullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  function select(ids: number[]) {
    setSelected(ids)
    place(undefined)
  }
  function start() {
    setSidebarOpen(true)
    document.querySelector('.app')?.scrollTo(0, 0)
    simulation.start()
    select([])
    if (config.watch) cam.current?.reset()
    else cam.current?.focus(map.starts[0])
  }
  function back() {
    setSidebarOpen(true)
    simulation.stop()
    select([])
    confirmLeave(false)
  }
  function send(order: Order) {
    if (order.type === 'build') {
      if (!planRow({ map, state, config }, order, state.plans).some((item) => 'plan' in item)) return
      place(undefined)
    }
    simulation.send(order)
  }

  const handleKey = useEffectEvent((e: KeyboardEvent) => {
    if (!live || finished || guide || settingsOpen || leave || failure) return
    if (e.key === 'Escape') select([])
    if (e.code === 'Space') {
      e.preventDefault()
      if (!e.repeat) simulation.togglePause()
    }
    if (e.key.toLowerCase() === 'q' && !config.watch) select(rows[0].combat)
  })
  useEffect(() => {
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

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
              {elapsed}
            </div>
            <button className="icon" title={paused ? '继续' : '暂停'} onClick={simulation.togglePause}>
              {paused ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
            </button>
            {paused && (
              <button className="icon" title="单步推进" onClick={simulation.step}>
                <StepForward />
              </button>
            )}
            {[1, 2, 4, 8].map((n) => (
              <button
                key={n}
                className={speed === n ? 'speed active' : 'speed'}
                onClick={() => simulation.setSpeed(n)}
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
          <button className="icon" title="设置" aria-label="设置" onClick={() => showSettings(true)}>
            <Settings />
          </button>
          <i />
          <VolumeControl />
          {document.fullscreenEnabled && (
            <button
              className="icon fullscreen"
              title={full ? '退出全屏' : '全屏'}
              onClick={() =>
                full ? document.exitFullscreen() : document.documentElement.requestFullscreen()
              }
            >
              {full ? <Minimize /> : <Maximize />}
            </button>
          )}
        </nav>
        {live && <StrengthBar slots={config.slots} rows={rows} animate={state.tick > 0} />}
      </header>
      <div className="layout">
        <Battlefield
          ref={cam}
          selectionRules={rules}
          sidebarOpen={sidebarOpen}
          toggleSidebar={() => setSidebarOpen((open) => !open)}
          config={config}
          map={map}
          state={state}
          speed={simulation.effective}
          live={live}
          build={build}
          builders={builders}
          selected={selected}
          seed={(seed) => change({ ...config, seed })}
          select={select}
          send={send}
          cancel={() => place(undefined)}
        />
        <aside id="sidebar" className={'sidebar ' + (live ? 'match' : 'setup')} inert={!sidebarOpen}>
          {!live ? (
            <Setup
              config={config}
              change={change}
              edit={(p, source) => edit({ p, source })}
              start={start}
            />
          ) : (
            <Match
              hasWater={map.tiles.includes(Tile.Water)}
              state={state}
              rows={rows}
              config={config}
              units={units}
              select={select}
              send={send}
              focus={(p) => cam.current?.focus(p)}
              build={build}
              place={place}
              exit={() => confirmLeave(true)}
            />
          )}
        </aside>
      </div>
      {settingsOpen && (
        <SettingsDialog rules={rules} change={setRules} close={() => showSettings(false)} />
      )}
      {guide && <Guide close={() => help(false)} />}
      {editor !== undefined && (
        <ScriptDialog config={config} change={change} editor={editor} edit={edit} />
      )}
      {leave && <LeaveDialog close={() => confirmLeave(false)} back={back} />}
      {finished && <ResultDialog state={state} elapsed={elapsed} back={back} start={start} />}
      {failure && <FailureDialog failure={failure} back={back} />}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
