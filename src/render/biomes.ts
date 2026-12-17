import { clamp } from '../game/model'
import { noise, stream } from '../game/random'

export function terrainColor(hex: string) {
  return 0xff000000 | parseInt(hex.slice(4, 6) + hex.slice(2, 4) + hex.slice(0, 2), 16)
}

// Each row runs from cool to hot. Increasing rainfall replaces bare ground
// with steppe, grass, then forest. Store the shaded colours in the
// same byte order as ImageData so painting a pixel is a single table lookup.
const gradient = [
  [0x939498, 0xc5a171],
  [0xa6a391, 0xc8b480],
  [0x839e74, 0x9eab70],
  [0x628d6e, 0x75965d],
  [0x426f62, 0x4e7857],
]
const palette = new Uint32Array(64 * 32 * 8)
for (let wet = 0; wet < 64; wet++) {
  const t = (wet * (gradient.length - 1)) / 63
  const k = Math.min(Math.floor(t), gradient.length - 2)
  for (let heat = 0; heat < 32; heat++) {
    const channel = (shift: number) => {
      const row = (i: number) => {
        const a = (gradient[i][0] >> shift) & 255,
          b = (gradient[i][1] >> shift) & 255
        return a + (b - a) * (heat / 31)
      }
      return row(k) + (row(k + 1) - row(k)) * (t - k)
    }
    const red = channel(16),
      green = channel(8),
      blue = channel(0)
    for (let shade = 0; shade < 8; shade++) {
      const light = (shade - 4) * 7
      palette[(wet * 32 + heat) * 8 + shade] =
        0xff000000 |
        (Math.round(blue + light) << 16) |
        (Math.round(green + light) << 8) |
        Math.round(red + light)
    }
  }
}

// Sample in world coordinates at both zoom levels. Groves use the same
// moisture field as the soil, including the damp strip alongside water.
export function climate(seed: number, drought?: (col: number, row: number) => number) {
  const r = stream(seed, 5),
    n = noise(seed + 583)
  const rainfall = 0.44 + (r() - 0.5) * 0.52,
    temperature = 0.5 + (r() - 0.5) * 0.9
  const size = 34 + r() * 46
  function moisture(x: number, y: number, bank: number) {
    const wet =
      rainfall +
      0.55 * n(x / size, y / size) +
      0.22 * n(x / 19 + 50, y / 19) +
      0.16 * Math.max(0, 1 - bank / 75)
    return drought ? wet * (1 - drought(x, y)) : wet
  }
  function heat(x: number, y: number) {
    return temperature + 0.75 * n(x / 57 + 92, y / 49)
  }
  return { moisture, heat }
}

export function soil(moisture: number, temperature: number, shade: number) {
  const wet = clamp(Math.round(moisture * 63), 0, 63)
  const heat = clamp(Math.round(temperature * 31), 0, 31)
  return palette[(wet * 32 + heat) * 8 + shade]
}

// Neighbouring trees share a climate, with mixed stands at the transitions.
// Bank distance is measured in native terrain pixels, even in the overview.
export function treeSpecies(heat: number, wet: number, bank: number, roll: number) {
  if (heat < 0.38 && roll < clamp((0.38 - heat) * 3.6, 0, 0.88)) return 'pine'
  if (heat < 0.24) return 'birch'
  if (heat > 0.68) {
    if (bank < 50 && roll < 0.84) return 'palm'
    if (wet < 0.61) return 'acacia'
    return roll < 0.28 ? 'palm' : 'banyan'
  }
  if (bank < 54 && wet > 0.45 && roll > 0.27) return 'willow'
  if (heat > 0.56 && wet < 0.51) return 'acacia'
  return roll < (0.56 - heat) * 2.8 ? 'birch' : 'oak'
}

export type Species = ReturnType<typeof treeSpecies>
