import { Tile, W, type Terrain } from '../game/model'
import { stream } from '../game/random'
import type { Ctx } from './drawing'
import { SHADOW } from './lighting'

// Never join the last column to the first column of the next row.
function next(i: number, step: number) {
  if ((step === 1 && i % W === W - 1) || (step === -1 && i % W === 0)) return -1
  return i + step
}

type Run = { start: number; step: number; length: number; side: number }

// Planks span both lanes. Railings follow the exposed perimeter, even
// where two spans turn a corner or share a section of the same crossing.
export function bridgeRuns({ tiles, bridgeAxis: deck }: Terrain) {
  const boards: Run[] = [],
    rails: Run[] = [],
    landings: Run[] = []
  function collect(runs: Run[], step: number, side: number, matches: (i: number) => boolean) {
    for (const start of deck.keys()) {
      if (!matches(start) || matches(next(start, -step))) continue
      let length = 1
      for (let i = next(start, step); matches(i); i = next(i, step)) length++
      runs.push({ start, step, length, side })
    }
  }
  for (const step of [1, W]) {
    const across = step === 1 ? W : 1
    collect(boards, step, 0, (i) => deck.get(i) === across)
    for (const side of [-1, 1]) {
      const outside = (i: number) => next(i, side * across)
      const edge = (i: number) => deck.has(i) && !deck.has(outside(i))
      const exit = (i: number) => deck.get(i) === across && tiles[outside(i)] === Tile.Land
      collect(landings, step, side, (i) => edge(i) && exit(i))
      collect(rails, step, side, (i) => edge(i) && !exit(i))
    }
  }
  return { boards, rails, landings }
}

const wood = ['#b78d60', '#c09769', '#b5895c', '#bc9062']

export function paintBridges(c: Ctx, map: Terrain, pitch: number) {
  if (!map.bridgeAxis.size) return
  const compact = pitch < 16
  const { boards, rails, landings } = bridgeRuns(map)
  function box(color: string, x: number, y: number, w: number, h: number) {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  const height = compact ? 1 : 2
  for (const i of map.bridgeAxis.keys()) {
    const x = (i % W) * pitch,
      y = Math.floor(i / W) * pitch
    box('#14373d88', x + SHADOW.x * height, y + SHADOW.y * height, pitch, pitch)
  }

  // In local coordinates x runs along the board or rail. Transpose the
  // axes for vertical runs so the lit edge always faces up or left.
  function paint(runs: Run[], draw: (length: number, run: Run) => void) {
    for (const run of runs) {
      c.save()
      c.translate((run.start % W) * pitch, Math.floor(run.start / W) * pitch)
      if (run.step === W) c.transform(0, 1, 1, 0, 0, 0)
      draw(run.length * pitch, run)
      c.restore()
    }
  }

  paint(boards, (width, { start }) => {
    if (compact) {
      box('#c9a472', 0, 0, width, pitch)
      for (let y = 2; y < pitch; y += 3) box('#b99062', 0, y, width, 1)
      return
    }
    box('#805c40', 0, 0, width, pitch)
    const random = stream(start, 764)
    for (let y = 0; y < pitch;) {
      const remaining = pitch - y
      const depth = remaining <= 5 ? remaining : Math.min(remaining - 3, 3 + Math.floor(random() * 3))
      box(wood[Math.floor(random() * wood.length)], 0, y, width, depth - 1)
      box('#d6ae7c', 0, y, width, 1)
      const x = 5 + Math.floor(random() * (width - 14))
      box('#89512f66', x, y + depth - 2, 2 + Math.floor(random() * 4), 1)
      box('#ffe2a659', Math.floor(random() * (width - 7)), y + 1, 4, 1)
      for (const end of [4, width - 5]) box('#69442a99', end, y + 1, 1, 1)
      y += depth
    }
  })

  paint(landings, (width, { side }) => {
    const y = side === 1 ? pitch : 0
    if (compact) return box('#ab8254', 0, y, width, side)
    // Taper the sill onto the beach by a few pixels.
    box('#64472d55', 3, y, width - 6, side * 5)
    box('#775137', 1, y, width - 2, side * 3)
    box('#c99e6d', 2, y, width - 4, side * 2)
    box('#e1bd88', 3, y, width - 6, side)
    box('#d2ae7b88', 6, y + side * 3, width - 12, side * 2)
  })

  paint(rails, (length, { side, step }) => {
    const y = side === 1 ? pitch - 1 : 1
    if (compact) return box('#674936', 0, y, length, side)
    box('#56382066', 0, y - side * 3, length, side * 3)
    box('#503924', 0, y - 1, length, 3)
    box('#95653a', 0, y, length, 1)
    box('#e3bd86', 0, y - 1, length, 1)
    const gaps = Math.max(1, Math.round((length - 4) / 26))
    for (let k = 0; k <= gaps; k++) {
      const x = 2 + Math.round((k * (length - 4)) / gaps)
      c.save()
      c.translate(x, y)
      if (step === W) c.transform(0, 1, 1, 0, 0, 0)
      box('#38271955', 0, 0, 4, 3)
      box('#493425', -2, -3, 4, 6)
      box('#91613e', -1, 0, 2, 2)
      box('#f0d09a', -2, -3, 3, 2)
      box('#bd8853', -1, -2, 2, 1)
      c.restore()
    }
  })
}
