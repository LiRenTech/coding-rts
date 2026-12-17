import { W, H, Tile, clamp, idx, inside, cell, distance, type Terrain, type Point } from './model'
import { tileDistances } from './distanceField'
import { neighbors } from './pathfinding'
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
function channels(
  tiles: Uint8Array,
  random: () => number,
  liquid: Tile.Water | Tile.Lava,
  clearance?: Float32Array,
) {
  return function trace(
    x: number,
    y: number,
    heading: number,
    width: number,
    length: number,
    forks: number,
  ) {
    let bend = 0,
      radius = width
    for (let step = 0; step < length; step++) {
      if (!inside(x, y) || (clearance && clearance[idx(x, y)] < 3)) break
      bend = bend * 0.966 + (random() - 0.5) * 0.32
      const angle = heading + bend
      radius += (width - radius) * 0.1 + (random() - 0.5) * width * 0.22
      const size = Math.max(
        0.86,
        liquid === Tile.Lava ? radius * (1 - 0.66 * (step / length) ** 2) : radius,
      )
      for (let row = Math.ceil(y - size); row <= y + size; row++)
        for (let col = Math.ceil(x - size); col <= x + size; col++)
          if (inside(col, row) && (row - y) ** 2 + (col - x) ** 2 <= size ** 2) {
            const index = idx(col, row)
            if (!clearance || clearance[index] >= 3) tiles[index] = liquid
          }
      if (forks && step > 12 && random() < 0.023) {
        const fork = angle + (random() < 0.5 ? -1 : 1) * (0.55 + random() * 0.9)
        trace(x, y, fork, width * 0.55, 28 + random() * 78, forks - 1)
      }
      x += Math.cos(angle) * 0.8
      y += Math.sin(angle) * 0.8
    }
  }
}

function rivers(tiles: Uint8Array, random: () => number) {
  const count = Math.max(0, Math.ceil((random() - 0.56) * 9))
  const breadth = random() ** 2
  const trace = channels(tiles, random, Tile.Water)
  for (let i = 0; i < count; i++) {
    const x = (0.14 + random() * 0.72) * W,
      y = (0.14 + random() * 0.72) * H
    const angle = random() * Math.PI,
      width = 1 + breadth * (3 + random() * 4)
    const forks = Math.floor((1 - breadth) * 2.6)
    for (const dir of [0, Math.PI]) trace(x, y, angle + dir, width, W * 2, forks)
  }
}

export function mountainRanges(tiles: Uint8Array) {
  const ranges = new Uint16Array(tiles.length)
  const seen = new Uint8Array(tiles.length)
  for (let start = 0; start < tiles.length; start++) {
    if (tiles[start] !== Tile.Rock || seen[start]) continue
    const range = [start]
    seen[start] = 1
    for (const index of range) {
      for (const next of neighbors(index)) {
        if (tiles[next] !== Tile.Rock || seen[next]) continue
        seen[next] = 1
        range.push(next)
      }
    }
    if (range.length < 180) continue
    for (const index of range) ranges[index] = start + 1
  }
  return ranges
}

function floodLava(
  tiles: Uint8Array,
  bed: Uint8Array,
  basins: Point[],
  ranges: Uint16Array,
  warp: ReturnType<typeof noise>,
) {
  const slope = tileDistances(tiles, (_, index) => !!ranges[index], 3)
  function cooledBank(index: number) {
    if (slope[index] >= 3) return false
    const col = index % W
    const face = index - (ranges[index - W] ? W : 2 * W)
    const outlet = col > 0 && col < W - 1 && ranges[face - 1] && ranges[face + 1]
    if (outlet && ranges[face] && ranges[face - W] && ranges[face - 2 * W]) return false
    return slope[index] < 2 + 0.7 * warp(col / 5, Math.floor(index / W) / 5 + 72)
  }
  const flood: number[] = []
  for (const site of basins) {
    let start = idx(site.x, site.y)
    while (cooledBank(start)) {
      const deeper = neighbors(start).find((next) => bed[next] && slope[next] > slope[start])
      if (deeper === undefined) break
      start = deeper
    }
    if (cooledBank(start)) continue
    bed[start] = Tile.Land
    flood.push(start)
  }
  for (const index of flood) {
    tiles[index] = Tile.Lava
    for (const next of neighbors(index)) {
      if (bed[next] !== Tile.Lava) continue
      bed[next] = Tile.Land
      if (!cooledBank(next)) flood.push(next)
    }
  }
}

export function volcanism({ tiles, seed, starts }: Terrain) {
  const random = stream(seed, 76)
  if (random() < 0.44) return
  const extent = random()
  const sea = extent > 0.79
  const count = sea ? 1 : 1 + Math.floor(random() * 3)
  const clearance = tileDistances(
    tiles,
    (tile, index) => {
      if (tile === Tile.Water) return true
      const pos = cell(index)
      return starts.some((start) => distance(pos, start) < 15)
    },
    40,
  )
  const ranges = mountainRanges(tiles)
  const warp = noise(seed + 2143)
  const flowSpace = clearance.map((space, index) => (ranges[index] ? 0 : space))
  const bed = new Uint8Array(tiles.length)
  const trace = channels(bed, random, Tile.Lava, flowSpace)
  const outflow = stream(seed, 715)
  const basins: Point[] = []
  for (let basin = 0; basin < count; basin++) {
    const foothillBias = basin === 0 ? 10 : random() > 0.8 ? 0 : random() * 10
    let best = 0
    let site: Point | undefined
    for (let attempt = 0; attempt < 180; attempt++) {
      const col = 12 + Math.floor(random() * (W - 24))
      const row = 17 + Math.floor(random() * (H - 29))
      const space = Math.min(clearance[idx(col, row)], clearance[idx(col, row - 8)] + 3)
      if (space < 10 || basins.some((other) => distance(other, { x: col, y: row }) < 42)) continue
      const foothill = !sea && ranges[idx(col, row - 5)] && ranges[idx(col, row - 8)]
      const score = Math.min(space, sea ? 40 : 20) + random() * 8 + (foothill ? foothillBias : 0)
      if (score > best && !ranges[idx(col, row)]) {
        best = score
        site = { x: col, y: row }
      }
    }
    if (!site) break
    basins.push(site)
    const radius = sea ? 37 + random() * 23 : 5 + random() * 8
    const stretch = 0.65 + random() * 0.42
    const wave = radius * 0.6
    const reach = Math.ceil(radius * 1.65)
    for (let row = Math.max(0, site.y - reach); row < H && row <= site.y + reach; row++)
      for (let col = Math.max(0, site.x - reach); col < W && col <= site.x + reach; col++) {
        const index = idx(col, row)
        if (flowSpace[index] < 3) continue
        const radial = Math.hypot(col - site.x, (row - site.y) / stretch)
        if (radial > radius * 1.65) continue
        const rim = 0.45 * warp(col / wave, row / wave) + 0.19 * warp(col / 5, row / 5 + 42)
        if (radial < radius * (1 + rim) && clearance[index] > 4 + 3 * warp(col / 7 + 43, row / 7))
          bed[index] = Tile.Lava
      }
    const direction = random() * Math.PI
    const width = 1.1 + random() * 1.7
    const spill = outflow() + extent * 0.4
    if (spill > 0.3) {
      const length = 28 + extent * 110
      trace(site.x, site.y, direction, width, length, extent > 0.32 ? 1 : 0)
      if (spill > 0.58) trace(site.x, site.y, direction + Math.PI, width, length, 1)
    }
  }
  floodLava(tiles, bed, basins, ranges, warp)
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
