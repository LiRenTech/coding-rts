import {
  W,
  H,
  idx,
  cell,
  clamp,
  Tile,
  distance,
  canEnter,
  type Layer,
  type Terrain,
  type Point,
} from './model'

export function rng(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
export function noise(seed: number) {
  const r = rng(seed),
    grid = Float32Array.from({ length: 65536 }, () => r() * 2 - 1)
  const value = (x: number, y: number) => grid[(y & 255) * 256 + (x & 255)]
  const mix = (a: number, b: number, t: number) => a + (b - a) * t * t * (3 - 2 * t)
  return (x: number, y: number) => {
    const i = Math.floor(x),
      j = Math.floor(y)
    return mix(
      mix(value(i, j), value(i + 1, j), x - i),
      mix(value(i, j + 1), value(i + 1, j + 1), x - i),
      y - j,
    )
  }
}
function startingPoints(n: number, r: () => number): Point[] {
  const corners = [
    [13, 12],
    [50, 35],
    [50, 12],
    [13, 35],
  ]
  let spots = corners
  if (n === 3)
    spots = [
      [12, 15],
      [49, 13],
      [32, 36],
    ]
  if (n === 5)
    spots = [
      [11, 11],
      [50, 35],
      [50, 11],
      [12, 35],
      [31, 23],
    ]
  if (n >= 6)
    spots = [
      [11, 10],
      [52, 37],
      [52, 10],
      [11, 37],
      [31, 9],
      [32, 38],
      [9, 24],
      [54, 23],
    ]
  return spots
    .slice(0, n)
    .map(([x, y]) => ({ x: x + Math.floor(r() * 3) - 0.5, y: y + Math.floor(r() * 3) - 0.5 }))
}

// The two banks follow a warped channel. High-frequency noise only perturbs the edges.
export function generate(seed: number, count: number): Terrain {
  const r = rng(seed),
    n = noise(seed + 763),
    starts = startingPoints(count, r)
  const tiles = new Uint8Array(W * H)
  const phase = r() * 6.28,
    bend = 4 + 3 * r(),
    direction = r() < 0.5 ? 1 : -1
  const river = (y: number) =>
    32 +
    direction * (Math.sin(y * 0.17 + phase) * bend + Math.sin(y * 0.35 + phase) * 1.8 + (y - 24) * 0.17)
  const heights = new Float32Array(W * H)
  for (let i = 0; i < tiles.length; i++) {
    const pos = cell(i),
      { x, y } = pos
    const d = Math.min(...starts.map((s) => distance(s, pos)))
    const edge = Math.min(x, W - x, y, H - y)
    const hill = n(x / 7, y / 6) * 0.7 + n(x / 3, y / 3) * 0.28 + n(x * 0.77, y * 0.77) * 0.15
    const coast = edge - 2.8 + 5 * n(x / 10 + 52, y / 10) + 2.8 * n(x / 4 + 1, y / 4) + 0.65 * n(x, y)
    const channel =
      Math.abs(x - river(y)) -
      (2.25 + 1.8 * n(y / 9, 20) + 0.75 * n(x / 2, y / 2) + 2.7 * Math.max(0, n(x / 8, y / 7 + 13)))
    const lake = 4.5 + 8 * n(x / 10 + 33, y / 10 + 47) + 2 * n(x / 4, y / 4)
    heights[i] = Math.min(coast, channel, lake)
    if (d < 5.6 || (d < 7.8 && d < 6.7 + n(x * 0.4, y * 0.4))) continue
    if (heights[i] < 0) tiles[i] = Tile.Water
    else if (hill > 0.34 && heights[i] > 0.85) tiles[i] = Tile.Rock
  }
  // Crossings keep naval routes open underneath. Add a beach on either bank.
  for (const y of [10 + Math.floor(r() * 5), 31 + Math.floor(r() * 6)]) {
    const x = Math.floor(river(y))
    for (const dir of [-1, 1]) {
      for (let j = 0; j < 11; j++) {
        const i = idx(x + j * dir, y)
        if (tiles[i] !== Tile.Water && j > 0) {
          tiles[i] = Tile.Land
          break
        }
        tiles[i] = Tile.Bridge
      }
    }
  }
  // A least-cost route connects isolated starts while preserving rivers and ridges.
  for (let s = 1; s < count; s++) {
    const a = idx(starts[0].x, starts[0].y),
      b = idx(starts[s].x, starts[s].y)
    const costs = new Float32Array(W * H).fill(Infinity),
      prev = new Int32Array(W * H).fill(-1)
    const open = [a]
    costs[a] = 0
    while (open.length) {
      let best = 0
      for (let k = 1; k < open.length; k++) if (costs[open[k]] < costs[open[best]]) best = k
      const i = open[best]
      open[best] = open[open.length - 1]
      open.pop()
      if (i === b) break
      for (const j of neighbors(i)) {
        const c = costs[i] + (tiles[j] === Tile.Water ? 45 : tiles[j] === Tile.Rock ? 20 : 1)
        if (c >= costs[j]) continue
        if (!Number.isFinite(costs[j])) open.push(j)
        costs[j] = c
        prev[j] = i
      }
    }
    for (let j = b; j !== a; j = prev[j]) {
      if (tiles[j] === Tile.Rock) tiles[j] = Tile.Land
      if (tiles[j] === Tile.Water) tiles[j] = Tile.Bridge
    }
  }
  return { tiles, starts, seed }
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
    const q = new Int16Array(W * H)
    let start = 0,
      end = 0
    q[end++] = dest
    field[dest] = 0
    while (start < end) {
      const i = q[start++]
      for (const j of neighbors(i)) {
        if (field[j] !== -1 || !canEnter(layer, this.map.tiles[j])) continue
        field[j] = field[i] + 1
        q[end++] = j
      }
    }
    if (this.cache.size >= 96) this.cache.delete(this.cache.keys().next().value!)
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
