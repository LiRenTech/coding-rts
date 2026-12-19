import type { Kind } from '../../game/catalog'
import { dark, light, steel, yellow, type MobilePen } from './pen'

export function seaArt(kind: Kind, pen: MobilePen) {
  const { b, body, barrel, top, paint, mid, dk, hi, pair, deck, glass } = pen
  if (kind === 'builderShip') {
    // Twin pontoons, an enclosed wheelhouse and the jib over the foredeck.
    pair(-15, 3, 27, 6)
    pair(12, 4, 3, 4)
    pair(15, 5, 1, 2)
    pair(-14, 4, 25, 4, paint)
    pair(-12, 7, 21, 1, hi)
    pair(11, 5, 3, 2, light)
    deck(-13, 24, 6, steel)
    deck(-11, 10, 5, paint)
    b(-6, -4, 4, 8)
    b(-5, -3, 2, 6, glass)
    deck(-1, 7, 4, yellow)
    b(3, -2, 12, 4)
    b(3, -1, 11, 2, yellow)
    b(11, -3, 3, 6)
    b(12, -2, 1, 4, light)
  } else if (kind === 'sub') {
    const deep = '#062638'
    pair(-16, 0, 4, 6, deep)
    pair(-14, 0, 31, 2, deep)
    pair(-11, 2, 27, 2, deep)
    pair(-7, 4, 20, 1, deep)
    pair(3, 4, 3, 3, deep)
    pair(-8, 0, 21, 2, '#10384a')
    pair(-3, 0, 8, 3, deep)
    pair(-1, 0, 3, 2, mid)
    b(-10, -3, 8, 1, '#85cdd735')
    b(6, 2, 6, 1, '#85cdd730')
  } else if (kind === 'destroyer') {
    if (body) {
      for (let row = 0; row < 6; row++) {
        const length = 34 - row * 3
        pair(-16, row, length, 1)
        if (row < 5) pair(-15, row, length - 4, 1, row === 4 ? paint : steel)
      }
      deck(-14, 10, 4, dark)
      pair(-12, 1, 5, 1, yellow)
      pair(5, 2, 4, 1, light)
    }
    if (barrel) {
      b(1, -2, 15, 4)
      b(2, -1, 13, 2, light)
      b(11, -1, 2, 2, dark)
    }
    if (top) {
      deck(-5, 11, 5, paint)
      pair(-3, 0, 4, 2, dk)
      b(2, -2, 2, 4, glass)
    }
  } else {
    if (body) {
      // Taper the bow by the same amount on both sides of the waterline.
      const bow = [18, 17, 15, 13, 11, 8, 5, 1]
      for (let y = 0; y < bow.length; y++) {
        const stern = -16 + Math.max(0, y - 3)
        pair(stern, y, bow[y] - stern, 1)
        if (y < bow.length - 1) pair(stern + 1, y, bow[y + 1] - stern - 1, 1, steel)
      }
      pair(-11, 6, 11, 1, light)
      pair(-13, 4, 15, 1, mid)
      deck(-13, 10, 4, dark)
      for (const x of [-11, -8]) b(x, -2, 2, 4, steel)
      pair(5, 2, 4, 1, light)
    }
  }
}
