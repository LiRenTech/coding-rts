import type { Layer } from './catalog'
import { W, H, idx, cell, clamp, distance, canEnter, type Terrain, type Point } from './model'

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

// Shared reverse BFS fields for squads heading to the same destination.
export class Paths {
  private cache = new Map<string, Int16Array>()
  constructor(private map: Terrain) {}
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
  // For a sea unit ordered inland (or the reverse), find the nearest reachable tile.
  destination(layer: Layer, from: Point, to: Point) {
    const a = idx(from.x, from.y),
      b = idx(clamp(to.x, 0, W - 1), clamp(to.y, 0, H - 1))
    if (canEnter(layer, this.map.tiles[b]) && this.field(layer, b)[a] >= 0) return b
    const reach = this.field(layer, a)
    let best = a,
      dist = Infinity
    for (let j = 0; j < reach.length; j++)
      if (reach[j] >= 0) {
        const d = distance(cell(j), to)
        if (d < dist) {
          best = j
          dist = d
        }
      }
    return best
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
        if ((x - cx) ** 2 + (y - cy) ** 2 > radius ** 2 || reach[i] < 0) continue
        if (best === null || reach[i] < reach[best]) best = i
      }
    }
    return best
  }
  next(layer: Layer, pos: Point, dest: number) {
    const field = this.field(layer, dest),
      i = idx(pos.x, pos.y)
    let next = i
    const near = neighbors(i)
    for (const j of near) if (field[j] >= 0 && field[j] < field[next]) next = j
    // Diagonal shortcuts only where both adjacent cells are open.
    for (const dx of [-1, 1])
      for (const dy of [-W, W]) {
        if (!near.includes(i + dx) || !near.includes(i + dy) || field[i + dx] < 0 || field[i + dy] < 0)
          continue
        const j = i + dx + dy
        if (field[j] >= 0 && field[j] < field[next]) next = j
      }
    return cell(next)
  }
}
