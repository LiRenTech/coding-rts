import type { Kind } from '../../game/catalog'
import { dark, light, steel, white, yellow, type MobilePen } from './pen'

export function weaponsArt(kind: Kind, pen: MobilePen) {
  const { b, barrel, top, paint, mid, dk, hi, pair, deck, glass } = pen
  if (barrel) {
    if (kind === 'aaTank') {
      pair(-6, 2, 16, 6)
      pair(-5, 3, 14, 4, steel)
      pair(-3, 4, 14, 2, white)
      pair(9, 4, 3, 2, '#f06645')
    } else if (kind === 'artillery') {
      b(-3, -2, 21, 4)
      b(-2, -1, 19, 2, light)
      b(13, -3, 5, 6)
      b(14, -2, 3, 4, steel)
      b(5, -2, 3, 4, yellow)
    } else if (kind === 'cruiser') {
      pair(1, 1, 13, 5)
      pair(2, 2, 11, 3, white)
      pair(10, 2, 3, 3, '#d56851')
    } else if (kind === 'heavy') {
      b(0, -3, 17, 6)
      b(1, -2, 15, 4, steel)
      b(1, -2, 15, 1, light)
      b(1, 1, 15, 1, dark)
      b(12, -4, 5, 8)
      b(13, -3, 3, 6, dark)
      b(13, -3, 3, 4, steel)
      b(13, -3, 3, 1, light)
    } else {
      for (const y of kind === 'tank' ? [0] : [-2, 2]) {
        b(0, y - 2, 17, 4)
        b(1, y - 1, 15, 2, light)
        b(12, y - 1, 2, 2, dark)
        b(14, y - 1, 2, 2, steel)
      }
    }
  }
  if (top && kind === 'aaTank') {
    deck(-8, 14, 4, paint)
    b(-5, -2, 4, 4, dark)
    b(-4, -1, 2, 2, glass)
  } else if (top && kind === 'artillery') {
    deck(-9, 13, 6, paint)
    pair(-7, 2, 9, 2, dk)
    b(-6, -1, 5, 2, steel)
  } else if (top) {
    const r = kind === 'tank' ? 5 : 6
    pair(-r, 0, 2 * r, r - 2)
    pair(1 - r, r - 2, 2 * r - 2, 1)
    pair(2 - r, r - 1, 2 * r - 4, 1)
    pair(1 - r, 0, 2 * r - 2, r - 2, paint)
    pair(2 - r, r - 2, 2 * r - 4, 1, hi)
    b(-3, -2, 4, 4, mid)
    b(-2, -1, 2, 2, light)
    b(r - 2, -2, 1, 4, dk)
  }
}
