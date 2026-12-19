import { buildingHalfSize, type Kind } from '../game/catalog'
import { clamp, type Entity, type Point } from '../game/model'
import { spriteScale } from './art'
import type { Viewport } from './camera'
import { S } from './drawing'

export function constructionLink(worker: Point, kind: Kind, angle: number, site: Entity) {
  // Native sprite coordinates of the hammer head and the tip of the ship's jib.
  const scale = spriteScale(kind) / S
  const reach = (kind === 'builder' ? 9 : 14) * scale
  const side = kind === 'builder' ? 6 * scale : 0
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  const source = {
    x: worker.x + cos * reach - sin * side,
    y: worker.y + sin * reach + cos * side,
  }
  // Meet the nearest face just inside the footprint. A builder can stand
  // right on the foundation, so allow the weld to reach further into it.
  const dx = site.x - worker.x,
    dy = site.y - worker.y
  const distance = Math.hypot(dx, dy)
  const ux = distance ? dx / distance : cos,
    uy = distance ? dy / distance : sin
  const inset = (buildingHalfSize(site.kind) * 0.76) / Math.max(Math.abs(ux), Math.abs(uy))
  const edge = clamp(distance - reach - 0.65, -inset, inset)
  return { source, contact: { x: site.x - ux * edge, y: site.y - uy * edge } }
}

export function drawConstructionLink(
  c: CanvasRenderingContext2D,
  view: Viewport,
  link: ReturnType<typeof constructionLink>,
  phase: number,
  focused: boolean,
  repair = false,
) {
  const a = view.screen(link.source),
    b = view.screen(link.contact)
  const size = view.size
  if (
    Math.max(a.x, b.x) < -20 ||
    Math.max(a.y, b.y) < -20 ||
    Math.min(a.x, b.x) > view.width + 20 ||
    Math.min(a.y, b.y) > view.height + 20
  )
    return
  const dx = b.x - a.x,
    dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  const s = clamp(size / 24, 0.6, 1.65)
  c.save()
  c.translate(a.x, a.y)
  c.rotate(Math.atan2(dy, dx))
  c.globalAlpha = focused ? 1 : 0.88
  c.beginPath()
  c.moveTo(0, 0)
  c.lineTo(length, 0)
  c.lineWidth = 3.6 * s
  c.strokeStyle = repair ? '#0b3b35b8' : '#372815b8'
  c.stroke()
  c.lineWidth = 1.55 * s
  c.strokeStyle = repair ? '#65f7b4' : '#ffc65c'
  c.stroke()
  // A short train of bright pulses travels from the tool to the work face.
  // At overview scale keep the connection, but omit the tiny moving details.
  if (size >= 9) {
    const spacing = Math.max(32, size * 2.6)
    const count = Math.max(1, Math.round(length / spacing))
    for (let i = 0; i < count; i++) {
      const t = (i + (phase % 1)) / count
      const x = t * length
      const r = Math.min(3 * s, x / 2, (length - x) / 2)
      if (r < 0.5) continue
      c.fillStyle = repair ? '#29e7a6aa' : '#ffad32aa'
      c.fillRect(Math.max(0, x - 4 * r), -r * 0.7, Math.min(x, 4 * r), 1.4 * r)
      c.fillStyle = '#fff9d2'
      c.beginPath()
      c.moveTo(x + r * 1.5, 0)
      c.lineTo(x - r * 0.2, r)
      c.lineTo(x - r * 1.6, 0)
      c.lineTo(x - r * 0.2, -r)
      c.closePath()
      c.fill()
    }
  }
  c.translate(length, 0)
  const flare = 1 + 0.24 * Math.sin(phase * 4 * Math.PI)
  if (size >= 9) {
    c.scale(s, s)
    const halo = c.createRadialGradient(0, 0, 0, 0, 0, 9 * flare)
    halo.addColorStop(0, repair ? '#8bffdaef' : '#ffde76ef')
    halo.addColorStop(1, repair ? '#29e7a600' : '#ff9f1800')
    c.fillStyle = halo
    c.fillRect(-12, -12, 24, 24)
    c.fillStyle = repair ? '#9bffcf' : '#ffe483'
    c.fillRect(-5 * flare, -0.75, 10 * flare, 1.5)
    c.fillRect(-0.75, -5 * flare, 1.5, 10 * flare)
    for (let i = 0; i < 3; i++) {
      const t = (phase * 1.6 + i / 3) % 1
      const angle = i * 2.4 + Math.floor(phase * 1.6 + i / 3) * 1.8
      const r = 3 + 9 * t
      c.globalAlpha = 1 - t
      c.fillRect(Math.cos(angle) * r - 1, Math.sin(angle) * r - 1, 2, 2)
    }
  }
  c.globalAlpha = 1
  c.fillStyle = '#fffce1'
  const core = size < 9 ? 1.1 : 1.8 * flare
  c.fillRect(-core, -core, core * 2, core * 2)
  c.restore()
}
