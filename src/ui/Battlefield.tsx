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
import { MAX_ZOOM, PAN_KEYS } from '../render/camera'
import { World, type Frame } from '../render/world'
import { SelectionDrag, type SelectionRules } from '../render/selection'
import { building, buildingHalfSize, canAttack, defs, footprintLabel, isFactory } from '../game/catalog'
import {
  areEnemies,
  buildingCenter,
  distance,
  inside,
  type Entity,
  type Point,
  type Order,
} from '../game/model'

const DRAG_THRESHOLD = 5
type Press = {
  id: number
  button: number
  touch: boolean
  at: Point
  last: Point
  dragging: boolean
  buildStart?: Point
}

export type Camera = { focus: (p: Point) => void; reset: () => void }
type Props = Frame & {
  ref: Ref<Camera>
  selectionRules: SelectionRules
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
  const press = useRef<Press | null>(null)
  const zoomLabel = useRef<HTMLElement>(null),
    minus = useRef<HTMLButtonElement>(null),
    plus = useRef<HTMLButtonElement>(null)
  const [placementError, setPlacementError] = useState('')
  const [editing, setEditing] = useState(false),
    [error, setError] = useState('')
  const { map, live, state, config, selected, select, build, send, cancel } = props
  const notice = build
    ? placementError ||
      `点击放置${defs[build].name} ${footprintLabel(build)} · 拖动成排 · 圈外自动前往 · 右键取消`
    : state.notice
  const sidebarLabel = props.sidebarOpen ? '折叠侧栏' : '展开侧栏'
  const manual = live && !config.watch && state.players[0].alive
  const repairTower =
    manual &&
    selected.length === 1 &&
    state.entities.find(
      (unit) =>
        unit.id === selected[0] && unit.p === 0 && unit.kind === 'repairTower' && !unit.buildRemaining,
    )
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
      v = new World(
        el,
        (view) => {
          const { zoom, min } = view
          gameAudio.setView(view)
          if (zoomLabel.current) zoomLabel.current.textContent = Math.round(zoom * 100) + '%'
          if (minus.current) minus.current.disabled = zoom <= min + 0.0001
          if (plus.current) plus.current.disabled = zoom >= MAX_ZOOM
        },
        setPlacementError,
      )
    view.current = v
    v.init().catch((e) => setError(e.message))
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const b = el.getBoundingClientRect()
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? b.height : 1)
      v.camera(v.zoom * Math.exp(-delta * 0.0022), { x: e.clientX - b.left, y: e.clientY - b.top })
    }
    function usesKeyboard(target: EventTarget | null) {
      return (
        target instanceof Element &&
        target.closest('input, textarea, select, [contenteditable], [role="combobox"], dialog[open]')
      )
    }
    function keyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || usesKeyboard(e.target)) return
      if (v.drag && e.key === 'Escape') {
        v.drag = undefined
        press.current = null
        v.refresh()
      }
      if (v.drag && e.key === 'Shift') {
        v.drag.additive = true
        v.refresh()
      }
      const key = e.key.toLowerCase()
      if (key !== 'home' && !PAN_KEYS.has(key)) return
      e.preventDefault()
      if (e.repeat) return
      if (key === 'home') v.reset()
      else v.view.setPanKey(key, true)
    }
    function keyUp(e: KeyboardEvent) {
      if (v.drag && e.key === 'Shift') {
        v.drag.additive = false
        v.refresh()
      }
      v.view.setPanKey(e.key.toLowerCase(), false)
    }
    const stopPan = () => v.view.stopPan()
    const listeners = new AbortController()
    const { signal } = listeners
    el.addEventListener('wheel', wheel, { passive: false, signal })
    window.addEventListener('keydown', keyDown, { signal })
    window.addEventListener('keyup', keyUp, { signal })
    window.addEventListener('blur', stopPan, { signal })
    document.addEventListener('visibilitychange', stopPan, { signal })
    document.addEventListener(
      'focusin',
      (e) => {
        if (usesKeyboard(e.target)) stopPan()
      },
      { signal },
    )
    return () => {
      listeners.abort()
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
    if (press.current || e.button < 0 || e.button > 2) return
    if (e.button !== 0) e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const at = local(e)
    press.current = {
      id: e.pointerId,
      button: e.button,
      touch: e.pointerType === 'touch',
      at,
      last: at,
      dragging: false,
      buildStart: e.button === 0 && build ? view.current?.position(at) : undefined,
    }
  }
  function move(e: ReactPointer) {
    const v = view.current!,
      p = local(e),
      a = press.current
    if (a && a.id !== e.pointerId) return
    v.mouse = p
    if (build) v.refresh()
    if (!a) return
    // Once the pointer crosses the threshold, returning to the origin is still a drag.
    if (!a.dragging && distance(p, a.at) < DRAG_THRESHOLD) return
    a.dragging = true
    if (a.buildStart) {
      if (build) v.buildStart = a.buildStart
    } else if (a.button !== 0 || a.touch) {
      e.currentTarget.classList.add('panning')
      v.pan(p.x - a.last.x, p.y - a.last.y)
    } else if (live) {
      v.drag ??= new SelectionDrag(a.at, props.selectionRules, selected, select)
      v.drag.end = p
      v.drag.additive = e.shiftKey
      v.refresh()
    }
    a.last = p
  }
  function clearPress(e: ReactPointer) {
    if (press.current?.id !== e.pointerId) return
    press.current = null
    e.currentTarget.classList.remove('panning')
    if (view.current) {
      if (e.type !== 'pointerup') view.current.drag?.cancel()
      view.current.drag = undefined
      view.current.buildStart = undefined
      view.current.refresh()
    }
  }
  function pick(pos: Point, attackers?: Entity[]) {
    if (!inside(pos.x, pos.y)) return
    let best = Infinity,
      hit: Entity | undefined
    for (const u of state.entities) {
      const half = buildingHalfSize(u.kind)
      const delta = half ? Math.max(Math.abs(pos.x - u.x), Math.abs(pos.y - u.y)) : distance(pos, u)
      const d = delta / Math.max(half || 1.05, 5 / (view.current?.view.size ?? 16))
      if (d >= 1) continue
      const attackable =
        attackers && areEnemies(config, 0, u.p) && attackers.some((unit) => canAttack(unit.kind, u.kind))
      const score = d - (attackable ? 2 : 0) - (u.kind === 'bombPlane' && d < 0.8 ? 1 : 0)
      if (score < best) {
        best = score
        hit = u
      }
    }
    return hit
  }
  function command(pos: Point, advance: boolean) {
    if (!manual || !inside(pos.x, pos.y) || !selected.length) return
    if (repairTower) {
      send({ type: 'repair', id: repairTower.id, target: pick(pos)?.id ?? null })
      return
    }
    const selection = new Set(selected)
    const units = state.entities.filter((u) => u.p === 0 && !building(u.kind) && selection.has(u.id))
    if (!units.length) return
    const ids = units.map((u) => u.id)
    const hit = pick(pos, units)
    const v = view.current!
    const attack = hit && areEnemies(config, 0, hit.p)
    if (attack) send({ type: 'attack', ids, target: hit.id })
    else if (hit && hit.p === 0 && hit.buildRemaining && props.builders.length)
      send({ type: 'assist', ids: props.builders.map((u) => u.id), target: hit.id })
    else send({ type: advance ? 'advance' : 'move', ids, ...pos })
    v.mark = { ...pos, attack: !!attack, time: performance.now() }
    v.refresh()
  }
  function up(e: ReactPointer) {
    const v = view.current!,
      a = press.current
    if (!a || a.id !== e.pointerId) return
    move(e)
    // A fast drag can be released before the next animation frame.
    v.updateSelection()
    clearPress(e)
    if (!live || a.button === 1) return
    const pos = v.position(local(e))
    if (a.button === 2) {
      if (a.dragging) return
      if (build) cancel()
      else command(pos, e.shiftKey)
      return
    }
    const add = (ids: number[]) => select(e.shiftKey ? [...new Set([...selected, ...ids])] : ids)
    if (a.buildStart) {
      const start = a.dragging ? a.buildStart : pos
      if (!build || !inside(start.x, start.y)) return
      const ids = props.builders.map((u) => u.id)
      send({
        type: 'build',
        ...(ids.length === 1 ? { id: ids[0] } : { ids }),
        kind: build,
        ...buildingCenter(build, start),
        ...(a.dragging ? { end: pos } : {}),
      })
      return
    }
    if (a.dragging) {
      if (a.touch) return
      lastClick.current = { id: -1, at: 0 }
      return
    }
    const hit = pick(pos)
    if (!hit && manual) {
      const plan = state.plans.find(
        (p) => Math.max(Math.abs(pos.x - p.x), Math.abs(pos.y - p.y)) < buildingHalfSize(p.kind),
      )
      if (plan) {
        add(state.entities.filter((e) => state.buildQueues[e.id]?.includes(plan.id)).map((e) => e.id))
        return
      }
    }
    if (
      a.touch &&
      manual &&
      selected.length &&
      (repairTower
        ? hit && hit !== repairTower && (hit.buildRemaining || hit.hp < defs[hit.kind].hp)
        : !hit || hit.p !== 0 || (hit.buildRemaining && props.builders.length))
    ) {
      command(pos, true)
      return
    }
    const double =
      hit && lastClick.current.id === hit.id && performance.now() - lastClick.current.at < 350
    lastClick.current = { id: hit?.id ?? -1, at: performance.now() }
    if (hit && double && (!manual || hit.p === 0) && (!building(hit.kind) || isFactory(hit.kind))) {
      const half = buildingHalfSize(hit.kind)
      add(
        state.entities
          .filter((u) => u.p === hit.p && u.kind === hit.kind && v.view.contains(u, half))
          .map((u) => u.id),
      )
    } else add(hit ? [hit.id] : [])
  }
  return (
    <main className={'battlefield ' + (build ? 'placing' : '')}>
      <div
        ref={host}
        className="stage"
        aria-label="游戏地图"
        onPointerDown={down}
        onPointerMove={move}
        onPointerLeave={(e) => {
          // Keep the last tap's placement feedback visible until the next tap or cancellation.
          if (press.current || !view.current || (build && e.pointerType === 'touch')) return
          view.current.mouse = undefined
          if (build) view.current.refresh()
        }}
        onPointerUp={up}
        onPointerCancel={clearPress}
        onLostPointerCapture={clearPress}
        onAuxClick={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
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
          中键或右键拖动平移
        </div>
      )}
      {live && notice && <div className="toast glass">{notice}</div>}
    </main>
  )
}
