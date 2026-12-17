import { clamp, H, Tile, W, type Terrain } from '../game/model'
import { noise } from '../game/random'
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

function mountainDepth(tiles: Uint8Array) {
  const depth = Float32Array.from(tiles, (tile) => (tile === Tile.Rock ? 16 : 0))
  for (const step of [1, -1]) {
    for (let offset = 0; offset < depth.length; offset++) {
      const index = step > 0 ? offset : depth.length - 1 - offset
      if (!depth[index]) continue
      const col = index % W
      const prev = index - W * step
      depth[index] = Math.min(
        depth[index],
        1 + (depth[prev] ?? 16),
        1 + ((step > 0 ? col > 0 : col < W - 1) ? depth[index - step] : 16),
        Math.SQRT2 + (col > 0 ? (depth[prev - 1] ?? 16) : 16),
        Math.SQRT2 + (col < W - 1 ? (depth[prev + 1] ?? 16) : 16),
      )
    }
  }
  return depth
}

export function mountainRelief(map: Terrain, pitch: number, mask: Uint8Array) {
  if (!map.tiles.includes(Tile.Rock)) return
  const depth = mountainDepth(map.tiles)
  const sample = noise(map.seed + 892)
  const width = W * pitch,
    height = H * pitch
  const horizon = new Int32Array(width)
  const cast = new Float32Array(width)
  const overhang = Math.floor(0.17 * pitch)
  const projection = 0.8 * pitch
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
      const chip = sample(col * 2.7 - row * 0.9, row * 2.2 + col * 0.9)
      const distance = inside + 0.12 * chip
      if (distance <= 0) {
        // Close to the foot less sky is visible, even on the sunlit side.
        const i = line * width + pixel
        if (distance > -0.23 && mask[i] === Surface.Land)
          mask[i] += Math.round(6 * (1 + distance / 0.23) ** 2)
        continue
      }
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
      heights[pixel] = (distance / (distance + 2.1)) * Math.max(0.45, relief)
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
      const top = Math.max(horizon[col], row - Math.round(level * projection))
      const end = Math.min(height, row + 1 - Math.round(below[col] * projection))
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
