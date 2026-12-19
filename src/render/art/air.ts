import type { Kind } from '../../game/catalog'
import { dark, light, steel, white, yellow, type MobilePen } from './pen'

export function airArt(kind: Kind, pen: MobilePen) {
  const { c, b, body, barrel, top, paint, mid, dk, hi, pair, deck, glass } = pen
  if (kind === 'heli') {
    if (body) {
      pair(-15, 0, 15, 2)
      pair(-15, 0, 3, 6)
      pair(-14, 1, 1, 4, paint)
      b(-14, -1, 12, 2, mid)
      pair(-11, 0, 1, 1, yellow)
      pair(-4, 4, 7, 4)
      pair(-3, 5, 5, 2, mid)
      pair(-5, 7, 10, 2)
      pair(-4, 7, 7, 1, steel)
      pair(3, 7, 1, 1, light)
      deck(-7, 18, 5, paint)
      pair(-5, 2, 7, 1, dk)
      pair(-5, 3, 6, 1, hi)
      deck(3, 10, 4, dark)
      pair(5, 0, 5, 3, '#4d7886')
      pair(8, 0, 3, 2, glass)
      pair(5, 2, 4, 1, glass)
      b(4, -1, 6, 2, dark)
    }
    if (barrel) {
      b(10, -2, 6, 4)
      b(11, -1, 4, 2, steel)
      b(14, -1, 1, 2, light)
    }
    if (top) {
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2)
        b(0, -1, 17, 2, '#152632d6')
        b(3, -1, 3, 2, steel)
        b(14, -1, 2, 2, '#ead080ed')
      }
      deck(-3, 6, 3, steel)
      b(-1, -1, 2, 2, light)
    }
  } else if (kind === 'bombPlane') {
    for (let row = 0; row <= 16; row++) {
      const nose = 15 - Math.floor(row * 1.24)
      const tail = -5 - Math.floor(row * 0.55) + (row % 7 < 3 ? 0 : 2)
      pair(tail, row, nose - tail, 1)
      if (row < 16) {
        pair(tail + 1, row, nose - tail - 3, 1, dark)
        pair(nose - 4, row, 3, 1, paint)
      }
    }
    pair(-12, 14, 4, 1, yellow)
    pair(-10, 5, 11, 4)
    pair(-9, 6, 9, 2, steel)
    pair(-9, 6, 2, 2, yellow)
    deck(-9, 21, 5, mid)
    pair(-8, 2, 11, 1, paint)
    deck(4, 8, 3, dark)
    pair(8, 0, 2, 2, glass)
    pair(-6, 0, 8, 2, dark)
    pair(-5, 1, 5, 1, yellow)
  } else if (kind === 'bomber' || kind === 'jet') {
    const bomber = kind === 'bomber'
    if (body) {
      // The bomber has broad swept wings, the interceptor a narrow delta.
      const span = bomber ? 15 : 13
      for (let y = 3; y < span; y++) {
        const nose = (bomber ? 11 : 9) - y
        const rear = -5 - Math.floor(y * (bomber ? 0.36 : 0.26))
        pair(rear, y, nose - rear, 1)
        if (y === span - 1) continue
        pair(rear + 1, y, nose - rear - 2, 1, mid)
        pair(nose - 3, y, 2, 1, y === span - 2 ? light : paint)
      }
      pair(-15, 7, 5, 2)
      pair(-14, 5, 6, 2)
      pair(-13, 3, 7, 2)
      pair(-13, 6, 3, 2, mid)
      pair(-12, 4, 3, 2, paint)
      pair(-14, 1, 8, 4)
      pair(-13, 2, 4, 2, steel)
      pair(-13, 2, 1, 2, yellow)
      deck(-10, 21, 4, paint)
      pair(-9, 2, 8, 1, dk)
      pair(-4, 4, 5, 1, hi)
      b(-7, -1, 10, 2, hi)
      pair(10, 0, 4, 3)
      pair(14, 0, 2, 2)
      pair(16, 0, 1, 1)
      pair(10, 0, 3, 2, paint)
      pair(13, 0, 2, 1, hi)
      deck(2, 9, 3, dark)
      b(5, -2, 3, 4, '#507b88')
      b(8, -1, 2, 2, glass)
    }
    if (bomber) {
      // Separate launch rails, centred on the two lateral projectile ports.
      const rail = (y: number) => {
        b(-7, y, 12, 5)
        b(5, y + 1, 1, 3)
        b(-6, y + 1, 11, 3, light)
        b(-5, y + 1, 2, 3, steel)
        b(-2, y + 2, 5, 1, white)
        b(3, y + 1, 2, 3, '#d56851')
        b(5, y + 2, 1, 1, '#d56851')
      }
      if (barrel) rail(-10)
      if (top) rail(5)
    }
  }
}
