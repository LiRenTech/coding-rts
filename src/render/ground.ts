import { noise, rng, stream } from '../game/random'
import { climate, soil, terrainColor, treeSpecies, type Species } from './biomes'
import { paintBridges } from './bridges'
import { SHADOW } from './lighting'
import { lavaField } from './lava'
import { mountainRelief, Surface, tintMountain } from './mountains'
import { paintTree, type Tree } from './trees'
import { W, H, Tile, clamp, idx, cell, distance, type Terrain } from '../game/model'

export const S = 16
export function canvas(w: number, h: number, options?: CanvasRenderingContext2DSettings) {
  const image = document.createElement('canvas')
  image.width = w
  image.height = h
  const c = image.getContext('2d', options)!
  c.imageSmoothingEnabled = false
  return c
}
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export function rect(c: Ctx, color: string, x: number, y: number, w: number, h: number) {
  c.fillStyle = color
  c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
}
// Integer scanlines keep the ridgelines and sprite silhouettes crisp at any zoom.
export function poly(c: Ctx, color: string, points: number[]) {
  const ys = points.filter((_, i) => i % 2)
  c.fillStyle = color
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
    const row: number[] = []
    for (let i = 0; i < points.length; i += 2) {
      const j = (i + 2) % points.length,
        y1 = points[i + 1],
        y2 = points[j + 1]
      if ((y1 <= y && y < y2) || (y2 <= y && y < y1))
        row.push(Math.round(points[i] + ((y - y1) / (y2 - y1)) * (points[j] - points[i])))
    }
    row.sort((a, b) => a - b)
    for (let i = 0; i < row.length; i += 2) c.fillRect(row[i], y, row[i + 1] - row[i] + 1, 1)
  }
}
function treeSprites(scale: number, species: Species) {
  const size = 48 * scale,
    variants = 32
  const surface = (side: number) =>
    typeof OffscreenCanvas === 'undefined'
      ? canvas(side * variants, side)
      : new OffscreenCanvas(side * variants, side).getContext('2d')!
  const full = surface(48)
  const shadows = surface(48)
  shadows.imageSmoothingEnabled = false
  const random = rng(937)
  for (let i = 0; i < variants; i++) {
    const x = i * 48 + 24
    full.save()
    full.translate(x, 32)
    paintTree(full, species, i / variants, random)
    full.restore()
    // Project the actual branches from their root, once per variant.
    // Spread the crown across the light so narrow trunks stay connected.
    shadows.save()
    shadows.translate(x, 32)
    shadows.transform(0.84, -0.25, -0.3 * SHADOW.x, -0.3 * SHADOW.y, 0, 0)
    shadows.drawImage(full.canvas, x - 24, 0, 48, 48, -24, -32, 48, 48)
    shadows.restore()
    rect(shadows, SHADOW.color, x - 2, 31, 5, 3)
  }
  shadows.globalCompositeOperation = 'source-in'
  rect(shadows, SHADOW.color + '49', 0, 0, 48 * variants, 48)
  // Downsample the finished pixels once. Scaling individual leaf strokes
  // would leave transparent gaps in the overview.
  function scaled(source: Ctx) {
    if (scale === 1) return source.canvas
    const sheet = surface(size)
    sheet.imageSmoothingEnabled = true
    sheet.imageSmoothingQuality = 'high'
    sheet.drawImage(source.canvas, 0, 0, size * variants, size)
    return sheet.canvas
  }
  const sheets = { tree: scaled(full), shadow: scaled(shadows) }
  return (c: Ctx, x: number, y: number, variant: number, layer: keyof typeof sheets) => {
    const sx = Math.floor(variant * variants) * size
    c.drawImage(sheets[layer], sx, 0, size, size, x - 24, y - 32, 48, 48)
  }
}

export const OVERVIEW_PITCH = 6
export function treeBrush(pitch: number) {
  const brushes = new Map<Species, ReturnType<typeof treeSprites>>()
  return (c: Ctx, tree: Tree, layer: 'tree' | 'shadow', x = tree.x, y = tree.y) => {
    const { species, variant } = tree
    let draw = brushes.get(species)
    if (!draw) {
      draw = treeSprites(pitch / S, species)
      brushes.set(species, draw)
    }
    draw(c, x, y, variant, layer)
  }
}

