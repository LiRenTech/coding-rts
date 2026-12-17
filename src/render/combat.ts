import { BOMB_FALL_TICKS, portOffset, profiles } from '../game/projectiles'
import { building } from '../game/catalog'
import { Destructions } from './destruction'
import {
  clamp,
  colors,
  type Slot,
  distance,
  type Attacker,
  type Effect,
  type Projectile,
  type State,
} from '../game/model'
import type { Viewport } from './camera'

type Pen = CanvasRenderingContext2D
type Shot = Extract<Effect, { type: 'shot' }>

// Pixel travel and recovery time in simulation ticks. The fast pullback
// and slower eased return move only the barrel layer, never the chassis.
const kicks: Partial<Record<Attacker, [number, number]>> = {
  hq: [6, 3.2],
  turret: [2, 0.97],
  cannon: [4, 4.6],
  aa: [1.8, 2.2],
  tank: [4.5, 2.8],
  heavy: [5.5, 3.5],
  aaTank: [2, 2.2],
  artillery: [6, 4.5],
  ship: [5, 3.1],
  destroyer: [3.5, 2.5],
  cruiser: [2, 2.2],
  heli: [2.8, 1.65],
  bomber: [4, 3.2],
}
export function recoilAt(kind: Attacker, age: number) {
  const kick = kicks[kind]
  if (!kick || age < 0 || age >= kick[1]) return 0
  const t = age / kick[1]
  return kick[0] * (t < 0.12 ? 0.35 + (0.65 * t) / 0.12 : ((1 - t) / 0.88) ** 2)
}

export function flightPose(p: Projectile, previous: Projectile | undefined, blend: number) {
  const from = previous ?? p.start
  const x = from.x + (p.x - from.x) * blend
  const y = from.y + (p.y - from.y) * blend
  const angle = Math.atan2(p.dest.y - from.y, p.dest.x - from.x)
  if (profiles[p.kind].style !== 'arc') return { x, y, angle, lift: 0 }
  const span = Math.max(0.001, distance(p.start, p.dest))
  const t = clamp(distance(p.start, { x, y }) / span, 0, 1)
  const height = Math.min(2.7, span * 0.24)
  const lift = height * 4 * t * (1 - t)
  const slope = (4 * height * (1 - 2 * t)) / span
  return { x, y, angle: Math.atan2(Math.sin(angle) - slope, Math.cos(angle)), lift }
}

function flash(c: Pen, shot: Shot, size: number, age: number) {
  const { style } = profiles[shot.kind]
  const t = age / (style === 'tracer' ? 0.85 : 1.45)
  if (t >= 1 || style === 'seaMine' || style === 'bomb') return
  const r = Math.max(2, size * (style === 'arc' ? 0.85 : style === 'tracer' ? 0.37 : 0.54))
  c.rotate(shot.angle)
  c.scale(r * (1 - t * 0.6), r * (1 - t * 0.6))
  c.globalAlpha = 1 - t
  c.fillStyle = '#ff8526'
  c.beginPath()
  c.moveTo(-0.22, 0)
  for (const [x, y] of [
    [0.52, -0.65],
    [0.41, -0.23],
    [1.5, 0],
    [0.41, 0.23],
    [0.52, 0.65],
  ])
    c.lineTo(x, y)
  c.fill()
  c.fillStyle = '#fff9be'
  c.fillRect(-0.08, -0.17, 0.81, 0.34)
  c.fillRect(0.08, -0.32, 0.27, 0.64)
}

