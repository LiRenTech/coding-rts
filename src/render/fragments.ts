import { clamp } from '../game/model'
import { stream } from '../game/random'

// Each cell in the atlas holds one irregular shard of the original sprite.
// The gutter leaves room for jagged edges when a shard spins.
export const CELL = 32
type Fragment = {
  sx: number
  sy: number
  x: number
  y: number
  vx: number
  vy: number
  flight: number
  spin: number
  pixels: number
}

// Split the opaque pixels once per visible destruction. Jittered Voronoi
// boundaries keep the pieces irregular without losing the team's paintwork.
export function fracture(image: Uint8ClampedArray, side: number, seed: number) {
  const random = stream(seed, 124)
  const n = Math.ceil(side / 11)
  const width = n * CELL
  const atlas = new Uint8ClampedArray(width * width * 4)
  const pieces: Fragment[] = []
  for (let i = 0; i < n * n; i++) {
    const col = i % n,
      row = Math.floor(i / n)
    const site = (v: number) => Math.round(((v + 0.22 + random() * 0.56) * side) / n - side / 2)
    const x = site(col),
      y = site(row)
    const angle = Math.atan2(y, x) + (random() - 0.5) * 1.1
    const speed = 19 + random() * 49
    pieces.push({
      sx: col * CELL,
      sy: row * CELL,
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.81,
      flight: 0.47 + random() * 0.48,
      spin: (random() < 0.5 ? -1 : 1) * (3 + random() * 10),
      pixels: 0,
    })
  }
  const src = new Uint32Array(image.buffer, image.byteOffset, side * side)
  const dst = new Uint32Array(atlas.buffer)
  for (let i = 0; i < src.length; i++) {
    if (image[i * 4 + 3] < 220) continue // exclude the painted ground shadow
    const x = (i % side) - side / 2,
      y = Math.floor(i / side) - side / 2
    const px = x + random() - 0.5,
      py = y + random() - 0.5
    let nearest = Infinity,
      shard = pieces[0]
    for (const p of pieces) {
      const d = (px - p.x) ** 2 + (py - p.y) ** 2
      if (d < nearest) {
        nearest = d
        shard = p
      }
    }
    const u = shard.sx + CELL / 2 + x - shard.x
    const v = shard.sy + CELL / 2 + y - shard.y
    dst[u + v * width] = src[i]
    shard.pixels++
  }
  return { width, atlas, pieces: pieces.filter((p) => p.pixels > 0) }
}

// Analytic flight and one damped bounce. Sampling by simulation time keeps
// the same path through pause, single-step and batched worker snapshots.
export function fragmentPose(p: Fragment, seconds: number) {
  const flight = Math.min(seconds, p.flight)
  const bounceTime = p.flight * 0.28
  const bounce = clamp(seconds - p.flight, 0, bounceTime)
  const travel = flight + bounce * 0.4
  const height = 156 * (flight * (p.flight - flight) + bounce * (bounceTime - bounce))
  return {
    x: p.x + p.vx * travel,
    y: p.y + p.vy * travel,
    height,
    rotation: p.spin * travel,
    scale: 1 - Math.min(1, seconds / p.flight) * 0.46,
  }
}
