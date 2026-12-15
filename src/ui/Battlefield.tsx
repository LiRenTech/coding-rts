import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type PointerEvent as ReactPointer,
} from 'react'
import {
  Dice5,
  Scan,
  Minus,
  Plus,
  Map as MapIcon,
  Check,
  Mouse,
  Move,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import { gameAudio } from '../audio'
import { MAX_ZOOM } from '../render/camera'
import { World, type Frame } from '../render/world'
import { building, defs } from '../game/catalog'
import { distance, inside, type Entity, type Point, type Order } from '../game/model'

export type Camera = { focus: (p: Point) => void; reset: () => void }
type Props = Frame & {
  ref: Ref<Camera>
  sidebarOpen: boolean
  toggleSidebar: () => void
  seed: (n: number) => void
  select: (ids: number[]) => void
  send: (o: Order) => void
  cancel: () => void
}
export function Battlefield(props: Props) {
  const host = useRef<HTMLDivElement>(null),
    view = useRef<World | null>(null)
  const lastClick = useRef({ id: -1, at: 0 })
  const press = useRef<{ at: Point; last: Point; pan: boolean; touch: boolean } | null>(null)
  const zoomLabel = useRef<HTMLElement>(null),
    minus = useRef<HTMLButtonElement>(null),
    plus = useRef<HTMLButtonElement>(null)
  const [editing, setEditing] = useState(false),
    [error, setError] = useState('')
  const { map, live, state, config, selected, select, build, send, cancel } = props
  const sidebarLabel = props.sidebarOpen ? '折叠侧栏' : '展开侧栏'
  const manual = live && !config.watch && state.players[0].alive
  useImperativeHandle(props.ref, () => ({
    focus(p) {
      view.current?.focus(p)
    },
    reset() {
      view.current?.reset()
    },
  }))
  useEffect(() => {
    const el = host.current!,
      v = new World(el, (view) => {
        const { zoom, min } = view
        gameAudio.setView(view)
        if (zoomLabel.current) zoomLabel.current.textContent = Math.round(zoom * 100) + '%'
        if (minus.current) minus.current.disabled = zoom <= min + 0.0001
        if (plus.current) plus.current.disabled = zoom >= MAX_ZOOM
      })
    view.current = v
    v.init().catch((e) => setError(e.message))
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const b = el.getBoundingClientRect()
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? b.height : 1)
      v.camera(v.zoom * Math.exp(-delta * 0.0022), { x: e.clientX - b.left, y: e.clientY - b.top })
    }
    function key(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]') || e.target instanceof HTMLInputElement) return
      const d = 45
      switch (e.key.toLowerCase()) {
        case 'w':
        case 'arrowup':
          v.pan(0, d)
          break
        case 's':
        case 'arrowdown':
          v.pan(0, -d)
          break
        case 'a':
        case 'arrowleft':
          v.pan(d, 0)
          break
        case 'd':
        case 'arrowright':
          v.pan(-d, 0)
          break
        case 'home':
          v.reset()
          break
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key)
    return () => {
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key)
      v.destroy()
      view.current = null
    }
  }, [])
  useEffect(() => {
    view.current?.update(props)
  }, [props])
  useEffect(() => {
    setEditing(false)
    view.current?.start(live && !config.watch, map)
  }, [map, live])
  const local = (e: ReactPointer) => {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  function down(e: ReactPointer) {
    if (e.button === 2) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const at = local(e)
    const pos = view.current!.position(at)
    press.current = {
      at,
      last: at,
      pan: !manual || !inside(pos.x, pos.y) || e.button === 1 || e.altKey || e.pointerType === 'touch',
      touch: e.pointerType === 'touch',
    }
  }
  function move(e: ReactPointer) {
    const v = view.current!,
      p = local(e),
      a = press.current
    v.mouse = p
    if (a) {
      if (a.pan) v.pan(p.x - a.last.x, p.y - a.last.y)
      else if (!build && distance(p, a.at) > 4) v.drag = { start: a.at, end: p }
      a.last = p
    }
    if (build || a) v.refresh()
  }
  function pick(pos: Point) {
    if (!inside(pos.x, pos.y)) return
    let best = Infinity,
      hit: Entity | undefined
    for (const u of state.entities) {
      const radius = building(u.kind) ? (u.kind === 'hq' ? 2 : 1.65) : 1
      const d = distance(pos, u) / Math.max(radius, 5 / (view.current?.view.size ?? 16))
      if (d < 1.05 && d < best) {
        best = d
        hit = u
      }
    }
    return hit
  }
  function command(pos: Point, advance: boolean) {
    if (!manual || !inside(pos.x, pos.y) || !selected.length) return
    const v = view.current!,
      hit = pick(pos)
    const attack = hit && config.slots[hit.p].team !== config.slots[0].team
    if (attack) send({ type: 'attack', ids: selected, target: hit.id })
    else send({ type: advance ? 'advance' : 'move', ids: selected, ...pos })
    v.mark = { ...pos, attack: !!attack, time: performance.now() }
    v.refresh()
  }
  function up(e: ReactPointer) {
    const v = view.current!,
      a = press.current
    if (!a || e.button === 2) return
    press.current = null
    const end = local(e),
      pos = v.position(end)
    v.drag = undefined
    v.refresh()
    if (!live || e.button === 1) return
    const add = (ids: number[]) => select(e.shiftKey ? [...new Set([...selected, ...ids])] : ids)
    if (distance(end, a.at) > 5) {
      if (a.pan || build) return
      const start = v.position(a.at)
      add(
        state.entities
          .filter(
            (u) =>
              u.p === 0 &&
              !building(u.kind) &&
              (u.x - pos.x) * (u.x - start.x) <= 0 &&
              (u.y - pos.y) * (u.y - start.y) <= 0,
          )
          .map((e) => e.id),
      )
      return
    }
    if (build) {
      if (inside(pos.x, pos.y)) send({ type: 'build', kind: build, ...pos })
      return
    }
    const hit = pick(pos)
    if (a.touch && manual && selected.length && (!hit || hit.p !== 0)) {
      command(pos, true)
      return
    }
    const double =
      hit && lastClick.current.id === hit.id && performance.now() - lastClick.current.at < 350
    lastClick.current = { id: hit?.id ?? -1, at: performance.now() }
    if (hit && double && hit.p === 0 && !building(hit.kind))
      add(state.entities.filter((u) => u.p === 0 && u.kind === hit.kind).map((u) => u.id))
    else add(hit ? [hit.id] : [])
  }
  return (
    <main className={'battlefield ' + (build ? 'placing' : '')}>
      <div
        ref={host}
        className="stage"
        aria-label="游戏地图"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          press.current = null
          if (view.current) {
            view.current.drag = undefined
            view.current.refresh()
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          if (build) {
            cancel()
            return
          }
          const rect = e.currentTarget.getBoundingClientRect()
          command(
            view.current!.position({ x: e.clientX - rect.left, y: e.clientY - rect.top }),
            e.shiftKey,
          )
        }}
      />
      <button
        type="button"
        className="sidebar-toggle glass"
        aria-controls="sidebar"
        aria-expanded={props.sidebarOpen}
        aria-label={sidebarLabel}
        title={sidebarLabel}
        onMouseDown={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.code === 'Space') e.stopPropagation()
        }}
        onClick={props.toggleSidebar}
      >
        <ChevronRight size={19} strokeWidth={2.5} aria-hidden="true" />
      </button>
      {error && <div className="map-error">战场载入失败 · {error}</div>}
      {!live && (
        <div className="seed-bar glass">
          <MapIcon size={18} />
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                props.seed(Number(new FormData(e.currentTarget).get('seed')))
                setEditing(false)
              }}
            >
              <input
                name="seed"
                type="number"
                min={1}
                max={999999999}
                required
                defaultValue={map.seed}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditing(false)
                }}
              />
              <button className="icon" title="应用种子">
                <Check size={17} />
              </button>
            </form>
          ) : (
            <button className="seed" title="输入地图种子" onClick={() => setEditing(true)}>
              <span>地图种子</span> <strong>{map.seed}</strong>
              <ChevronDown size={14} />
            </button>
          )}
          <i />
          <button
            className="dice"
            aria-label="随机生成"
            onClick={() => props.seed(100000 + Math.floor(Math.random() * 900000))}
          >
            <Dice5 size={18} />
            <span>随机生成</span>
          </button>
        </div>
      )}
      <div className="zoom glass">
        <button
          title="缩小"
          ref={minus}
          onClick={() => {
            view.current!.camera(view.current!.zoom / 1.35)
          }}
        >
          <Minus size={17} />
        </button>
        <b ref={zoomLabel} aria-label="当前倍率" />
        <button
          title="放大"
          ref={plus}
          onClick={() => {
            view.current!.camera(view.current!.zoom * 1.35)
          }}
        >
          <Plus size={17} />
        </button>
        <i />
        <button
          title="全图视角 (Home)"
          onClick={() => {
            view.current!.reset()
          }}
        >
          <Scan size={17} />
        </button>
      </div>
      {!live && (
        <div className="hint glass">
          <Mouse size={15} />
          滚轮缩放
          <i />
          <Move size={16} />
          拖动平移
        </div>
      )}
      {live && (state.notice || build) && (
        <div className="toast glass">
          {state.notice || (build && '点击放置' + defs[build].name + ' · 右键取消')}
        </div>
      )}
    </main>
  )
}
