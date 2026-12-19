import { commandAt, pick } from './battlefieldOrders'
import { useRef, type RefObject, type PointerEvent as ReactPointer } from 'react'
import type { World } from '../render/world'
import type { Frame } from '../render/frame'
import { SelectionDrag, type SelectionRules } from '../render/selection'
import { building, buildingHalfSize, defs, isFactory } from '../game/catalog'
import { buildingCenter, distance, inside, type Point, type Order } from '../game/model'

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

export type InputProps = Frame & {
  selectionRules: SelectionRules
  select: (ids: number[]) => void
  send: (o: Order) => void
  cancel: () => void
}

export function useBattlefieldInput(props: InputProps, view: RefObject<World | null>) {
  const lastClick = useRef({ id: -1, at: 0 })
  const press = useRef<Press | null>(null)
  const { live, state, config, selected, select, build, send, cancel } = props
  const manual = live && !config.watch && state.players[0].alive
  const repairTower =
    manual &&
    selected.length === 1 &&
    state.entities.find(
      (unit) =>
        unit.id === selected[0] && unit.p === 0 && unit.kind === 'repairTower' && !unit.buildRemaining,
    )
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

  function command(pos: Point, advance: boolean) {
    const v = view.current
    if (!v || !manual) return
    const order = commandAt(props, repairTower || undefined, pos, advance, v.view.size)
    if (!order) return
    send(order)
    if (order.type === 'repair') return
    v.mark = { ...pos, attack: order.type === 'attack', time: performance.now() }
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
    const hit = pick(state.entities, config, v.view.size, pos)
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

  function leave(e: ReactPointer) {
    // Keep the last tap's placement feedback visible until the next tap or cancellation.
    if (press.current || !view.current || (build && e.pointerType === 'touch')) return
    view.current.mouse = undefined
    if (build) view.current.refresh()
  }
  return {
    press,
    handlers: {
      onPointerDown: down,
      onPointerMove: move,
      onPointerLeave: leave,
      onPointerUp: up,
      onPointerCancel: clearPress,
      onLostPointerCapture: clearPress,
    },
  }
}
