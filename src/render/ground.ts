import { noise, rng } from '../game/random'
import { climate, soil } from './biomes'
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
function pine(c: Ctx, x: number, y: number, r: () => number) {
  c.save()
  c.translate(x, y)
  const t = r(),
    h = 10 + Math.floor(r() * 8)
  const dark = t > 0.55 ? '#174f3a' : '#1c563e',
    mid = t > 0.55 ? '#287145' : '#347f42',
    light = t > 0.55 ? '#4f9846' : '#68a241'
  rect(c, '#24462350', -3, -3, 10, 4)
  rect(c, '#344626', -1, -5, 3, 5)
  for (let i = 0; i < 3; i++) {
    const b = -2 - i * Math.floor((h - 4) / 3),
      w = 5 - i
    poly(c, '#173f32', [-w, b, 0, b - 8, w, b, w - 2, b + 1, -w + 1, b + 1])
    poly(c, dark, [-w, b, 0, b - 9, w - 1, b, 0, b - 1, -2, b])
    poly(c, mid, [-w, b - 1, 0, b - 9, 1, b - 3, -1, b - 4, -1, b - 2])
    rect(c, light, -2, b - 6, 2, 2)
    rect(c, light, -3, b - 4, 1, 2)
  }
  c.restore()
}
function peak(c: Ctx, x: number, y: number, r: () => number) {
  c.save()
  c.translate(x, y)
  const h = 16 + Math.floor(r() * 17),
    w = 10 + Math.floor(r() * 6),
    p = Math.floor(r() * 10) - 6
  poly(c, '#364d3a80', [-w, -5, 0, -12, w + 7, -1, w + 2, 4, -w + 2, 2])
  poly(c, '#3c4b48', [
    -w - 2,
    -2,
    -w,
    -11,
    p - 4,
    -h + 4,
    p - 2,
    -h,
    p + 2,
    -h,
    p + 8,
    -h + 9,
    w,
    -8,
    w + 1,
    0,
    0,
    2,
    -w + 1,
    0,
  ])
  poly(c, '#5d6b65', [-w, -3, -w + 1, -11, p - 2, -h + 1, p + 2, -h + 1, w, -7, w, -1, 0, -3])
  poly(c, '#89918a', [
    -w,
    -6,
    p - 2,
    -h + 1,
    p + 2,
    -h + 1,
    p + 2,
    -h + 8,
    p + 6,
    -h + 12,
    p + 3,
    -h + 12,
    -1,
    -8,
    -3,
    -6,
    -4,
    -11,
  ])
  poly(c, '#adb1a0', [
    -w,
    -8,
    p - 2,
    -h + 1,
    p + 2,
    -h + 1,
    p,
    -h + 6,
    p + 1,
    -h + 9,
    p - 2,
    -h + 8,
    p - 5,
    -h + 13,
    p - 4,
    -h + 9,
  ])
  poly(c, '#d7d7b8', [
    p - 7,
    -h + 10,
    p - 2,
    -h + 1,
    p + 2,
    -h + 1,
    p,
    -h + 4,
    p - 2,
    -h + 5,
    p - 2,
    -h + 3,
  ])
  poly(c, '#4d5d59', [p + 4, -h + 9, w, -6, w, -1, w - 4, -4, w - 5, -2, 3, -7, 6, -6])
  for (let i = 0; i < 7; i++) {
    const a = Math.floor(r() * w * 2) - w,
      b = -Math.floor(r() * 6)
    rect(c, '#48594c', a, b, 3, 2)
    rect(c, '#8d9a7c', a, b, 2, 1)
  }
  c.restore()
}
// Drawing thousands of individual pixel polygons stalls the lobby on
// heavily forested or mountainous maps. Rasterize a small sheet per style.
function sprites(scale: number, paint: typeof pine) {
  const size = 48 * scale,
    variants = 32
  const sheet =
    typeof OffscreenCanvas === 'undefined'
      ? canvas(size * variants, size)
      : new OffscreenCanvas(size * variants, size).getContext('2d')!
  const random = rng(937)
  sheet.scale(scale, scale)
  for (let i = 0; i < variants; i++) paint(sheet, i * 48 + 24, 32, random)
  return (c: Ctx, x: number, y: number, variant: number) => {
    const sx = Math.floor(variant * variants) * size
    c.drawImage(sheet.canvas, sx, 0, size, size, x - 24, y - 32, 48, 48)
  }
}

