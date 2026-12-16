import { W, H, Tile, clamp, idx, inside } from './model'
import { noise, stream } from './random'

const turn = 2 * Math.PI
export const SEA_LANE = 10

// Distance between the two closest cell sites vanishes along a network of
// intersecting ridges. Distort the coordinates before sampling to bend the walls.
function faultField(random: () => number) {
  const sites = Float32Array.from({ length: 2 * 64 * 64 }, () => 0.12 + 0.76 * random())
  return (u: number, v: number) => {
    let first = Infinity,
      second = Infinity
    for (let y = Math.floor(v) - 1; y <= Math.floor(v) + 1; y++)
      for (let x = Math.floor(u) - 1; x <= Math.floor(u) + 1; x++) {
        const i = ((x & 63) + (y & 63) * 64) * 2
        const d = (x + sites[i] - u) ** 2 + (y + sites[i + 1] - v) ** 2
        if (d < first) {
          second = first
          first = d
        } else if (d < second) second = d
      }
    return Math.sqrt(second) - Math.sqrt(first)
  }
}

// Raise or sink lobed formations. A submerged centre turns an island into
// an atoll, and the same operation with reversed polarity makes a crater lake.
function lobes(height: Float32Array, level: number, random: () => number) {
  const count = Math.max(0, Math.ceil((random() - 0.69) * 25))
  const sign = level > -0.12 ? 1 : -1
  const hollow = random() ** 2 * 0.9 - 0.22
  for (let k = 0; k < count; k++) {
    const radius = 12 + random() * 20,
      extent = radius * 1.65
    const cx = (0.1 + random() * 0.8) * W,
      cy = (0.1 + random() * 0.8) * H
    const arms = 3 + Math.floor(random() * 7),
      phase = random() * turn
    const depth = 0.12 + random() * 0.41,
      twist = (random() - 0.5) * 4
    for (let y = Math.max(0, Math.floor(cy - extent)); y <= cy + extent && y < H; y++)
      for (let x = Math.max(0, Math.floor(cx - extent)); x <= cx + extent && x < W; x++) {
        const i = idx(x, y)
        const d = Math.hypot(x - cx, y - cy) / radius
        const angle = Math.atan2(y - cy, x - cx)
        const rim = 1 + depth * Math.cos(arms * angle + phase + d * twist)
        const uplift = Math.min(rim - d, d - hollow) + 0.12 * height[i]
        if (sign * (height[i] - level) < uplift) height[i] = level + sign * uplift
      }
  }
}

// Trace both directions from a point inside the map. Small channels branch
// repeatedly, while wide channels meander independently across the whole map.
function rivers(tiles: Uint8Array, random: () => number) {
  const count = Math.max(0, Math.ceil((random() - 0.56) * 9))
  const breadth = random() ** 2
  function trace(x: number, y: number, heading: number, width: number, length: number, forks: number) {
    let bend = 0,
      radius = width
    for (let step = 0; step < length; step++) {
      if (!inside(x, y)) break
      bend = bend * 0.966 + (random() - 0.5) * 0.32
      const angle = heading + bend
      radius += (width - radius) * 0.1 + (random() - 0.5) * width * 0.22
      const size = Math.max(0.86, radius)
      for (let row = Math.ceil(y - size); row <= y + size; row++)
        for (let col = Math.ceil(x - size); col <= x + size; col++)
          if (inside(col, row) && (row - y) ** 2 + (col - x) ** 2 <= size ** 2)
            tiles[idx(col, row)] = Tile.Water
      if (forks && step > 12 && random() < 0.023) {
        const fork = angle + (random() < 0.5 ? -1 : 1) * (0.55 + random() * 0.9)
        trace(x, y, fork, width * 0.55, 28 + random() * 78, forks - 1)
      }
      x += Math.cos(angle) * 0.8
      y += Math.sin(angle) * 0.8
    }
  }
  for (let i = 0; i < count; i++) {
    const x = (0.14 + random() * 0.72) * W,
      y = (0.14 + random() * 0.72) * H
    const angle = random() * Math.PI,
      width = 1 + breadth * (3 + random() * 4)
    const forks = Math.floor((1 - breadth) * 2.6)
    for (const dir of [0, Math.PI]) trace(x, y, angle + dir, width, W * 2, forks)
  }
}

export function landforms(seed: number) {
  const r = stream(seed, 104),
    n = noise(seed + 763)
  // Sea level can fall below even the deepest valley. Only seagoing maps
  // taper into an ocean at the boundary.
  const level = -1.46 + Math.max(0, r() - 0.34) * 2.85
  const ocean = (r() < 0.26 && level > -1.25) || level > -0.12
  const scale = 10 + 52 * r() ** 1.5,
    stretch = 1 + r() ** 2 * 2.6
  const angle = r() * Math.PI,
    cos = Math.cos(angle),
    sin = Math.sin(angle)
  const warp = 3 + r() * 15,
    roughness = 0.15 + r() * 0.38
  // A second, shorter wavelength keeps scattered islets even when the
  // continental shelf is entirely submerged.
  const shoals = 7 + r() * 6
  const mountains = stream(seed, 15)
  const walls = clamp(mountains() * 1.8 - 0.4, 0, 1),
    spacing = 11 + mountains() * 21
  const threshold = -0.08 + 1.48 * mountains() ** 1.4
  const fault = faultField(mountains)
  const height = new Float32Array(W * H),
    tiles = new Uint8Array(W * H)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = idx(x, y)
      const a = x + warp * n(x / 31, y / 31) + 3 * n(x / 9, y / 9)
      const b = y + warp * n(x / 31 + 28, y / 31) + 3 * n(x / 9 + 28, y / 9)
      const u = a * cos - b * sin,
        v = a * sin + b * cos
      const detail = n(a / 9 + 71, b / 9) + 0.38 * n(x / 3, y / 3 + 53)
      height[i] = n(u / scale + 12, v / (scale * stretch) + 19) + roughness * detail
      if (level > -0.12) {
        const reef = n(a / shoals + 47, b / shoals + 64) + 0.3 * detail
        height[i] = Math.max(height[i], level + reef - 0.56)
      }
      const mass = n(u / spacing + 83, v / (spacing * 0.65)) + 0.26 * detail
      const ridge = walls ? 0.84 - 3.4 * fault(u / spacing, v / spacing) : 0
      const rock = mass + (ridge - mass) * walls + 0.19 * n(x / 5, y / 5 + 19)
      // Erosion cuts irregular saddles through otherwise closed mountain cells.
      const erosion = Math.max(0, n(a / 9 + 90, b / 9 + 25) - 0.18)
      if (rock - erosion * (0.4 + 2.8 * walls) > threshold) tiles[i] = Tile.Rock
    }
  lobes(height, level, stream(seed, 2))
  rivers(tiles, stream(seed, 38))
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = idx(x, y)
      if (height[i] < level) tiles[i] = Tile.Water
      if (!ocean) continue
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y)
      const surf = 9 + n(x / 30, y / 30 + 73) * 10 + n(x / 8, y / 8 + 73) * 4
      if (edge < SEA_LANE + Math.max(0, surf)) tiles[i] = Tile.Water
    }
  return { tiles, ocean }
}
