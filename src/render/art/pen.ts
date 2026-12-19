import type { Kind } from '../../game/catalog'
import { colors } from '../../game/model'
import { canvas, rect } from '../drawing'

export const TRACK_PITCH = 4

export type LayerArt = 'whole' | 'body' | 'barrel' | 'top'
export function chassisHalfSize(kind: Kind) {
  return kind === 'heavy' ? 11 : 9
}
export const ink = '#182530',
  dark = '#33414b',
  steel = '#73818a',
  light = '#c3cdcb',
  white = '#f0f2dc',
  yellow = '#e8bf62'

export function sprite(side: number, p: number, part: LayerArt) {
  // These small, static sprites are read as pixels for portraits and debris.
  const c = canvas(side, side, { willReadFrequently: true })
  const paint = colors[p]
  const shade = (k: number) =>
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.min(255, Math.round(parseInt(paint.slice(i, i + 2), 16) * k))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  const mid = shade(0.78),
    dk = shade(0.5),
    hi = shade(1.21)
  const b = (x: number, y: number, w: number, h: number, color = ink) => rect(c, color, x, y, w, h)
  const body = part === 'body' || part === 'whole'
  const barrel = part === 'barrel' || part === 'whole'
  const top = part === 'top' || part === 'whole'
  return { c, b, body, barrel, top, paint, mid, dk, hi }
}

export function mobilePen(p: number, part: LayerArt) {
  const pen = sprite(36, p, part)
  const { c, b } = pen
  // Mobile sprites face +x. Mirror features across the centreline between
  // rows -1 and 0, so neither flank acquires a side wall as the unit turns.
  c.translate(18, 18)
  const pair = (x: number, gap: number, w: number, h: number, color = ink) => {
    b(x, -gap - h, w, h, color)
    b(x, gap, w, h, color)
  }
  const glass = '#91c7cf'
  function deck(x: number, w: number, radius: number, fill: string) {
    b(x, 1 - radius, w, 2 * radius - 2)
    b(x + 1, -radius, w - 2, 2 * radius)
    b(x + 1, 1 - radius, w - 2, 2 * radius - 2, fill)
  }

  return { ...pen, pair, deck, glass }
}
export type MobilePen = ReturnType<typeof mobilePen>