function projectile(c: Pen, p: Projectile, size: number, age: number, color: number) {
  const { style } = profiles[p.kind]
  const scale = Math.max(0.58, size / 16)
  c.scale(scale, scale)
  const bar = (x: number, y: number, w: number, h: number, color: string) => {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  const tail = Math.min(1, age * 1.4)
  if (p.kind === 'hq') {
    const length = Math.min(72, distance(p.start, p) * 16) * tail
    bar(-length, -2, length, 4, '#66eaff66')
    bar(-length, -0.75, length, 1.5, '#bfffff')
    bar(-5, -1.5, 7, 3, '#fff')
  } else if (style === 'tracer') {
    if (p.kind === 'turret') c.scale(1, 0.5)
    bar(-16 * tail, -1.4, 16 * tail, 2.8, '#e961168c')
    bar(-9 * tail, -1, 9 * tail, 2, '#ffb32a')
    bar(-3, -1.5, 5, 3, '#fff9ac')
    bar(0, -1, 3, 2, '#fff')
  } else if (style === 'bomb') {
    bar(-6, -4, 3, 8, '#182530')
    bar(-4, -3, 9, 6, '#172331')
    bar(-3, -2, 7, 4, '#566677')
    bar(1, -2, 2, 4, '#ffd369')
  } else if (style === 'seaMine') {
    bar(-16 * tail, -1, 16 * tail, 2, '#c1f5f78a')
    bar(-6, -1, 12, 2, '#163848')
    bar(-1, -6, 2, 12, '#163848')
    bar(-4, -4, 8, 8, '#102938')
    bar(-3, -3, 6, 6, '#387381')
    bar(0, -1, 2, 2, '#d6ffff')
  } else if (style === 'rocket') {
    for (let j = 0; j < 7; j++) {
      const d = (j + ((age * 2) % 1)) * 4
      if (d > 28 * tail) break
      const w = 2 + j * 0.55
      const offset = Math.sin(p.id + j * 3.5) * j * 0.47
      bar(-5 - d, offset - w / 2, w, w, '#dbe3da75')
    }
    bar(-10, -1, 7, 2, '#ff8328')
    bar(-8, -0.7, 4, 1.4, '#fff5a2')
    bar(-6, -3, 3, 6, '#243443')
    bar(-4, -2, 9, 4, '#203347')
    bar(-4, -1, 9, 2, '#fffbe3')
    bar(-3, -1.5, 2, 3, colors[color])
    bar(3, -1, 3, 2, '#fc5939')
  } else {
    if (style === 'arc') c.scale(1.35, 1.35)
    bar(-13 * tail, -1.6, 13 * tail, 3.2, '#ff9c3680')
    bar(-8 * tail, -1, 8 * tail, 2, '#fff9a3')
    bar(-4, -2, 8, 4, '#172331')
    bar(-3, -3, 5, 6, '#223140')
    bar(-2, -1.5, 5, 3, '#ffaf39')
    bar(0, -1.5, 3, 1.5, '#fffaaf')
    bar(-4, -1, 2, 2, '#fff')
  }
}

// Particle directions are derived from the event id. Pausing, stepping and
// switching detail levels cannot change the shape of a burst.
function burst(c: Pen, fx: Effect, size: number, age: number) {
  const impact = fx.type === 'impact' ? profiles[fx.projectile.kind] : undefined
  const t = age / (!impact ? 5.5 : impact.splash ? 4.4 : 2.4)
  if (t >= 1) return
  const water = impact?.style === 'seaMine'
  const radius = Math.max(3, size * (impact ? impact.splash || 0.53 : 1.5))
  const spread = radius * (1 - (1 - t) ** 3)
  const large = !impact || impact.splash > 0
  c.globalAlpha = 1 - t
  if (large) {
    // A ground-level pressure ring, a hot centre and rising flecks dissipate
    // at different rates. Keep the outer edge readable during mass volleys.
    for (let i = 0; i < 9; i++) {
      const angle = fx.id + i * 2.4
      const reach = spread * (0.28 + 0.14 * Math.sin(i * 13))
      const x = Math.cos(angle) * reach
      const y = Math.sin(angle) * reach - t * radius * 0.48
      const w = radius * (0.17 + Math.sin(i * 4) * 0.055) * (1 - t * 0.5)
      c.fillStyle = t < 0.28 ? '#ff7422bc' : i % 2 ? '#44404a96' : '#75675799'
      c.beginPath()
      c.arc(x, y, w, 0, Math.PI * 2)
      c.fill()
    }
    c.lineWidth = Math.max(1, size * 0.075 * (1 - t))
    c.strokeStyle = '#ffe399'
    c.beginPath()
    c.arc(0, 0, spread, 0, Math.PI * 2)
    c.stroke()
  }
  for (let i = 0; i < (impact && !impact.splash ? 6 : 13); i++) {
    const a = i * 2.4 + fx.id
    const r = spread * (0.52 + 0.4 * Math.sin(i * 31 + fx.id))
    const w = Math.max(1.5, (1 - t) * (i % 3 === 0 ? 0.38 : 0.17) * radius)
    c.fillStyle = water ? '#bafcff' : i % 3 === 0 ? '#dc521c' : i % 2 ? '#ffc342' : '#ffed95'
    c.fillRect(Math.cos(a) * r - w / 2, Math.sin(a) * r - w / 2 - t * size * 0.25, w, w)
  }
  const core = Math.max(1, radius * (large ? 0.46 : 0.77) * (1 - t) ** 2)
  c.fillStyle = water ? '#ddffff' : '#fffacf'
  c.beginPath()
  for (let i = 0; i < 18; i++) {
    const a = (i * Math.PI) / 9 + fx.id
    const r = core * (i % 2 ? 0.46 : 0.9 + 0.28 * Math.sin(i))
    c.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  c.fill()
}

export class CombatView {
  private destructions = new Destructions()
  private previous = new Map<number, Projectile>()
  private fromTick = 0
  readonly kicks = new Map<number, number>()
  readonly rightWing = new Set<number>()
  readonly pendingDamage = new Map<number, number>()
  update(previous: State | undefined, next: State) {
    this.destructions.update(previous?.tick, next.fx)
    this.previous.clear()
    this.fromTick = previous?.tick ?? next.tick
    if (previous) for (const p of previous.projectiles) this.previous.set(p.id, p)
  }
  prepare(state: State, blend: number) {
    const time = this.fromTick + blend * (state.tick - this.fromTick)
    this.kicks.clear()
    this.rightWing.clear()
    this.pendingDamage.clear()
    for (const fx of state.fx) {
      if (fx.type === 'shot' && fx.tick <= time) {
        const kick = recoilAt(fx.kind, time - fx.tick)
        if (kick > 0) {
          this.kicks.set(fx.source, kick)
          if (fx.kind === 'bomber' && portOffset(fx.kind, fx.sequence) > 0) this.rightWing.add(fx.source)
        }
      }
      // Snapshots already include the damage of every impact in the batch.
      // Keep each bar at its pre-hit value until the projectile reaches it.
      if (fx.type === 'impact' && fx.tick > time)
        for (const { id, amount } of fx.hits)
          this.pendingDamage.set(id, (this.pendingDamage.get(id) ?? 0) + amount)
    }
    return time
  }
  draw(c: Pen, view: Viewport, state: State, time: number, slots: Slot[]) {
    const size = view.size
    const visible = (x: number, y: number) =>
      x >= -size * 3 && y >= -size * 3 && x < view.width + size * 3 && y < view.height + size * 3
    const flight = (p: Projectile, end: number) => {
      if (time < p.tick) return
      const start = Math.max(this.fromTick, p.tick)
      const t = end <= start ? 1 : clamp((time - start) / (end - start), 0, 1)
      const pose = flightPose(p, this.previous.get(p.id), t)
      if (profiles[p.kind].style === 'bomb') {
        pose.lift = 1.3 * (1 - clamp((time - p.tick) / BOMB_FALL_TICKS, 0, 1) ** 2)
        pose.angle = Math.PI / 2
      }
      const { x, y } = view.screen(pose)
      if (!visible(x, y)) return
      c.save()
      if (pose.lift > 0) {
        c.fillStyle = '#14253866'
        c.beginPath()
        c.ellipse(x, y, size * 0.28, size * 0.14, 0, 0, 2 * Math.PI)
        c.fill()
      }
      c.translate(x, y - pose.lift * size)
      c.rotate(pose.angle)
      projectile(c, p, size, time - p.tick, slots[p.p].color)
      c.restore()
    }
    for (const p of state.projectiles) flight(p, state.tick)
    for (const fx of state.fx) {
      const age = time - fx.tick
      if (fx.type === 'boom' && building(fx.kind)) continue
      // The worker may batch a complete short flight into a single snapshot.
      if (fx.type === 'impact' && age < 0) flight(fx.projectile, fx.tick)
      if (age < 0 || fx.type === 'buildStart' || fx.type === 'construction' || fx.type === 'ready')
        continue
      if (fx.type === 'impact' && fx.hits.some((hit) => this.destructions.destroyed(hit.id, fx.tick)))
        continue
      const { x, y } = view.screen(fx)
      if (!visible(x, y)) continue
      c.save()
      c.translate(x, y)
      if (fx.type === 'shot') flash(c, fx, size, age)
      else burst(c, fx, size, age)
      c.restore()
    }
    this.destructions.draw(c, view, time, slots)
  }
}
