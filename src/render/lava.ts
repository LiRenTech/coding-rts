import { tileDistances } from '../game/distanceField'
import { clamp, H, Tile, W } from '../game/model'
import { noise } from '../game/random'
import { terrainColor } from './biomes'
import type { Cascade } from './mountains'

const molten = [
  '39242c',
  '522329',
  '762326',
  '952624',
  'b82d1e',
  'd63919',
  'ea4818',
  'f95d19',
  'ff761c',
  'ff9225',
  'ffae32',
  'ffcd53',
  'ffe88b',
].map(terrainColor)
const cinder = [
  '28242c',
  '383039',
  '453a40',
  '524447',
  '635050',
  '735e56',
  '856c5d',
  '967c68',
  'a18b74',
  'b39b80',
  'c6ad8c',
].map(terrainColor)

function mix(first: number, second: number, ratio: number) {
  const amount = Math.round(256 * clamp(ratio, 0, 1))
  const redBlue = ((first & 0xff00ff) * (256 - amount) + (second & 0xff00ff) * amount) >>> 8
  const green = ((first & 0xff00) * (256 - amount) + (second & 0xff00) * amount) >>> 8
  return 0xff000000 | (redBlue & 0xff00ff) | (green & 0xff00)
}

function interpolate(field: Float32Array, col: number, row: number) {
  const west = clamp(col - 0.5, 0, W - 1)
  const north = clamp(row - 0.5, 0, H - 1)
  const corner = Math.floor(north) * W + Math.floor(west)
  const right = west < W - 1 ? 1 : 0
  const below = north < H - 1 ? W : 0
  const across = west % 1
  const down = north % 1
  return (
    (field[corner] * (1 - across) + field[corner + right] * across) * (1 - down) +
    (field[corner + below] * (1 - across) + field[corner + below + right] * across) * down
  )
}

function lavaDensity(tiles: Uint8Array) {
  const field = Float32Array.from(tiles, (tile) => Number(tile === Tile.Lava))
  const buffer = new Float32Array(tiles.length)
  const radius = 24
  function smooth(
    input: Float32Array,
    output: Float32Array,
    length: number,
    stride: number,
    lines: number,
  ) {
    for (let line = 0; line < lines; line++) {
      const start = stride === 1 ? line * W : line
      let sum = 0
      for (let pos = -radius; pos < length; pos++) {
        if (pos + radius < length) sum += input[start + (pos + radius) * stride]
        if (pos > radius) sum -= input[start + (pos - radius - 1) * stride]
        if (pos >= 0) output[start + pos * stride] = sum / (2 * radius + 1)
      }
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    smooth(field, buffer, W, 1, H)
    smooth(buffer, field, H, W, W)
  }
  return field
}

export function lavaField(tiles: Uint8Array, falls: Cascade[], seed: number) {
  if (!tiles.includes(Tile.Lava)) return
  const sample = noise(seed + 491)
  const shore = tileDistances(tiles, (tile) => tile === Tile.Lava, 64)
  const inner = tileDistances(tiles, (tile) => tile !== Tile.Lava)
  const rock = tileDistances(tiles, (tile) => tile === Tile.Rock, 2)
  const aridity = lavaDensity(tiles)
  const vents = falls.filter((fall) => fall.lava)
  for (let index = 0; index < shore.length; index++) {
    const col = (index % W) + 0.5
    const row = Math.floor(index / W) + 0.5
    const bank = shore[index] ? shore[index] - 0.5 : 0.5 - inner[index]
    shore[index] = rock[index] < 2 ? Math.max(bank, 0.76 - rock[index]) : bank
    for (const vent of vents) {
      const radial = Math.hypot(col - vent.x, row - vent.summit)
      shore[index] = Math.min(shore[index], 1.2 + Math.max(0, radial - vent.radius))
    }
    const wind = 0.26 * sample(col / 21, row / 17) + 0.12 * sample(col / 8 + 48, row / 7)
    const local = Math.max(0, 1 - shore[index] / 26)
    const regional = Math.min(1, aridity[index] * 5.8)
    const stress = clamp(((local + regional) * (1 + wind)) / 0.73, 0, 1)
    aridity[index] = stress * stress * (3 - 2 * stress)
  }

  function color(col: number, row: number, soil: number, broad: number, grain: number, chip: number) {
    const bank = interpolate(shore, col, row)
    const grit = sample(col * 6, row * 6)
    const edge = bank + 0.14 * chip + 0.08 * grit + 0.11 * grain
    if (edge >= 0) {
      const fault = sample(col / 13 + 62, row / 10 + 0.5 * broad)
      const fade = edge + Math.min(edge / 5, 1) * (4 * fault + 2.8 * broad + 1.3 * grain + 0.4 * chip)
      const shade = Math.round(
        1.7 + Math.min(Math.max(0, fade) * 0.62, 5.8) + 1.3 * grain + chip + grit * 0.8,
      )
      const ash = cinder[clamp(shade, 0, cinder.length - 1)]
      if (edge < 0.38) return mix(ash, molten[5], Math.max(0, 0.4 - edge * 1.3 + grit * 0.3))
      return mix(ash, soil, (fade - 3) / 12)
    }
    const warp = sample(col * 0.8, row * 1.4 + 83)
    const horizontal = col * 0.89 + grain * 0.6 + chip * 0.11
    const vertical = row * 1.29 + warp * 0.39 + chip * 0.12
    const plate = sample(horizontal, vertical)
    const seam = sample(horizontal * 2.3 + 17, vertical * 2.1)
    const cracks = Math.abs(plate + seam * 0.31 + grit * 0.07)
    const glow = Math.max(0, 1 - cracks * 4.9)
    const basin = Math.min(1, -edge / 6)
    const current =
      5.4 + grain * 2.2 + warp * 1.8 + broad * (1.8 + basin * 2.7) - cracks * 4.3 - basin * 1.8
    const heat = current + glow * 5.4 + seam * 0.9 + grit * 0.55
    const rim = clamp(-edge * 3, 0, 1)
    return molten[clamp(Math.round(heat * rim + (6 + 3 * chip) * (1 - rim)), 0, molten.length - 1)]
  }
  return { shore, color, drought: (col: number, row: number) => interpolate(aridity, col, row) }
}
