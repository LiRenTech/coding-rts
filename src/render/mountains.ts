import { clamp, distance, H, idx, Tile, W, type Point, type Terrain } from '../game/model'
import { tileDistances } from '../game/distanceField'
import { mountainRanges } from '../game/landforms'
import { noise, stream } from '../game/random'
import { terrainColor } from './biomes'
import { SHADOW } from './lighting'

export enum Surface {
  Water,
  Land,
  Shadow, // Values up to Rock - 1 encode increasingly dark ground shadows.
  Rock = 0x10,
  Foothill = 0x20,
}

const shadowInk = terrainColor(SHADOW.color.slice(1))
const shadowLevels = Surface.Rock - Surface.Shadow

const stone = [
  '10232b',
  '233438',
  '374644',
  '4b5a53',
  '626c60',
  '7b8170',
  '979881',
  'afae94',
  'c7c4a6',
  'dcd8bb',
  'f4f1d4',
].map(terrainColor)

const projection = 0.8
type Sample = ReturnType<typeof noise>

function rockHeight(sample: Sample, col: number, row: number, inside: number) {
  const chip = sample(col * 2.7 - row * 0.9, row * 2.2 + col * 0.9)
  const depth = inside + 0.12 * chip
  if (depth <= 0) return depth
  const mass = sample(col / 10, row / 10)
  const spur = sample((col - row * 0.48) / 2.9, (row + col * 0.48) / 3.1)
  const fold = sample((col + 0.5 * row) / 6 + 44, (row - 0.6 * col) / 4.2 + 0.52 * mass)
  const crag = sample(col * 1.3 + row * 0.32, row * 0.7 - col * 0.32)
  const ridge = 1 - Math.abs(fold + 0.15 * spur + 0.05 * crag)
  const relief =
    1.72 +
    0.52 * mass +
    2.9 * ridge ** 2 -
    1.1 * Math.abs(spur + 0.09 * crag) -
    0.31 * Math.abs(crag) +
    0.049 * chip
  return (depth / (depth + 2.1)) * Math.max(0.45, relief)
}

type Source = Point & { lava: boolean; summit: number; lip: number; radius: number }
export type Cascade = Source & { channel: number[] }

function slopeChannel(fall: Source, depth: Float32Array, sample: Sample) {
  if (!fall.lava) return []
  const channel = [0]
  for (let row = fall.summit + 1; row < fall.y; row++) {
    const level = (col: number) => rockHeight(sample, col, row, depth[idx(col, row)] - 0.5)
    const slope = level(fall.x - 1) - level(fall.x + 1)
    channel.push(clamp(slope * 0.75, -1, 1))
  }
  channel.push(0)
  return channel
}

export function findCascades(
  { tiles, seed, bridgeAxis }: Terrain,
  depth: Float32Array,
  sample = noise(seed + 892),
): Cascade[] {
  const random = stream(seed, 213)
  const ranges = tiles.includes(Tile.Lava) ? mountainRanges(tiles) : undefined
  const candidates: (Source & { score: number; range: number })[] = []
  for (let index = W * 3; index < tiles.length - W; index++) {
    const liquid = tiles[index]
    if (liquid !== Tile.Lava && liquid !== Tile.Water) continue
    const col = index % W
    if (col < 2 || col >= W - 2 || tiles[index - W] !== Tile.Rock) continue
    if (tiles[index - 1] !== liquid || tiles[index + 1] !== liquid || tiles[index + W] !== liquid)
      continue
    if (
      [-1, 0, 1].some((offset) => bridgeAxis.has(index + offset) || bridgeAxis.has(index + offset - W))
    )
      continue
    const lava = liquid === Tile.Lava
    const range = lava && ranges ? ranges[index - W] : 0
    if (lava && !range) continue
    const row = Math.floor(index / W)
    let drop = 0
    let mass = 0
    let height = 0
    let score = 0
    for (let step = 1; step <= (lava ? 10 : 4); step++) {
      const above = index - step * W
      if (!depth[above] || col < step || W - col <= step) break
      if (lava && (!depth[above - 1] || !depth[above + 1])) break
      if (lava && (depth[above] < 3.5 || row - step < 6)) continue
      const rise = lava ? rockHeight(sample, col + 0.5, row - step + 0.5, depth[above] - 0.5) : 0
      if (lava && rise < 2) continue
      const rank = lava ? rise + depth[above] * 0.15 : depth[above] * 0.35
      if (rank <= score) continue
      score = rank
      height = rise
      mass = depth[above]
      drop = step
    }
    if (mass < 1.4 || drop < 2) continue
    const summit = row - drop + 0.5
    candidates.push({
      x: col + 0.5,
      y: row + 0.35,
      summit,
      lip: summit - height * projection,
      radius: lava ? Math.min(mass - 0.5, 5) : 0,
      lava,
      range,
      score: lava ? score : score + random() * 2,
    })
  }
  const falls: typeof candidates = []
  for (const candidate of candidates.sort((left, right) => right.score - left.score)) {
    if (candidate.range && falls.some((other) => other.range === candidate.range)) continue
    if (falls.some((other) => distance(candidate, other) < (candidate.lava ? 48 : 34))) continue
    if (falls.filter((other) => other.lava === candidate.lava).length >= (candidate.lava ? 2 : 7))
      continue
    falls.push(candidate)
  }
  return falls.map((fall) => ({ ...fall, channel: slopeChannel(fall, depth, sample) }))
}

