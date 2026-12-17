import { building, canAttack, defs, isTower, type Kind } from './catalog'
import {
  areEnemies,
  distance,
  TICKS_PER_SECOND,
  type Attacker,
  type Config,
  type Entity,
  type Hit,
  type Point,
  type Projectile,
  type State,
} from './model'

type Profile = {
  style: 'tracer' | 'shell' | 'arc' | 'rocket' | 'seaMine' | 'bomb'
  speed: number // cells per game second
  splash: number
  muzzle: number // distance from sprite pivot in cells
  ports?: number[] // lateral offsets, in firing order
  burst?: number
}

export const BOMB_FALL_TICKS = 3

export const profiles: Record<Attacker, Profile> = {
  hq: { style: 'tracer', speed: 160, splash: 0, muzzle: 2.38 },
  // The 2×2 emplacements are drawn at 16 pixels per tile.
  turret: {
    style: 'tracer',
    speed: 26,
    splash: 0,
    muzzle: 14 / 16,
    burst: 3,
    ports: [-3 / 16, 0, 3 / 16],
  },
  cannon: { style: 'arc', speed: 12, splash: 2.4, muzzle: 15 / 16 },
  aa: {
    style: 'rocket',
    speed: 16,
    splash: 1.25,
    muzzle: 11 / 16,
    ports: [-6.5, 6.5, -9.5, 9.5, -3.5, 3.5].map((x) => x / 16),
  },
  tank: { style: 'shell', speed: 17, splash: 0, muzzle: 1 },
  heavy: { style: 'shell', speed: 15, splash: 1.35, muzzle: 1.1 },
  aaTank: { style: 'rocket', speed: 17, splash: 2.1, muzzle: 0.75, ports: [-0.32, 0.32] },
  artillery: { style: 'arc', speed: 17, splash: 2.65, muzzle: 1.1 },
  heli: { style: 'tracer', speed: 24, splash: 0, muzzle: 0.96 },
  bomber: { style: 'rocket', speed: 14, splash: 1.9, muzzle: 0.4, ports: [-0.48, 0.48] },
  bombPlane: { style: 'bomb', speed: 0, splash: 2.25, muzzle: 0 },
  jet: { style: 'rocket', speed: 24, splash: 0, muzzle: 0.7 },
  ship: { style: 'shell', speed: 15, splash: 1.65, muzzle: 1, ports: [-0.13, 0.13] },
  cruiser: { style: 'rocket', speed: 14, splash: 1.5, muzzle: 0.85, ports: [-0.2, 0.2] },
  destroyer: { style: 'shell', speed: 23, splash: 0, muzzle: 0.9 },
  sub: { style: 'seaMine', speed: 10, splash: 0, muzzle: 1 },
}

export const armed = (kind: Kind): kind is Attacker => defs[kind].damage > 0

export function validTarget(kind: Kind, other: Entity) {
  return canAttack(kind, other.kind)
}

export function portOffset(kind: Attacker, sequence: number) {
  const { ports } = profiles[kind]
  return ports ? ports[sequence % ports.length] : 0
}

export function launch(
  id: number,
  tick: number,
  e: Entity,
  target: Entity,
  sequence: number,
  round: number,
): Projectile {
  const kind = e.kind
  if (!armed(kind)) throw new Error('Cannot fire an unarmed unit')
  const { muzzle, burst = 1 } = profiles[kind]
  const angle = Math.atan2(target.y - e.y, target.x - e.x)
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  // At point blank range keep the spawn on the near side of the target.
  const scale = Math.min(1, distance(e, target) / (muzzle + 0.65))
  const offset = portOffset(kind, sequence)
  const start = {
    x: e.x + (cos * muzzle - sin * offset) * scale,
    y: e.y + (sin * muzzle + cos * offset) * scale,
  }
  // Split the catalog damage across a burst without accumulating rounding error.
  const damage = defs[kind].damage
  return {
    ...start,
    start,
    id,
    tick,
    kind,
    p: e.p,
    target: target.id,
    air: defs[target.kind].layer === 'air',
    dest: { x: target.x, y: target.y },
    damage: Math.floor(damage / burst) + Number(round < damage % burst),
  }
}

const radius = (e: Entity) =>
  e.kind === 'hq'
    ? 1.8
    : isTower(e.kind)
      ? 0.8
      : building(e.kind)
        ? 1.18
        : e.kind === 'builder'
          ? 0.27
          : e.kind === 'jet'
            ? 0.4
            : 0.58

// Earliest intersection along a complete tick segment. Testing only the two
// endpoints would let fast projectiles skip a unit between adjacent frames.
function contact(p: Point, dx: number, dy: number, e: Entity) {
  const x = e.x - p.x,
    y = e.y - p.y
  const c = x * x + y * y - radius(e) ** 2
  if (c <= 0) return 0
  const a = dx * dx + dy * dy,
    b = x * dx + y * dy
  if (b <= 0) return Infinity
  const disc = b * b - a * c
  return disc < 0 ? Infinity : (b - Math.sqrt(disc)) / a
}

function eligible(p: Projectile, e: Entity, config: Config) {
  return (
    e.hp > 0 &&
    areEnemies(config, p.p, e.p) &&
    p.air === (defs[e.kind].layer === 'air') &&
    validTarget(p.kind, e)
  )
}

// A fired projectile owns its damage, even if its source is gone. Missiles
// follow a live target and continue to the last known position after a loss.
export function advance(p: Projectile, state: State, config: Config): false | { hits: Hit[] } {
  const { style, speed, splash } = profiles[p.kind]
  if (style === 'rocket' || style === 'seaMine') {
    const target = state.entities.find((e) => e.id === p.target && e.hp > 0)
    if (target) p.dest = { x: target.x, y: target.y }
  }
  const remaining = distance(p, p.dest)
  const overhead = style === 'arc' || style === 'bomb'
  const fraction =
    style === 'bomb'
      ? 1 / Math.max(1, BOMB_FALL_TICKS - (state.tick - p.tick) + 1)
      : remaining > 0
        ? Math.min(1, speed / TICKS_PER_SECOND / remaining)
        : 1
  const dx = (p.dest.x - p.x) * fraction,
    dy = (p.dest.y - p.y) * fraction
  let hit: Entity | undefined,
    first = 1
  // Arcing rounds fly over the front line and resolve only at the marked point.
  if (!overhead) {
    for (const e of state.entities) {
      if (!eligible(p, e, config)) continue
      const t = contact(p, dx, dy, e)
      if (t <= first) {
        first = t
        hit = e
      }
    }
  }
  p.x += dx * first
  p.y += dy * first
  if (!hit && fraction < 1) return false
  const hits: Hit[] = []
  const hurt = (e: Entity, amount: number) => {
    hits.push({ id: e.id, amount })
    e.hp -= amount
    if (e.hp <= 0) state.players[p.p].kills++
  }
  if (hit) hurt(hit, p.damage)
  if (splash) {
    for (const e of state.entities) {
      if (e === hit || !eligible(p, e, config)) continue
      const d = distance(p, e)
      if (overhead && d <= radius(e)) hurt(e, p.damage)
      else if (d < splash) hurt(e, Math.max(1, Math.round(p.damage * 0.7 * (1 - d / splash))))
    }
  }
  return { hits }
}
