import { W } from './model'

export function tileDistances(
  tiles: Uint8Array,
  source: (tile: number, index: number) => boolean,
  limit = 16,
) {
  const depth = Float32Array.from(tiles, (tile, index) => (source(tile, index) ? 0 : limit))
  for (const step of [1, -1]) {
    for (let offset = 0; offset < depth.length; offset++) {
      const index = step > 0 ? offset : depth.length - 1 - offset
      if (!depth[index]) continue
      const col = index % W
      const prev = index - W * step
      depth[index] = Math.min(
        depth[index],
        1 + (depth[prev] ?? limit),
        1 + ((step > 0 ? col > 0 : col < W - 1) ? depth[index - step] : limit),
        Math.SQRT2 + (col > 0 ? (depth[prev - 1] ?? limit) : limit),
        Math.SQRT2 + (col < W - 1 ? (depth[prev + 1] ?? limit) : limit),
      )
    }
  }
  return depth
}
