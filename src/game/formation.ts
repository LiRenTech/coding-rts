import { defs, type Layer } from './catalog'
import type { Paths, Route } from './pathfinding'
import { canEnter, distance, idx, inside, type Entity, type Point, type Terrain } from './model'

// Match columns to the squad's current left-to-right order so units don't
// cross through the middle to take positions assigned by production order.
export function formation(paths: Paths, units: Entity[], goal: Point) {
  const routes = new Map<number, Route>()
  const groups = new Map<Layer, Entity[]>()
  for (const unit of units) {
    const layer = defs[unit.kind].layer
    if (!groups.has(layer)) groups.set(layer, [])
    groups.get(layer)!.push(unit)
  }
  for (const [layer, group] of groups) {
    const slots = { centre: idx(goal.x, goal.y), taken: new Set<number>() }
    const n = group.length
    const dx = goal.x - group.reduce((sum, u) => sum + u.x, 0) / n
    const dy = goal.y - group.reduce((sum, u) => sum + u.y, 0) / n
    const angle = Math.atan2(dy, dx)
    const x = Math.cos(angle),
      y = Math.sin(angle)
    const across = (u: Entity) => u.y * x - u.x * y
    const along = (u: Entity) => u.x * x + u.y * y
    group.sort((a, b) => across(a) - across(b))
    const columns = Math.min(n, Math.ceil(Math.sqrt(n * (layer === 'air' ? 2 : 1))))
    const spacing = layer === 'air' ? 1.8 : 1.5
    for (let c = 0; c < columns; c++) {
      const column = group.slice(Math.round((c * n) / columns), Math.round(((c + 1) * n) / columns))
      column.sort((a, b) => along(a) - along(b))
      const side = (c - (columns - 1) / 2) * spacing
      column.forEach((unit, row) => {
        const depth = (row - (column.length - 1) / 2) * spacing
        const position = {
          x: goal.x + depth * x - side * y,
          y: goal.y + depth * y + side * x,
        }
        const route = paths.route(layer, unit, position, slots)
        routes.set(unit.id, route)
        slots.taken.add(route.dest)
      })
    }
  }
  return routes
}

// Reserve a spot on the near side of a building. Later waves fill the flanks
// and then a second rank, without sending aircraft over the target to get there.
function firingPosition(map: Terrain, unit: Entity, target: Entity, occupied: Point[]) {
  const bearing = Math.atan2(unit.y - target.y, unit.x - target.x)
  const spacing = 1.6
  for (let radius = defs[unit.kind].range + 0.5; radius >= 3; radius -= spacing) {
    const step = spacing / radius
    for (let i = 0; Math.ceil(i / 2) * step <= Math.PI * 0.45; i++) {
      const angle = bearing + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * step
      const pos = { x: target.x + Math.cos(angle) * radius, y: target.y + Math.sin(angle) * radius }
      if (
        inside(pos.x, pos.y) &&
        canEnter('air', map.tiles[idx(pos.x, pos.y)]) &&
        occupied.every((other) => distance(pos, other) >= 1.4)
      )
        return pos
    }
  }
}

export function firingPositions(map: Terrain, flight: Entity[], target: Entity, occupied: Point[]) {
  const positions = new Map<Entity, Point | undefined>()
  for (const unit of flight) {
    let pos = firingPosition(map, unit, target, occupied)
    if (pos) {
      occupied.push(pos)
      // Exchange crossed routes within the new wave, leaving earlier waves in
      // place. A negative dot product means the swap reduces total squared travel.
      for (const [other, q] of positions) {
        if (!q || other.kind !== unit.kind) continue
        if ((unit.x - other.x) * (pos.x - q.x) + (unit.y - other.y) * (pos.y - q.y) < 0) {
          positions.set(other, pos)
          pos = q
        }
      }
    }
    positions.set(unit, pos)
  }
  return positions
}