function distantPeak(c: Ctx, a: number, b: number, r: () => number) {
  const h = 12 + Math.round(r() * 12)
  poly(c, '#42584b', [a - 15, b + 7, a - 2, b - h, a + 3, b - h, a + 15, b + 7])
  poly(c, '#75837a', [a - 13, b + 4, a, b - h + 1, a + 11, b + 4])
  poly(c, '#a3ab9c', [a - 11, b + 4, a, b - h, a + 2, b + 3])
  poly(c, '#e1e3c5', [a - 7, b - h + 9, a, b - h, a + 5, b - h + 7, a, b - h + 5])
}

function distantPine(c: Ctx, a: number, b: number, r: () => number) {
  poly(c, '#23573c', [a - 7, b + 6, a, b - 10, a + 8, b + 6])
  poly(c, r() < 0.45 ? '#398040' : '#4a8942', [a - 6, b + 2, a, b - 10, a + 1, b + 1])
}

function bridge(c: Ctx, x: number, y: number, horizontal: boolean, first: boolean, last: boolean) {
  c.save()
  c.translate(x, y)
  if (!horizontal) c.rotate(Math.PI / 2)
  rect(c, '#11475499', -8, -3, 16, 13)
  rect(c, '#4f412c', -8, -7, 16, 14)
  for (let i = -8; i < 8; i += 4) {
    rect(c, '#c18d54', i, -6, 3, 12)
    rect(c, '#e1b56e', i, -6, 1, 11)
    rect(c, '#977044', i, 4, 3, 2)
  }
  for (const i of [-7, 5]) {
    rect(c, '#68442d', -8, i, 16, 2)
    rect(c, '#edc184', -8, i, 16, 1)
    for (const a of first && last ? [-7, 5] : last ? [5] : [-7]) {
      rect(c, '#423529', a - 1, i - 2, 4, 5)
      rect(c, '#ffdf99', a, i - 2, 2, 2)
    }
  }
  c.restore()
}
export const OVERVIEW_PITCH = 6
export type Tree = { x: number; y: number; variant: number }
export function treeBrush(pitch: number) {
  return sprites(pitch / S, pitch < S ? distantPine : pine)
}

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
  const color = (hex: string) =>
    0xff000000 | parseInt(hex.slice(4, 6) + hex.slice(2, 4) + hex.slice(0, 2), 16)
  const { moisture, heat } = climate(map.seed)
  const sea = [
    '81d9d5',
    '4dbfcb',
    '36abc4',
    '2c96b9',
    '2688b1',
    '207eab',
    '20729f',
    '1d6792',
    '1b608c',
    '195984',
    '18527d',
    '164b76',
  ].map(color)
  const beach = ['e5cc7e', 'f4dc90', 'c69458', '956644', '644e37', 'b4eddb'].map(color)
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
      mask[y * w + x] = +(t + 0.15 * n(x * 0.14, y * 0.14) + 0.07 * n(x * 0.4, y * 0.4) > 0.495)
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
        data[i] =
          bank < 0.8
            ? beach[2]
            : bank < 3.1
              ? beach[1]
              : bank < 4.4
                ? beach[0]
                : soil(wet, heat(u, v), g)
      } else {
        const depth = d + b * 1.7 + fine
        // Keep the shallow surf bright; broad, uneven depth bands separate the
        // open sea from the shelf at both texture resolutions.
        const q =
          depth < 1.4
            ? 0
            : depth < 5
              ? 1
              : depth < 9
                ? 2
                : depth < 15
                  ? 3
                  : depth < 22
                    ? 4
                    : depth < 32
                      ? 5
                      : depth < 46
                        ? 6
                        : 7 + clamp(Math.floor((depth - 46) / 32 + a * 0.8 + b * 0.25), 0, 4)
        data[i] = compact
          ? depth < 1.7
            ? beach[5]
            : sea[q]
          : mask[i - 2 * w]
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
      if (r() < 0.27) {
        rect(c, r() < 0.6 ? '#85ded96b' : '#114e7c55', x, y, 2 + r() * 6, 1)
        if (r() < 0.3) rect(c, '#8de7e56b', x + 4, y - 2, 2, 1)
      }
    } else if (dist[i] > 18 * scale) {
      const light = r() < 0.43
      const u = x / pitch,
        v = y / pitch
      // Dither the texture mix as well as the base colour across climate boundaries.
      if (moisture(u, v, dist[i] / (3 * scale)) < 0.29 + r() * 0.2) {
        if (r() > 0.48) continue
        if (heat(u, v) > 0.22 + r() * 0.56) {
          const len = 2 + r() * 5
          rect(c, '#a45f3340', x, y, len, 1)
          rect(c, '#fff2ac5c', x - 1, y - 1, len, 1)
          if (r() < 0.3) rect(c, '#ffebad48', x + len - 2, y - 2, 4, 1)
        } else {
          rect(c, '#5956655a', x, y, 2 + r() * 2, 2)
          rect(c, '#dcd4ca74', x, y - 1, 2, 1)
        }
        continue
      }
      rect(c, light ? '#c7e77360' : '#3f783c52', x, y, 2 + r() * 2, 1)
      if (r() < 0.45) rect(c, light ? '#cbe7748a' : '#4c853b80', x + 1, y - 1, 1, 1)
      if (r() < 0.026) {
        rect(c, '#4d8739', x, y, 3, 2)
        rect(c, r() < 0.6 ? '#fff3a4' : '#ffcb45', x, y, 2, 1)
      }
    }
  }
  c.save()
  c.scale(scale, scale)
  const mountain = sprites(scale, compact ? distantPeak : peak)
  const tree = forest === 'bake' ? treeBrush(pitch) : undefined
  const trees: Tree[] = []
  // Draw small groves and peaks back to front.
  for (let row = 0; row < H; row++)
    for (let col = 0; col < W; col++) {
      const i = row * W + col,
        pos = cell(i),
        x = pos.x * S,
        y = pos.y * S
      if (tiles[i] === Tile.Rock) {
        mountain(c, x + Math.round(r() * 8 - 4), y + Math.round(r() * 6), r())
        if (!compact && r() < 0.32) mountain(c, x + 6, y + 9, r())
      } else if (tiles[i] === Tile.Land) {
        const bank = dist[Math.floor(pos.y * pitch) * w + Math.floor(pos.x * pitch)] / (3 * scale)
        if (bank < 8.4 || starts.some((s) => distance(pos, s) <= 10.4)) continue
        const wet = moisture(pos.x, pos.y, bank)
        const density =
          wet + 0.27 * n(col * 0.105 + 8, row * 0.105 + 9) + 0.1 * n(col * 0.31, row * 0.31)
        const count = density > 0.98 ? 3 : density > 0.84 ? 2 : density > 0.64 && r() < 0.16 ? 1 : 0
        // Consume the same random samples in every mode so splitting the
        // forest out of the terrain can't move later rocks or peaks.
        for (let j = 0; j < count; j++) {
          const tx = Math.round(x + r() * 14 - 7),
            ty = y + j * 5 - 3,
            variant = r()
          if (tree) tree(c, tx, ty, variant)
          else if (forest === 'collect') trees.push({ x: tx, y: ty, variant })
        }
        if (compact) continue
        if (!count && r() < (wet < 0.35 ? 0.067 : 0.025)) {
          rect(c, '#46434988', x, y, 6, 3)
          rect(c, '#74716b', x - 1, y - 1, 5, 3)
          rect(c, '#c7bda3', x, y - 1, 3, 1)
        }
      }
    }
  // Look for a continuous deck or a landing, including across streams only
  // one cell wide. Draw last to keep crossings visible under tall peaks.
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] !== Tile.Bridge) continue
    const { x, y } = cell(i)
    const alignment = (step: number) => {
      let score = 0
      for (const sign of [-1, 1])
        for (let d = 1; d <= 3; d++) {
          const j = i + sign * step * d
          if (step === 1 && Math.floor(j / W) !== Math.floor(y)) break
          if (tiles[j] !== Tile.Bridge) {
            score += tiles[j] === Tile.Land ? 1 : -3
            break
          }
          score++
        }
      return score
    }
    const horizontal = alignment(1) >= alignment(W),
      step = horizontal ? 1 : W
    if (compact) {
      rect(c, '#544937', x * S - 8, y * S - 8, 16, 16)
      if (horizontal) rect(c, '#e6b66b', x * S - 8, y * S - 5, 16, 10)
      else rect(c, '#e6b66b', x * S - 5, y * S - 8, 10, 16)
    } else bridge(c, x * S, y * S, horizontal, !water(i - step), !water(i + step))
  }
  c.restore()
  return trees
}