export function mountainRelief(map: Terrain, pitch: number, mask: Uint8Array) {
  if (!map.tiles.includes(Tile.Rock)) return []
  const depth = tileDistances(map.tiles, (tile) => tile !== Tile.Rock)
  const sample = noise(map.seed + 892)
  const falls = findCascades(map, depth, sample)
  const width = W * pitch,
    height = H * pitch
  const horizon = new Int32Array(width)
  const cast = new Float32Array(width)
  const overhang = Math.floor(0.17 * pitch)
  const vertical = projection * pitch
  const shadowReach = 1.2 * pitch
  const rows = Array.from({ length: 3 }, () => new Float32Array(width))
  const scanline = new Float32Array(W)
  function profile(line: number, heights: Float32Array) {
    const row = (line + 0.5) / pitch
    const north = clamp(row - 0.5, 0, H - 1)
    const above = Math.floor(north) * W,
      below = Math.min(above + W, (H - 1) * W)
    const fraction = north % 1
    for (let tile = 0; tile < W; tile++) {
      scanline[tile] = depth[above + tile] * (1 - fraction) + depth[below + tile] * fraction
    }
    for (let pixel = 0; pixel < width; pixel++) {
      const col = (pixel + 0.5) / pitch
      const west = clamp(col - 0.5, 0, W - 1)
      const left = Math.floor(west),
        right = Math.min(left + 1, W - 1)
      const across = west - left
      const inside = scanline[left] * (1 - across) + scanline[right] * across - 0.5
      heights[pixel] = 0
      if (inside < -0.35) continue
      const level = rockHeight(sample, col, row, inside)
      if (level <= 0) {
        // Close to the foot less sky is visible, even on the sunlit side.
        const i = line * width + pixel
        if (level > -0.23 && mask[i] === Surface.Land) mask[i] += Math.round(6 * (1 + level / 0.23) ** 2)
        continue
      }
      heights[pixel] = level
    }
  }
  profile(-1, rows[2])
  profile(0, rows[0])
  for (let row = 0; row < height + 4 * pitch; row++) {
    const above = rows[(row + 2) % 3],
      current = rows[row % 3],
      below = rows[(row + 1) % 3]
    profile(row + 1, below)
    // Sweep right to left so the ray arriving from the northwest still
    // reads the previous row. Keep the higher of that ray and this ridge.
    for (let col = width - 1; col >= 0; col--) {
      const level = current[col]
      const incoming = col >= SHADOW.x ? cast[col - SHADOW.x] - SHADOW.y : 0
      const reach = level * shadowReach
      cast[col] = Math.max(reach, incoming)
      if (level <= 0) {
        horizon[col] = Math.max(0, row + 1 - overhang)
        const i = row * width + col
        if (incoming > 0 && mask[i] >= Surface.Land && mask[i] < Surface.Rock) {
          // The last fraction of a tile fades back into the local soil.
          const strength = Math.min(1, incoming / (pitch * 0.3))
          mask[i] = Math.max(mask[i], Surface.Land + Math.round(strength * shadowLevels))
        }
        continue
      }
      const top = Math.max(horizon[col], row - Math.round(level * vertical))
      const end = Math.min(height, row + 1 - Math.round(below[col] * vertical))
      if (end <= top) continue
      const east = (((current[col + 1] ?? level) - (current[col - 1] ?? level)) * pitch) / 2
      const south = ((below[col] - above[col]) * pitch) / 2
      const slope = east * east + south * south
      const light = (east + (SHADOW.y / SHADOW.x) * south) / Math.sqrt(1 + slope)
      const occlusion = clamp((incoming - reach) / (pitch * 0.35), 0, 1)
      const shade =
        3.1 +
        5 * light +
        0.68 * level +
        Math.max(0, level - 2.8) * 2 -
        occlusion * (1.2 + 3 * Math.max(0, light))
      const surface = level < 2 && slope < 1.35 ? Surface.Foothill : Surface.Rock
      const tone = clamp(Math.round(shade - Math.max(0, 0.18 - level) * 12), 0, stone.length - 1)
      for (let line = top; line < end; line++) {
        const index = line * width + col
        if (mask[index]) mask[index] = surface | tone
      }
    }
  }
  return falls
}

export function tintMountain(ground: number, surface: number) {
  if (surface < Surface.Rock) {
    const opacity = (0.31 * (surface - Surface.Land)) / shadowLevels
    const channel = (shift: number) =>
      Math.round(((ground >>> shift) & 255) * (1 - opacity) + ((shadowInk >>> shift) & 255) * opacity)
    return 0xff000000 | (channel(16) << 16) | (channel(8) << 8) | channel(0)
  }
  return 0xff000000 | (((ground & 0xfefefe) + (stone[surface & 0x0f] & 0xfefefe)) >>> 1)
}
