import { turn, rotatingTop } from './angles'
import { firingPositions, formation } from './formation'
import { validTarget } from './projectiles'
import { defs, building } from './catalog'
import { idx, inside, distance, type Point, type Entity, type Order } from './model'
import { BUILD_RANGE, CAP, TICKS_PER_SECOND } from './rules'
import { point, type Simulation, type Task, type SquadOrder } from './simulation'

export function stepToward(from: Point, goal: Point, d: number, budget: number) {
  return d <= budget
    ? goal
    : {
        x: from.x + ((goal.x - from.x) * budget) / d,
        y: from.y + ((goal.y - from.y) * budget) / d,
      }
}

export function issueUnitOrder(
  sim: Simulation,
  p: number,
  cmd: Extract<Order, { type: 'attack' | 'move' | 'advance' | 'stop' }>,
) {
  const st = sim.state
  if (!Array.isArray(cmd.ids)) return
  const ids = new Set(cmd.ids.slice(0, CAP))
  const units = st.entities.filter((e) => e.p === p && !building(e.kind) && ids.has(e.id))
  if (!units.length) return
  const enemy = cmd.type === 'attack' ? sim.byId(cmd.target) : undefined
  if (cmd.type === 'attack' && (!enemy || !sim.isEnemy(p, enemy.p))) return
  let squad: SquadOrder | undefined
  if (cmd.type === 'move' || cmd.type === 'advance') {
    if (!inside(cmd.x, cmd.y) || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return
    // Bots may repeat an order every second. Keep the original slots even
    // after arrival, when the heading to the group's centre is unstable.
    const previous = sim.tasks.get(units[0].id)?.squad
    squad =
      previous &&
      previous.x === cmd.x &&
      previous.y === cmd.y &&
      previous.routes.size === units.length &&
      units.every((u) => sim.tasks.get(u.id)?.squad === previous)
        ? previous
        : { ...point(cmd), routes: formation(sim.paths, units, cmd) }
  }
  const flight: Entity[] = []
  units.forEach((e) => {
    const task = sim.tasks.get(e.id)!
    if (cmd.type === 'stop') {
      sim.tasks.set(e.id, { reload: task.reload, sequence: task.sequence })
      return
    }
    if (enemy && !validTarget(e.kind, enemy)) return
    const route = enemy ? sim.paths.route(defs[e.kind].layer, e, enemy) : squad?.routes.get(e.id)
    if (!route) return
    if (squad && task.squad === squad && task.dest === undefined && idx(e.x, e.y) === route.dest) return
    const target = enemy?.id
    if (
      task.site ||
      task.pending?.length ||
      route.dest !== task.dest ||
      target !== task.target ||
      task.moving !== (cmd.type === 'move')
    ) {
      sim.tasks.set(e.id, {
        ...route,
        squad,
        target,
        moving: cmd.type === 'move',
        reload: task.reload,
        sequence: task.sequence,
      })
      if (enemy && building(enemy.kind) && defs[e.kind].layer === 'air' && e.kind !== 'bombPlane')
        flight.push(e)
    } else task.squad = squad
  })
  if (enemy && flight.length) assignStations(sim, flight, enemy)
}

export function move(sim: Simulation, e: Entity, t: Task) {
  if (t.dest === undefined) return
  const { speed, layer } = defs[e.kind]
  const start = point(e)
  let remaining = speed / TICKS_PER_SECOND
  // Leave a bend as soon as we enter its tile. Two units being pushed apart
  // can otherwise keep fighting over the exact same centre indefinitely.
  if (t.next && idx(e.x, e.y) === idx(t.next.x, t.next.y)) t.next = undefined
  // Carry unused distance through any waypoints reached during this tick.
  while (remaining > 1e-9) {
    const cached = t.next
    t.next ??= sim.paths.next(layer, e, t.dest, t.via, t.station?.pos)
    const d = distance(e, t.next)
    const step = stepToward(e, t.next, d, remaining)
    // Separation may have pushed us off the previously checked segment.
    if (!sim.paths.clear(layer, e, step)) {
      t.next = undefined
      if (!cached) break
      continue
    }
    e.x = step.x
    e.y = step.y
    if (d > remaining) break
    t.next = undefined
    if (idx(e.x, e.y) === t.dest) {
      t.dest = undefined
      t.moving = false
      break
    }
    if (!d) break
    remaining -= d
  }
  if (distance(start, e) < 1e-9) return
  const bearing = Math.atan2(e.y - start.y, e.x - start.x)
  const rate = layer === 'air' ? 0.5 : layer === 'sea' ? 0.22 : e.kind === 'heavy' ? 0.27 : 0.36
  e.angle = turn(e.angle, bearing, rate)
  // An ordered target can be tracked while the chassis follows the path.
  const tracked = t.target ? sim.byId(t.target) : undefined
  const look = tracked ? Math.atan2(tracked.y - e.y, tracked.x - e.x) : e.angle
  e.aim = rotatingTop(e.kind) ? turn(e.aim, look, 0.52) : e.angle
}

function assignStations(sim: Simulation, flight: Entity[], target: Entity) {
  const occupied: Point[] = []
  for (const { station } of sim.tasks.values()) {
    if (station?.target === target.id && station.pos) occupied.push(station.pos)
  }
  for (const [unit, pos] of firingPositions(sim.map, flight, target, occupied)) {
    const task = sim.tasks.get(unit.id)!
    task.station = { target: target.id, pos }
    task.next = undefined
  }
}

export function positionAircraft(
  sim: Simulation,
  e: Entity,
  task: Task,
  objective?: Entity,
  engaged?: Entity,
) {
  if (!objective || !building(objective.kind)) {
    if (task.station) task.station = task.next = undefined
    return
  }
  // An advance order can encounter a building without an explicit attack order.
  if (task.station?.target !== objective.id) assignStations(sim, [e], objective)
  // Start shooting on entering range, then strafe into place while aiming.
  const pos = task.station?.pos
  if (engaged !== objective || !pos || !sim.paths.clear('air', e, pos)) return
  const step = stepToward(e, pos, distance(e, pos), defs[e.kind].speed / TICKS_PER_SECOND)
  e.x = step.x
  e.y = step.y
  task.next = undefined
}

export function separate(sim: Simulation) {
  // Local separation avoids stacking when a squad funnels over a bridge.
  const units = sim.state.entities.filter((u) => !building(u.kind))
  for (let i = 0; i < units.length; i++) {
    const a = units[i],
      layer = defs[a.kind].layer
    for (let k = 0; k < i; k++) {
      const b = units[k]
      if (Math.abs(a.x - b.x) > 1.05 || Math.abs(a.y - b.y) > 1.05 || defs[b.kind].layer !== layer)
        continue
      const d = distance(a, b)
      const spacing = 1.05 - (a.kind === 'builder' ? 0.26 : 0) - (b.kind === 'builder' ? 0.26 : 0)
      if (d >= spacing) continue
      const angle = d < 0.001 ? a.id : Math.atan2(a.y - b.y, a.x - b.x)
      const push = (u: Entity, dir: number) => {
        const step = (spacing - d) * dir * 0.28
        const x = u.x + Math.cos(angle) * step,
          y = u.y + Math.sin(angle) * step
        // A second worker joining at the edge must not push the first one out of range.
        const site = sim.tasks.get(u.id)?.site
        if (site && distance(u, site) <= BUILD_RANGE && distance({ x, y }, site) > BUILD_RANGE) return
        if (sim.paths.clear(layer, u, { x, y })) {
          u.x = x
          u.y = y
        }
      }
      push(a, 1)
      push(b, -1)
    }
  }
}
