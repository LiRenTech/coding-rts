import { angularDelta, turn, rotatingTop } from './angles'
import { armed, launch, profiles, validTarget } from './projectiles'
import { BOMB_SEARCH_RANGE, defs, building } from './catalog'
import { distance, type Entity } from './model'
import { TICKS_PER_SECOND } from './rules'
import type { Simulation } from './simulation'
import { move, stepToward, positionAircraft } from './movement'

function nextBombTarget(sim: Simulation, plane: Entity) {
  let closest: Entity | undefined
  let range = BOMB_SEARCH_RANGE
  for (const enemy of sim.state.entities) {
    if (enemy.hp <= 0 || !sim.isEnemy(plane.p, enemy.p) || !validTarget(plane.kind, enemy)) continue
    const separation = distance(plane, enemy)
    if (separation <= range) {
      closest = enemy
      range = separation
    }
  }
  return closest
}

export function act(sim: Simulation, e: Entity) {
  const st = sim.state,
    t = sim.tasks.get(e.id)!,
    s = defs[e.kind]
  if (t.reload > 0) t.reload--
  const manual = !sim.config.watch && e.p === 0
  const bombing = e.kind === 'bombPlane'
  let explicit = t.target ? st.entities.find((u) => u.id === t.target && u.hp > 0) : undefined
  if (t.target && !explicit) {
    t.target = undefined
    t.station = t.next = undefined
    if (manual || bombing) t.dest = t.squad?.routes.get(e.id)?.dest
    if (manual && bombing) {
      explicit = nextBombTarget(sim, e)
      if (explicit) {
        t.target = explicit.id
        t.dest = sim.paths.destination('air', e, explicit)
        t.via = undefined
      }
    }
  }
  if (explicit && !building(explicit.kind) && st.tick % 6 === 0) {
    const dest = sim.paths.destination(s.layer, e, explicit)
    if (dest !== t.dest) t.next = undefined
    t.dest = dest
  }
  if (t.moving) {
    move(sim, e, t)
    return
  }
  const inRange = (u: Entity) =>
    distance(e, u) <= s.range + (e.kind === 'hq' || bombing ? 0 : building(u.kind) ? 1.25 : 0.15)
  let target = explicit && inRange(explicit) ? explicit : undefined
  // A manual attack should pursue the clicked target even when another enemy is closer.
  if (!target && !((manual || bombing) && explicit)) {
    let score = Infinity
    for (const u of st.entities) {
      if (
        u.hp <= 0 ||
        !sim.isEnemy(e.p, u.p) ||
        Math.abs(e.x - u.x) > s.range + 1.25 ||
        !validTarget(e.kind, u) ||
        !inRange(u)
      )
        continue
      const priority =
        distance(e, u) + (defs[u.kind].damage === 0 ? 2 : 0) - (t.focus === u.id ? 0.5 : 0)
      if (priority < score) {
        score = priority
        target = u
      }
    }
  }
  if (!bombing && s.layer === 'air' && t.dest !== undefined)
    positionAircraft(sim, e, t, explicit ?? target, target)
  if (!target) {
    t.focus = undefined
    move(sim, e, t)
    return
  }
  t.focus = target.id
  const bearing = Math.atan2(target.y - e.y, target.x - e.x)
  if (bombing) {
    if (sim.paths.clear('air', e, target)) {
      const step = stepToward(e, target, distance(e, target), s.speed / TICKS_PER_SECOND)
      e.x = step.x
      e.y = step.y
      t.next = undefined
    }
  } else {
    e.aim = turn(e.aim, bearing, rotatingTop(e.kind) ? 0.52 : 0.43)
    if (!rotatingTop(e.kind)) e.angle = e.aim
    if (Math.abs(angularDelta(e.aim, bearing)) > 0.12) return
  }
  if (!armed(e.kind)) return
  const round = t.reload ? s.cooldown - t.reload : 0
  if (round >= (profiles[e.kind].burst ?? 1)) return
  if (manual && bombing && !explicit) {
    if (t.dest === undefined) t.squad = undefined
    t.target = target.id
    t.dest = sim.paths.destination('air', e, target)
    t.via = undefined
  }
  if (!t.reload) t.reload = s.cooldown
  const sequence = t.sequence ?? 0
  t.sequence = sequence + 1
  const bullet = launch(sim.nextEffectId(), st.tick, e, target, sequence, round)
  st.projectiles.push(bullet)
  st.fx.push({
    ...bullet.start,
    id: bullet.id,
    type: 'shot',
    p: e.p,
    source: e.id,
    kind: e.kind,
    angle: bearing,
    sequence,
    tick: st.tick,
  })
}
