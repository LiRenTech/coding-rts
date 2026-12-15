import { W, H, idx, Tile, type Terrain, type Point } from './model'
import { Paths, neighbors } from './pathfinding'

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
// Keep terrain noise and spawns in mainland coordinates, so widening the sea
// does not shrink the plains or move the river relative to the bases.
const mainlandWidth = 192,
  mainlandHeight = 144
const west = (W - mainlandWidth) / 2,
  north = (H - mainlandHeight) / 2
export const SEA_LANE = 10

function coastDistance(x: number, y: number) {
  const dx = Math.min(x, mainlandWidth - 1 - x)
  const dy = Math.min(y, mainlandHeight - 1 - y)
  const radius = 21
  if (dx >= radius || dy >= radius) return Math.min(dx, dy)
  return radius - Math.hypot(radius - dx, radius - dy)
}

// Every base has a wide landing area and a nearby shore. A cove reaches in
// from the closest map edge without interrupting the main navigation channel.
function startingPoints(count: number, random: () => number): Point[] {
  const spots = [
    [37, 23],
    [154, 120],
    [154, 23],
    [37, 120],
  ]
  if (count === 3) spots.splice(1, 2, [154, 23], [87, 120])
  if (count === 5) spots.push([22, 72])
  if (count >= 6) spots.push([92, 22], [99, 121], [22, 72], [169, 72])
  return spots
    .slice(0, count)
    .map(([x, y]) => ({ x: x + Math.floor(random() * 7) - 2.5, y: y + Math.floor(random() * 5) - 1.5 }))
}
export function generate(seed: number, count: number): Terrain {
  const r = rng(seed),
    n = noise(seed + 763),
    bases = startingPoints(count, r)
  const tiles = new Uint8Array(W * H).fill(Tile.Water)
  const phase = r() * Math.PI * 2
  const river = (y: number) =>
    W / 2 + Math.sin(phase + y * 0.055) * 12 + Math.sin(phase + y * 0.12) * 3.2 + n(y / 14, 80) * 3.5
  const coves = bases.map(({ x, y }) => {
    const side = Math.min(x, mainlandWidth - x) < Math.min(y, mainlandHeight - y)
    return {
      x: side ? (x < mainlandWidth / 2 ? 0 : mainlandWidth) : x,
      y: side ? y : y < mainlandHeight / 2 ? 0 : mainlandHeight,
      rx: side ? Math.min(x, mainlandWidth - x) - 12 : 7,
      ry: side ? 7 : Math.min(y, mainlandHeight - y) - 12,
    }
  })
  // The uninterrupted outer lane is water even at the largest headlands.
  for (let row = SEA_LANE; row < H - SEA_LANE; row++) {
    const y = row - north,
      axis = river(y)
    for (let col = SEA_LANE; col < W - SEA_LANE; col++) {
      const x = col - west,
        i = row * W + col
      tiles[i] = Tile.Land
      let near = Infinity
      for (const s of bases) near = Math.min(near, (x + 0.5 - s.x) ** 2 + (y + 0.5 - s.y) ** 2)
      if (near < (10.7 + n(x / 4, y / 4)) ** 2) continue
      const warp = n(x / 11 + 52, y / 11) * 3 + n(x / 4, y / 4) * 1.3 + n(x / 2 + 52, y / 2) * 0.4
      const shore = coastDistance(x, y) - 1.2 + warp + 3.5 * n(x / 24, y / 24 + 31)
      let cove = false
      for (const b of coves) {
        if (((x - b.x) / b.rx) ** 2 + ((y - b.y) / b.ry) ** 2 < 1 + warp * 0.11) {
          cove = true
          break
        }
      }
      const width =
        3.3 + 1.7 * n(y / 15, 20) + 0.55 * n(x / 3, y / 3) + 3.8 * Math.max(0, n(x / 12, y / 12 + 13))
      const channel = Math.abs(col - axis) - width
      const pond = n(x / 16 + 33, y / 15 + 47) + n(x / 6 + 6, y / 6) * 0.27
      if (shore < 0 || cove || channel < 0 || pond < -0.87) {
        tiles[i] = Tile.Water
        continue
      }
      const hill = n(x / 13, y / 10) * 0.72 + n(x / 5, y / 5) * 0.24 + n(x / 2, y / 2) * 0.12
      if (near > 15 ** 2 && hill > 0.52 && shore > 1.5 && channel > 2) tiles[i] = Tile.Rock
    }
  }
  // Place a two-lane crossing on a narrow stretch of each quarter of the river.
  for (const y0 of [21, 54, 88, 122]) {
    let best = Infinity,
      crossing = 0
    for (let y = y0 + north - 7; y <= y0 + north + 7; y++) {
      const x = Math.round(river(y - north))
      if (tiles[y * W + x] !== Tile.Water || tiles[(y + 1) * W + x] !== Tile.Water) continue
      let l = x,
        h = x
      while (l > 0 && tiles[y * W + l] === Tile.Water) l--
      while (h < W - 1 && tiles[y * W + h] === Tile.Water) h++
      const score = h - l + Math.abs(y - north - y0) * 0.4
      if (score < best) {
        best = score
        crossing = y
      }
    }
    if (!crossing) continue
    for (const y of [crossing, crossing + 1]) {
      const x = Math.round(river(crossing - north))
      for (const dir of [-1, 1])
        for (let j = dir === 1 ? 1 : 0; j < 23; j++) {
          const i = idx(x + dir * j, y)
          if (tiles[i] !== Tile.Water) {
            tiles[i] = Tile.Land
            break
          }
          tiles[i] = Tile.Bridge
        }
    }
  }
  const starts = bases.map(({ x, y }) => ({ x: x + west, y: y + north }))
  const map = { tiles, starts, seed }
  // A single flood fill handles the normal case. For an isolated spawn, carve
  // the shortest connector to the already reachable region, then recheck.
  const origin = idx(starts[0].x, starts[0].y)
  let land = new Paths(map).field('land', origin)
  for (const start of starts.slice(1)) {
    const src = idx(start.x, start.y)
    if (land[src] >= 0) continue
    const parent = new Int32Array(W * H).fill(-1),
      queue = [src]
    parent[src] = src
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head]
      if (land[i] >= 0) {
        for (let j = i; j !== src; j = parent[j]) {
          if (tiles[j] === Tile.Water) tiles[j] = Tile.Bridge
          if (tiles[j] === Tile.Rock) tiles[j] = Tile.Land
        }
        break
      }
      for (const j of neighbors(i))
        if (parent[j] < 0) {
          parent[j] = i
          queue.push(j)
        }
    }
    land = new Paths(map).field('land', origin)
  }
  return map
}
