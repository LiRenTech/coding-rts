import type { Layer } from './catalog'
import { W, H, idx, cell, clamp, distance, inside, canEnter, type Terrain, type Point } from './model'

// Placement previews and simulation orders reuse fields on the same immutable terrain.
const byMap = new WeakMap<Terrain, Paths>()
export function pathsFor(map: Terrain) {
  let paths = byMap.get(map)
  if (!paths) {
    paths = new Paths(map)
    byMap.set(map, paths)
  }
  return paths
}

export function neighbors(i: number) {
  const a: number[] = []
  if (i >= W) a.push(i - W)
  if (i % W < W - 1) a.push(i + 1)
  if (i < W * (H - 1)) a.push(i + W)
  if (i % W) a.push(i - 1)
  return a
}

export type Route = { dest: number; via?: number }
type Formation = { centre: number; taken: Set<number> }

// Shared reverse BFS fields for squads heading to the same destination.
export class Paths {
  private cache = new Map<string, Int16Array>()
  constructor(private map: Terrain) {}
  // Trace the actual segment, including both side cells at a grid corner.
  // Rounding to tile centres here would miss thin slivers of impassable terrain.
  clear(layer: Layer, from: Point, to: Point) {
    if (!inside(from.x, from.y) || !inside(to.x, to.y)) return false
    const dx = to.x - from.x,
      dy = to.y - from.y
    const sx = Math.sign(dx),
      sy = Math.sign(dy)
    const endX = Math.floor(to.x),
      endY = Math.floor(to.y)
    let x = Math.floor(from.x),
      y = Math.floor(from.y)
    const stepX = Math.abs(1 / dx),
      stepY = Math.abs(1 / dy)
    let tx = dx ? (sx > 0 ? x + 1 - from.x : from.x - x) * stepX : Infinity
    let ty = dy ? (sy > 0 ? y + 1 - from.y : from.y - y) * stepY : Infinity
    while (x !== endX || y !== endY) {
      if (x !== endX && y !== endY && Math.abs(tx - ty) < 1e-10) {
        if (
          !canEnter(layer, this.map.tiles[y * W + x + sx]) ||
          !canEnter(layer, this.map.tiles[(y + sy) * W + x])
        )
          return false
        x += sx
        y += sy
        tx += stepX
        ty += stepY
      } else if (y === endY || (x !== endX && tx < ty)) {
        x += sx
        tx += stepX
      } else {
        y += sy
        ty += stepY
      }
      if (!canEnter(layer, this.map.tiles[y * W + x])) return false
    }
    return true
  }
  field(layer: Layer, dest: number) {
    const key = layer + dest
    let field = this.cache.get(key)
    if (field) return field
    field = new Int16Array(W * H).fill(-1)
    const q = new Int32Array(W * H)
    let start = 0,
      end = 0
    q[end++] = dest
    field[dest] = 0
    while (start < end) {
      const i = q[start++]
      for (const delta of [-W, 1, W, -1]) {
        const j = i + delta
        if ((delta === 1 && i % W === W - 1) || (delta === -1 && i % W === 0)) continue
        if (field[j] !== -1 || !canEnter(layer, this.map.tiles[j])) continue
        field[j] = field[i] + 1
        q[end++] = j
      }
    }
    if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(key, field)
    return field
  }
  destination(layer: Layer, from: Point, to: Point) {
    return this.route(layer, from, to).dest
  }
  route(layer: Layer, from: Point, to: Point, group?: Formation): Route {
    const centre = group?.centre
    const a = idx(from.x, from.y)
    const dest = idx(clamp(to.x, 0, W - 1), clamp(to.y, 0, H - 1))
    if (!group?.taken.has(dest) && canEnter(layer, this.map.tiles[dest])) {
      if (this.clear(layer, from, cell(dest))) return { dest }
      // A squad can share one field until its individual slots come into view.
      // Only use the centre if it also connects directly to the assigned slot.
      if (
        centre !== undefined &&
        centre !== dest &&
        this.clear(layer, cell(dest), cell(centre)) &&
        this.field(layer, centre)[a] >= 0
      )
        return { dest, via: centre }
      if (this.field(layer, dest)[a] >= 0) return { dest }
    }
    // Shorelines and map edges can collapse several slots onto the same tile.
    // Pick the nearest free tile in the unit's connected region.
    const reach = this.field(layer, a)
    let best = a,
      dist = Infinity
    for (let j = 0; j < reach.length; j++)
      if (reach[j] >= 0) {
        const d = ((j % W) + 0.5 - to.x) ** 2 + (Math.floor(j / W) + 0.5 - to.y) ** 2
        if (d < dist && !group?.taken.has(j)) {
          best = j
          dist = d
        }
      }
    return { dest: best }
  }
  // The shortest trip ends at any reachable cell in range, even across a shoreline.
  withinRange(layer: Layer, from: Point, site: Point, radius: number) {
    if (distance(from, site) <= radius) return undefined
    const reach = this.field(layer, idx(from.x, from.y))
    let best: number | null = null
    const cx = Math.floor(site.x),
      cy = Math.floor(site.y)
    for (let y = Math.max(0, cy - radius); y <= Math.min(H - 1, cy + radius); y++) {
      for (let x = Math.max(0, cx - radius); x <= Math.min(W - 1, cx + radius); x++) {
        const i = idx(x, y)
        if ((x + 0.5 - site.x) ** 2 + (y + 0.5 - site.y) ** 2 > radius ** 2 || reach[i] < 0) continue
        if (best === null || reach[i] < reach[best]) best = i
      }
    }
    return best
  }
  next(layer: Layer, pos: Point, dest: number, via = dest, station?: Point) {
    if (station && this.clear(layer, pos, station)) return station
    const goal = cell(dest)
    if (this.clear(layer, pos, goal)) return goal
    // Follow the shared field around obstacles, skipping visible intermediate centres.
    const field = this.field(layer, via)
    const start = idx(pos.x, pos.y)
    let i = start
    for (let n = 0; n < 12 && i !== via; n++) {
      const next = this.downhill(field, i, goal)
      if (next === i || !this.clear(layer, pos, cell(next))) break
      i = next
    }
    const bend = cell(i)
    // Carry the aircraft's lateral offset through open stretches of a shared
    // route. Narrow passes override formation, and every detour must go downhill.
    if (layer === 'air' && (station || via !== dest) && field[start] - field[i] >= 10) {
      const slot = station ?? goal,
        centre = cell(via)
      const length = distance(pos, bend)
      const nx = (pos.y - bend.y) / length,
        ny = (bend.x - pos.x) / length
      const side = clamp((slot.x - centre.x) * nx + (slot.y - centre.y) * ny, -2, 2)
      const lane = { x: bend.x + nx * side, y: bend.y + ny * side }
      if (
        this.clear(layer, pos, lane) &&
        field[idx(lane.x, lane.y)] < field[start] &&
        this.clear(layer, lane, bend)
      )
        return lane
    }
    return bend
  }
  private downhill(field: Int16Array, i: number, goal: Point) {
    let next = i
    const near = neighbors(i)
    const consider = (j: number) => {
      if (field[j] < 0 || field[j] >= field[i]) return
      if (
        field[j] < field[next] ||
        (field[j] === field[next] && distance(cell(j), goal) < distance(cell(next), goal))
      )
        next = j
    }
    for (const j of near) consider(j)
    // Diagonal shortcuts only where both adjacent cells are open.
    for (const dx of [-1, 1])
      for (const dy of [-W, W]) {
        if (!near.includes(i + dx) || !near.includes(i + dy) || field[i + dx] < 0 || field[i + dy] < 0)
          continue
        consider(i + dx + dy)
      }
    return next
  }
}