// Depth in terrain pixels. Reserve blue - red > 64 for water, so the
// animated close-up can read the coastline directly from the painted map.
// A smooth green ramp across the first tile locates the travelling surf.
const seaStops = [
  [0, 135, 205, 202],
  [4, 98, 185, 182],
  [10, 75, 163, 169],
  [18, 60, 140, 156],
  [32, 50, 116, 143],
  [56, 43, 97, 131],
  [94, 37, 79, 116],
  [155, 30, 64, 101],
  [215, 24, 51, 91],
]
const sea = Uint32Array.from({ length: seaStops[seaStops.length - 1][0] + 1 }, (_, d) => {
  let k = 1
  while (d > seaStops[k][0]) k++
  const a = seaStops[k - 1],
    b = seaStops[k]
  const t = (d - a[0]) / (b[0] - a[0])
  const channel = (i: number) => Math.round(a[i] + (b[i] - a[i]) * t)
  return 0xff000000 | (channel(3) << 16) | (channel(2) << 8) | channel(1)
})

export function paintGround(
  map: Terrain,
  c: Ctx,
  pitch = S,
  forest: 'bake' | 'collect' | 'skip' = 'bake',
) {
  const w = W * pitch,
    h = H * pitch,
    scale = pitch / S,
    compact = pitch < S,
    n = noise(map.seed + 645),
    r = rng(map.seed + 234)
  const { tiles, starts } = map
  const water = (i: number) => tiles[i] === Tile.Water || tiles[i] === Tile.Bridge
  const get = (x: number, y: number) => (water(idx(clamp(x, 0, W - 1), clamp(y, 0, H - 1))) ? 0 : 1)
  const mask = new Uint8Array(w * h),
    dist = new Uint16Array(w * h).fill(1000)
  const pixels = c.createImageData(w, h),
    data = new Uint32Array(pixels.data.buffer)
  const beach = ['c7b485', 'e0cda3', 'b28f66', '87684f', '604f40', 'bdded7'].map(terrainColor)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / pitch - 0.5,
        v = y / pitch - 0.5,
        i = Math.floor(u),
        j = Math.floor(v),
        dx = u - i,
        dy = v - j
      const t =
        (1 - dy) * ((1 - dx) * get(i, j) + dx * get(i + 1, j)) +
        dy * ((1 - dx) * get(i, j + 1) + dx * get(i + 1, j + 1))
      mask[y * w + x] =
        t + 0.15 * n(x * 0.14, y * 0.14) + 0.07 * n(x * 0.4, y * 0.4) > 0.495
          ? Surface.Land
          : Surface.Water
    }
  // Chamfer distance to either side of the shoreline, in pixel units.
  for (let pass = 0; pass < 2; pass++) {
    const sign = pass === 0 ? 1 : -1
    for (let k = 0; k < mask.length; k++) {
      const i = pass === 0 ? k : mask.length - 1 - k
      const a = i - sign,
        b = i - w * sign,
        col = i % w
      // Rivers can reach any boundary. Never sample the opposite bank
      // through a flat-array row wrap.
      const beside = sign > 0 ? col > 0 : col < w - 1
      if ((beside && mask[i] !== mask[a]) || (b >= 0 && b < mask.length && mask[i] !== mask[b]))
        dist[i] = 0
      else
        dist[i] = Math.min(
          dist[i],
          beside ? dist[a] + 3 : 1000,
          (dist[b] ?? 999) + 3,
          col < w - 1 ? (dist[b + 1] ?? 999) + 4 : 1000,
          col > 0 ? (dist[b - 1] ?? 999) + 4 : 1000,
        )
    }
  }
  const falls = mountainRelief(map, pitch, mask)
  const lava = lavaField(tiles, falls, map.seed)
  const { moisture, heat } = climate(map.seed, lava?.drought)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        d = dist[i] / (3 * scale),
        a = n(x / (scale * 116), y / (scale * 116)),
        b = n(x / (scale * 40), y / (scale * 40)),
        fine = n(x / 6, y / 6)
      if (mask[i]) {
        const g = clamp(Math.floor(3.85 + a * 2.3 + b * 1.3 + fine * 0.6 + r() * 0.34), 0, 7)
        const bank = d + b * 2 + fine
        const u = x / pitch,
          v = y / pitch
        const wet = moisture(u, v, d) + 0.075 * a + 0.035 * b + 0.02 * fine
        let base =
          bank < 0.8
            ? beach[2]
            : bank < 3.1
              ? beach[1]
              : bank < 4.4
                ? beach[0]
                : soil(wet, heat(u, v), g)
        if (lava && lava.shore[idx(u, v)] < 25) base = lava.color(u, v, base, a, b, fine)
        data[i] = mask[i] === Surface.Land ? base : tintMountain(base, mask[i])
      } else {
        // Break up parallel depth contours. Broad shoals and darker channels
        // remain visible at overview scale, even without animated ripples.
        const swell = n(x / (scale * 27) + b, y / (scale * 6) + b * 0.8 + a)
        const depth = d + b * 1.2 + fine * 0.6
        const shelf = Math.min(d / 85, 1)
        const q = clamp(
          Math.round(Math.min(depth, 175) + shelf * (a * 37 + b * 20 + swell * 12)),
          0,
          sea.length - 1,
        )
        if (compact) {
          // Broad, low-contrast facets stay legible without animated glints.
          const facet = swell + 0.42 * fine
          const light = facet > 0.9 ? 0x1b1b10 : facet > 0.55 ? 0x0a0a05 : 0
          data[i] = depth < 1.7 ? beach[5] : sea[q] + light
        } else
          data[i] = mask[i - 2 * w]
            ? beach[3]
            : mask[i - 3 * w]
              ? beach[4]
              : mask[i - 4 * w] || depth < 0.35
                ? beach[5]
                : sea[q]
      }
    }
  c.putImageData(pixels, 0, 0)
  for (let k = 0; k < (w * h) / 42; k++) {
    const x = Math.floor(r() * w),
      y = Math.floor(r() * h),
      i = y * w + x
    if (!mask[i]) {
      // Keep the same random draws as the land decoration pass expects.
      // A few submerged pebbles are visible only through the shallow shelf.
      if (r() < 0.27) {
        const width = 1 + Math.floor(r() * 2),
          offset = Math.round(r() * 2),
          pair = r() < 0.3
        if (compact || dist[i] < 15 || dist[i] > 54) continue
        rect(c, '#0d576638', x, y, width, 1)
        rect(c, '#a5eac928', x, y - 1, width, 1)
        if (pair) rect(c, '#0d57662a', x + 2, y + offset, 1, 1)
      }
    } else if (mask[i] < Surface.Rock && dist[i] > 18 * scale) {
      const light = r() < 0.43
      const u = x / pitch,
        v = y / pitch
      if (lava && lava.drought(u, v) > 0.72) {
        if (lava.shore[idx(u, v)] > 0.4 && r() < 0.27 + 0.4 * n(u / 4, v / 4)) {
          const size = 1 + Math.floor(r() * 4 * scale)
          rect(c, '#251e2a50', x, y, size + 1, compact ? 1 : 2)
          rect(c, '#e3b49064', x, y - 1, size, 1)
        }
        continue
      }
      // Dither the texture mix as well as the base colour across climate boundaries.
      if (moisture(u, v, dist[i] / (3 * scale)) < 0.29 + r() * 0.2) {
        if (r() > 0.48) continue
        if (heat(u, v) > 0.22 + r() * 0.56) {
          const len = 2 + r() * 5
          rect(c, '#a45f3340', x, y, len, 1)
          rect(c, '#eee1bd5c', x - 1, y - 1, len, 1)
          if (r() < 0.3) rect(c, '#ead8b748', x + len - 2, y - 2, 4, 1)
        } else {
          rect(c, '#5956655a', x, y, 2 + r() * 2, 2)
          rect(c, '#dcd4ca74', x, y - 1, 2, 1)
        }
        continue
      }
      rect(c, light ? '#c3d29260' : '#456b4852', x, y, 2 + r() * 2, 1)
      if (r() < 0.45) rect(c, light ? '#c8d5958a' : '#54784c80', x + 1, y - 1, 1, 1)
      if (r() < 0.026) {
        rect(c, '#5f784a', x, y, 3, 2)
        rect(c, r() < 0.6 ? '#fff3a4' : '#e5bc67', x, y, 2, 1)
      }
    }
  }
  c.save()
  c.scale(scale, scale)
  const trees: Tree[] = []
  const plant = (sapling: Tree) => {
    if (map.bridgeAxis.has(idx(sapling.x / S, sapling.y / S))) return
    trees.push(sapling)
  }
  // Keep coverage independent of sprite choices, including in the worker
  // that skips trees but still needs to know where to put small rocks.
  const cover = stream(map.seed, 118)
  const grow = stream(map.seed, 119)
  const alpine = stream(map.seed, 120)
  for (let row = 0; row < H; row++)
    for (let col = 0; col < W; col++) {
      const i = row * W + col,
        pos = cell(i),
        x = pos.x * S,
        y = pos.y * S
      if (tiles[i] !== Tile.Land && tiles[i] !== Tile.Rock) continue
      if (lava && lava.drought(pos.x, pos.y) > 0.6) continue
      const bank = dist[Math.floor(pos.y * pitch) * w + Math.floor(pos.x * pitch)] / (3 * scale)
      if (tiles[i] === Tile.Rock) {
        if (forest === 'skip') continue
        if (
          falls.some(
            (fall) => Math.abs(pos.x - fall.x) < 1.6 && pos.y >= fall.summit - 1 && pos.y <= fall.y + 1,
          )
        )
          continue
        const wet = moisture(pos.x, pos.y, bank)
        const grove = n(col / 4 + 61, row / 4) + 0.43 * n(col / 1.8, row / 1.8 + 17)
        if (wet < 0.2 || alpine() > wet + 0.42 * grove - 0.5) continue
        const localHeat = heat(pos.x, pos.y) - 0.22
        const count = 1 + Math.floor(alpine() * 3)
        for (let sapling = 0; sapling < count; sapling++) {
          const rootX = Math.round(x + alpine() * 12 - 6)
          const rootY = Math.round(y - 6 + ((sapling + alpine()) * 12) / count)
          const surface = mask[Math.floor(rootY * scale) * w + Math.floor(rootX * scale)]
          if (surface < Surface.Foothill) continue
          plant({
            x: rootX,
            y: rootY,
            species: treeSpecies(localHeat, wet, Infinity, alpine()),
            variant: alpine() * 0.42,
          })
        }
      } else {
        if (bank < 8.4 || starts.some((s) => distance(pos, s) <= 10.4)) continue
        const wet = moisture(pos.x, pos.y, bank)
        const density =
          wet + 0.27 * n(col * 0.105 + 8, row * 0.105 + 9) + 0.1 * n(col * 0.31, row * 0.31)
        // A few isolated trees on warm grassland and along river banks.
        // In dense forest leave room for broad crowns between trunks.
        const temperature = heat(pos.x, pos.y)
        const roll = cover()
        let count = 0
        if (density > 0.84) count = roll < (density - 0.84) * 4 ? 2 : 1
        else if (density > 0.64 || (bank < 44 && temperature > 0.24)) count = roll < 0.19 ? 1 : 0
        else if (temperature > 0.56 && wet > 0.21 && roll < 0.035) count = 1
        if (count && forest !== 'skip') {
          const localHeat = temperature + 0.12 * n(col / 8 + 47, row / 8)
          for (let j = 0; j < count; j++) {
            plant({
              x: Math.round(x + grow() * 14 - 7),
              y: Math.round(y - 6 + ((j + grow()) * 12) / count),
              species: treeSpecies(localHeat, wet, bank, grow()),
              variant: grow(),
            })
          }
        }
        if (compact) continue
        if (!count && r() < (wet < 0.35 ? 0.067 : 0.025)) {
          rect(c, '#46434988', x, y, 6, 3)
          rect(c, '#74716b', x - 1, y - 1, 5, 3)
          rect(c, '#c7bda3', x, y - 1, 3, 1)
        }
      }
    }
  if (forest === 'bake') {
    const draw = treeBrush(pitch)
    for (const t of trees) draw(c, t, 'shadow')
    for (const t of trees) draw(c, t, 'tree')
    trees.length = 0
  }
  c.restore()
  // Paint above the shoreline and any overhanging mountain relief.
  paintBridges(c, map, pitch)
  return { trees, falls }
}
