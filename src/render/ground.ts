import { noise, rng } from '../game/map'
import { W, H, Tile, clamp, idx, cell, distance, type Terrain } from '../game/model'

export const S = 16
export function canvas(w: number, h: number) {
  const image = document.createElement('canvas')
  image.width = w
  image.height = h
  const c = image.getContext('2d')!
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
export function paintGround(map: Terrain, c: Ctx, pitch = S) {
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
  const turf = ['598e48', '649e4f', '6ba651', '72ad55', '7eb858', '89bf5b', '8bc45b', '96c85f'].map(
    color,
  )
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
  const beach = [
    '427847',
    '76a84e',
    'b9c660',
    'e5cc7e',
    'f4dc90',
    'c69458',
    '956644',
    '644e37',
    'b4eddb',
  ].map(color)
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
        b = i - w * sign
      if (
        (i % w !== 0 && i % w !== w - 1 && mask[i] !== mask[a]) ||
        (b >= 0 && b < mask.length && mask[i] !== mask[b])
      )
        dist[i] = 0
      else
        dist[i] = Math.min(
          dist[i],
          (dist[a] ?? 999) + 3,
          (dist[b] ?? 999) + 3,
          (dist[b + 1] ?? 999) + 4,
          (dist[b - 1] ?? 999) + 4,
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
        data[i] =
          bank < 0.8
            ? beach[5]
            : bank < 3.1
              ? beach[4]
              : bank < 4.4
                ? beach[3]
                : bank < 5.8
                  ? beach[2]
                  : turf[g]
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
            ? beach[8]
            : sea[q]
          : mask[i - 2 * w]
            ? beach[6]
            : mask[i - 3 * w]
              ? beach[7]
              : mask[i - 4 * w] || depth < 0.35
                ? beach[8]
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
    } else if (dist[i] > 18) {
      const light = r() < 0.43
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
  for (let i = 0; i < tiles.length; i++)
    if (tiles[i] === Tile.Bridge) {
      const { x, y } = cell(i)
      const horizontal = tiles[i - 1] === Tile.Bridge || tiles[i + 1] === Tile.Bridge
      if (compact) {
        rect(c, '#544937', x * S - 8, y * S - 8, 16, 16)
        rect(c, '#e6b66b', x * S - 8, y * S - 5, 16, 10)
        rect(c, '#9d7343', x * S - 5, y * S - 5, 3, 10)
      } else bridge(c, x * S, y * S, horizontal, !water(i - 1), !water(i + 1))
    }
  // Draw small groves and peaks back to front.
  for (let row = 0; row < H; row++)
    for (let col = 0; col < W; col++) {
      const i = row * W + col,
        pos = cell(i),
        x = pos.x * S,
        y = pos.y * S
      if (tiles[i] === Tile.Rock) {
        if (compact) {
          const a = x + Math.round(r() * 8 - 4),
            b = y + Math.round(r() * 6 - 3),
            h = 12 + Math.round(r() * 12)
          poly(c, '#42584b', [a - 15, b + 7, a - 2, b - h, a + 3, b - h, a + 15, b + 7])
          poly(c, '#75837a', [a - 13, b + 4, a, b - h + 1, a + 11, b + 4])
          poly(c, '#a3ab9c', [a - 11, b + 4, a, b - h, a + 2, b + 3])
          poly(c, '#e1e3c5', [a - 7, b - h + 9, a, b - h, a + 5, b - h + 7, a, b - h + 5])
          continue
        }
        peak(c, x - 3, y + 3, r)
        if (r() < 0.38) peak(c, x + 6, y + 9, r)
      } else if (
        tiles[i] === Tile.Land &&
        dist[Math.floor(pos.y * pitch) * w + Math.floor(pos.x * pitch)] > 25 * scale &&
        starts.every((s) => distance(pos, s) > 10.4)
      ) {
        const density = n(col * 0.105 + 8, row * 0.105 + 9) + 0.28 * n(col * 0.31, row * 0.31)
        const count = density > 0.75 ? 3 : density > 0.59 ? 2 : r() < 0.009 ? 1 : 0
        if (compact) {
          if (count > 0) {
            for (let j = 0; j < count; j++) {
              const a = x + Math.round(r() * 12 - 6),
                b = y + j * 5 - 6
              poly(c, '#23573c', [a - 7, b + 6, a, b - 10, a + 8, b + 6])
              poly(c, r() < 0.45 ? '#398040' : '#4a8942', [a - 6, b + 2, a, b - 10, a + 1, b + 1])
            }
          }
          continue
        }
        for (let j = 0; j < count; j++) pine(c, Math.round(x + r() * 16 - 8), y + j * 5 - 3, r)
        if (!count && r() < 0.032) {
          rect(c, '#495f3c', x, y, 5, 3)
          rect(c, '#7f916c', x - 1, y - 1, 5, 3)
          rect(c, '#bdc397', x, y - 1, 3, 1)
        }
      }
    }
  c.restore()
}
