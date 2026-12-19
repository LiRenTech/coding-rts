import type { Kind } from '../../game/catalog'
import { dark, light, steel, white, yellow, TRACK_PITCH, chassisHalfSize, type MobilePen } from './pen'

export function landArt(kind: Kind, pen: MobilePen, leftTrack: number, rightTrack: number) {
  const { b, body, paint, mid, hi, pair, deck } = pen
  if (kind === 'builder') {
    // Helmet crown, shoulders, tool pack and a hammer in the right hand.
    pair(-9, 1, 6, 4)
    deck(-7, 11, 7, mid)
    pair(-4, 5, 8, 4)
    pair(-3, 5, 6, 3, paint)
    pair(-2, 7, 3, 1, hi)
    pair(3, 5, 4, 3)
    pair(3, 5, 3, 2, yellow)
    b(6, 5, 4, 2)
    b(7, 3, 4, 7)
    b(8, 4, 2, 5, light)
    pair(-4, 0, 11, 3)
    pair(-3, 3, 9, 2)
    pair(-1, 5, 5, 1)
    pair(-3, 0, 9, 3, yellow)
    pair(-2, 3, 7, 1, yellow)
    pair(0, 4, 4, 1, '#bc8641')
    b(6, -4, 2, 8)
    b(5, -3, 2, 6, '#d19742')
    b(-2, -1, 6, 2, '#f5df9a')
  } else {
    if (body) {
      const s = chassisHalfSize(kind)
      for (const [y, offset] of [
        [-s, leftTrack],
        [s - 4, rightTrack],
      ]) {
        b(-s, y, 2 * s, 4)
        for (let x = 1 - s; x < s - 1; x++) {
          const link = (x + s - 1 - offset + TRACK_PITCH) % TRACK_PITCH
          b(x, y + 1, 1, 2, link === 0 ? '#98a4a5' : link === 1 ? steel : dark)
        }
      }
      deck(-s, 2 * s, s - 3, mid)
      pair(2 - s, s - 5, 2 * s - 4, 1, paint)
      for (let x = 1 - s; x <= -5; x += 2) b(x, -3, 1, 6, dark)
      pair(s - 3, 2, 2, 1, white)
    }
  }
}
