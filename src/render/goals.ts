import { building, isTower } from '../game/catalog'
import { interpolateAngle } from '../game/angles'
import {
  BUILD_RANGE,
  TICKS_PER_SECOND,
  cell,
  clamp,
  distance,
  type Entity,
  type Snapshot,
} from '../game/model'
import { constructionLink, drawConstructionLink } from './constructionLink'
import type { Viewport } from './camera'

type Motion = { from: Entity; to: Entity }

export function positionAt({ from, to }: Motion, blend: number) {
  return { x: from.x + (to.x - from.x) * blend, y: from.y + (to.y - from.y) * blend }
}

// Draw in screen pixels so the dashed lines and arrowheads stay legible on the overview.
export function drawGoals(
  c: CanvasRenderingContext2D,
  view: Viewport,
  goals: Snapshot['goals'],
  selected: Set<number>,
  pieces: ReadonlyMap<number, Motion>,
  blend: number,
  time: number,
) {
  const marked = new Set<number>()
  c.save()
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.globalAlpha = selected.size > 12 ? 0.86 : 0.97
  for (const key in goals) {
    const id = Number(key)
    const goal = goals[id]
    if (!goal || (goal.type !== 'build' && goal.type !== 'repair' && !selected.has(id))) continue
    const piece = pieces.get(id)
    if (!piece) continue
    const target = goal.type === 'move' ? undefined : pieces.get(goal.target)
    if (goal.type === 'repair') {
      if (!target) continue
      const focused = selected.has(id) || selected.has(goal.target)
      if (goal.active) {
        const source = positionAt(piece, blend)
        source.y -= 0.6
        const contact = positionAt(target, blend)
        drawConstructionLink(c, view, { source, contact }, time / TICKS_PER_SECOND, focused, true)
        continue
      }
      if (!focused) continue
    }
    if (goal.type === 'build') {
      if (!target?.to.buildRemaining) continue
      const focused = selected.has(id) || selected.has(goal.target)
      if (distance(piece.to, target.to) <= BUILD_RANGE) {
        const angle = interpolateAngle(piece.from.angle, piece.to.angle, blend)
        const link = constructionLink(positionAt(piece, blend), piece.to.kind, angle, target.to)
        drawConstructionLink(c, view, link, time / TICKS_PER_SECOND + id * 0.618, focused)
        continue
      }
      if (!focused) continue
    }
    const end = goal.type === 'move' ? cell(goal.dest) : target && positionAt(target, blend)
    if (!end) continue
    const a = view.screen(positionAt(piece, blend)),
      b = view.screen(end)
    const dx = b.x - a.x,
      dy = b.y - a.y,
      length = Math.hypot(dx, dy)
    if (length < 2) continue
    const color =
      goal.type === 'repair'
        ? '#65f7b4'
        : goal.type === 'build'
          ? '#ffd15a'
          : target
            ? '#ff7966'
            : '#cdff72'
    const radius = target
      ? Math.max(7, view.size * (isTower(target.to.kind) ? 1.15 : building(target.to.kind) ? 1.8 : 0.97))
      : clamp(view.size * 0.25, 4, 7)
    const start = Math.min(
      length * 0.25,
      Math.max(4, view.size * (piece.to.kind === 'builder' ? 0.5 : 0.88)),
    )
    const tip = length - radius - 2
    c.save()
    c.translate(a.x, a.y)
    c.rotate(Math.atan2(dy, dx))
    c.beginPath()
    if (tip > start) {
      c.moveTo(start, 0)
      c.lineTo(tip, 0)
      c.setLineDash([6, 5])
      c.strokeStyle = '#101b24aa'
      c.lineWidth = 3.4
      c.stroke()
      c.strokeStyle = color
      c.lineWidth = 1.8
      c.stroke()
      c.setLineDash([])
    }
    c.beginPath()
    if (tip - start > 12) {
      c.moveTo(tip - 7, -4)
      c.lineTo(tip, 0)
      c.lineTo(tip - 7, 4)
    }
    if (!target || !marked.has(target.to.id)) {
      if (target) marked.add(target.to.id)
      c.moveTo(length + radius, 0)
      c.arc(length, 0, radius, 0, 2 * Math.PI)
    }
    c.strokeStyle = '#101b24d9'
    c.lineWidth = 4
    c.stroke()
    c.strokeStyle = color
    c.lineWidth = 2
    c.stroke()
    c.restore()
  }
  c.restore()
}
