import { W, H, Tile, idx, type Terrain } from './model'

// Route a 2×2 footprint around the bases in geographic order. Existing ground
// is cheap, a pass costs more, and long bridges are the last resort. Updating
// the costs after each route lets nearby paths share a crossing.
export function connectStarts({ tiles, starts, seaLane, bridgeAxis }: Terrain) {
  const order = [...starts].sort(
    (a, b) => Math.atan2(a.y - H / 2, a.x - W / 2) - Math.atan2(b.y - H / 2, b.x - W / 2),
  )
  const offsets = [0, 1, W, W + 1]
  const cost = new Uint8Array(tiles.length)
  const weights = [1, 16, 9, 1, 24]
  function update(i: number) {
    cost[i] = Math.max(
      weights[tiles[i]],
      weights[tiles[i + 1]],
      weights[tiles[i + W]],
      weights[tiles[i + W + 1]],
    )
  }
  for (let y = seaLane; y < H - 1 - seaLane; y++)
    for (let x = seaLane; x < W - 1 - seaLane; x++) update(idx(x, y))

  // The previous 2×2 footprint is already clear. Only its leading edge
  // advances. Keep that pair together even when just one half is wet.
  function open(i: number, step: number) {
    const axis = Math.abs(step)
    const a = i + Math.max(step, 0),
      b = a + (axis === 1 ? W : 1)
    if (tiles[a] === Tile.Water || tiles[b] === Tile.Water) {
      bridgeAxis.set(a, axis)
      bridgeAxis.set(b, axis)
    }
    for (const j of [a, b]) {
      if (tiles[j] === Tile.Land || tiles[j] === Tile.Bridge) continue
      tiles[j] = tiles[j] === Tile.Water ? Tile.Bridge : Tile.Land
      for (const delta of offsets) if (cost[j - delta]) update(j - delta)
    }
  }
  joinRegions(cost, open)
  const distance = new Int32Array(tiles.length)
  const parent = new Int32Array(tiles.length)
  function route(src: number, end: number) {
    // Small integer costs allow Dijkstra's queue to be bucketed by distance.
    const queue: number[][] = [[src]]
    distance.fill(0x7fffffff)
    distance[src] = 0
    parent[src] = src
    for (let d = 0; d < queue.length; d++) {
      const bucket = queue[d]
      if (!bucket) continue
      for (const i of bucket) {
        if (i === end) return
        if (distance[i] !== d) continue
        for (const step of [-W, 1, W, -1]) {
          const j = i + step
          if (!cost[j]) continue
          const bend = cost[i] > 1 && i - parent[i] !== step
          const next = d + cost[j] + (bend ? 8 : 0)
          if (next >= distance[j]) continue
          distance[j] = next
          parent[j] = i
          ;(queue[next] ??= []).push(j)
        }
      }
    }
  }

  for (let k = 0; k < (order.length === 2 ? 1 : order.length); k++) {
    const a = order[k],
      b = order[(k + 1) % order.length]
    const src = idx(a.x, a.y),
      end = idx(b.x, b.y)
    route(src, end)
    for (let i = end; i !== src; i = parent[i]) open(parent[i], parent[i] - i)
  }
}

// Connect substantial valleys and neighbouring islands even when nobody
// spawned there. Label open regions, then take the shortest straight gaps
// first, skipping any that already have a route.
function joinRegions(cost: Uint8Array, open: (i: number, step: number) => void) {
  const labels = new Int32Array(cost.length),
    queue = new Int32Array(cost.length)
  const sizes = [0]
  for (let i = 0; i < cost.length; i++) {
    if (cost[i] !== 1 || labels[i]) continue
    let end = 1
    queue[0] = i
    labels[i] = sizes.length
    for (let k = 0; k < end; k++)
      for (const step of [1, -1, W, -W]) {
        const j = queue[k] + step
        if (cost[j] !== 1 || labels[j]) continue
        labels[j] = sizes.length
        queue[end++] = j
      }
    sizes.push(end)
  }
  const gaps: { from: number; to: number; step: number; length: number }[] = []
  for (let i = 0; i < cost.length; i++) {
    if (sizes[labels[i]] < 30) continue
    for (const step of [1, W]) {
      let j = i + step,
        length = 0
      while (cost[j] > 1 && length < 14) {
        j += step
        length++
      }
      if (length && labels[i] !== labels[j] && sizes[labels[j]] >= 30)
        gaps.push({ from: i, to: j, step, length })
    }
  }
  const group = sizes.map((_, i) => i)
  function root(i: number) {
    while (group[i] !== i) i = group[i]
    return i
  }
  for (const { from, to, step } of gaps.sort((a, b) => a.length - b.length)) {
    const a = root(labels[from]),
      b = root(labels[to])
    if (a === b) continue
    group[b] = a
    for (let j = from + step; j < to; j += step) open(j, step)
  }
}
