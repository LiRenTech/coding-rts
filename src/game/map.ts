import { W, H, idx, cell, Tile, distance, type Terrain } from './model'
import { landforms, SEA_LANE, volcanism } from './landforms'
import { noise, stream } from './random'
import { connectStarts } from './crossings'

function startingPoints(tiles: Uint8Array, count: number, seed: number, margin: number) {
  const r = stream(seed, 6)
  const rotation = -Math.PI * 0.75 + (r() - 0.5) * 0.5
  const anchors = Array.from({ length: count }, (_, k) => {
    // On crowded maps spread bases along the perimeter to preserve building space.
    if (count > 8) {
      const top = Math.ceil((count - 2) / 2),
        bottom = count - 2 - top
      if (k < top) return { x: 30 + ((W - 60) * k) / (top - 1), y: 30 }
      if (k === top) return { x: W - 30, y: H / 2 }
      if (k === count - 1) return { x: 30, y: H / 2 }
      return { x: W - 30 - ((W - 60) * (k - top - 1)) / (bottom - 1), y: H - 30 }
    }
    const angle = rotation + (k * Math.PI * 2) / count
    const u = Math.cos(angle),
      v = Math.sin(angle)
    const radius = 1 / (0.45 + 0.55 * Math.max(Math.abs(u), Math.abs(v)))
    return { x: W / 2 + (W / 2 - 34) * u * radius, y: H / 2 + (H / 2 - 30) * v * radius }
  })
  // Search around evenly spaced anchors, favouring existing open ground.
  // Bound both neighbours' displacement to keep their build areas separate.
  const starts = anchors.map((anchor) => {
    const gap = Math.min(...anchors.filter((a) => a !== anchor).map((a) => distance(a, anchor)))
    const reach = Math.min(21, (gap - 36) / 2)
    let best = -Infinity,
      site = cell(idx(anchor.x, anchor.y))
    for (let i = 0; i < 90; i++) {
      const angle = r() * Math.PI * 2,
        d = reach * Math.sqrt(r())
      const x = Math.floor(anchor.x + d * Math.cos(angle))
      const y = Math.floor(anchor.y + d * Math.sin(angle))
      if (Math.min(x, y, W - 1 - x, H - 1 - y) < margin + 14) continue
      let score = -d * 0.42
      for (let dy = -12; dy <= 12; dy += 3)
        for (let dx = -12; dx <= 12; dx += 3)
          if (dx * dx + dy * dy <= 144 && tiles[idx(x + dx, y + dy)] === Tile.Land) score++
      if (score > best) {
        best = score
        site = cell(idx(x, y))
      }
    }
    return site
  })
  // Keep the first two opponents on opposite sides, including in team games.
  const opposite = count > 8 ? Math.ceil(count / 2) : Math.floor(count / 2)
  ;[starts[1], starts[opposite]] = [starts[opposite], starts[1]]
  return starts
}

function clearBases(map: Terrain) {
  const { tiles, starts, seed, seaLane } = map
  const n = noise(seed + 379)
  for (const start of starts) {
    const x = Math.floor(start.x),
      y = Math.floor(start.y)
    for (let dy = -14; dy <= 14; dy++)
      for (let dx = -14; dx <= 14; dx++) {
        const edge = 12.2 + 1.55 * n((x + dx) / 5, (y + dy) / 5)
        if (dx * dx + dy * dy <= edge * edge) tiles[idx(x + dx, y + dy)] = Tile.Land
      }
    if (!seaLane) continue
    // Extend the closest coast into a cove, preserving a clear build radius.
    const edge = Math.min(x, y, W - 1 - x, H - 1 - y)
    const step = edge === x ? -1 : edge === y ? -W : edge === W - 1 - x ? 1 : W
    const across = Math.abs(step) === 1 ? W : 1
    for (let d = 14; d <= edge; d++) {
      const width = Math.floor(Math.sqrt(d - 14) * 1.7)
      const bend = Math.round(width * n(d / 13, x + y) * 0.65)
      for (let j = bend - width; j <= bend + width; j++)
        tiles[idx(x, y) + step * d + across * j] = Tile.Water
    }
  }
}

export function generate(seed: number, count: number): Terrain {
  const { tiles, ocean } = landforms(seed)
  const seaLane = ocean ? SEA_LANE : 0
  const starts = startingPoints(tiles, count, seed, seaLane)
  const map = { tiles, starts, seed, seaLane, bridgeAxis: new Map<number, number>() }
  clearBases(map)
  volcanism(map)
  connectStarts(map)
  return map
}
