import { isFactory, isTower, type Kind } from '../../game/catalog'
import { poly } from '../drawing'
import { mineOverlay, paintMine } from '../mine'
import { ink, dark, light, steel, white, yellow, sprite, type LayerArt } from './pen'

export function buildingArt(kind: Kind, p: number, part: LayerArt) {
  const side = isTower(kind) ? 32 : kind === 'mine' ? 48 : 64
  const pen = sprite(side, p, part)
  const { c, b, body, barrel, top, paint, mid, dk, hi } = pen
  const shape = (color: string, ...points: number[]) => poly(c, color, points)
  // Fixed buildings retain their foundations. The rotating gun housings
  // have a flat rim on all four edges so no wall rotates with the weapon.
  function housing(x: number, y: number, w: number, h: number, fill: string, rim: string) {
    b(x + 1, y, w - 2, h)
    b(x, y + 1, w, h - 2)
    b(x + 1, y + 1, w - 2, h - 2, fill)
    for (const edge of [x + 1, x + w - 2]) b(edge, y + 2, 1, h - 4, rim)
  }
  function panel(x: number, y: number, w: number, h: number, top: string, front: string, lite: string) {
    b(x + 1, y, w - 2, h + 3)
    b(x, y + 1, w, h + 1)
    b(x + 1, y + 2, w - 2, h, front)
    b(x + 1, y + 1, w - 2, h - 2, top)
    b(x + 2, y + 1, w - 4, 1, lite)
    b(x + 1, y + 2, 1, h - 4, lite)
    b(x + 2, y + h - 1, w - 4, 1, '#23313e77')
  }
  if (kind === 'hq' && part !== 'body') {
    if (body) c.drawImage(buildingArt(kind, p, 'body'), 0, 0)
    c.translate(32, 32)
    if (barrel) {
      b(-2, -30, 5, 30)
      b(-1, -29, 3, 24, steel)
      b(-1, -29, 1, 23, light)
      b(-3, -31, 7, 6)
      b(-2, -30, 5, 3, dark)
      b(-2, -30, 2, 3, light)
      housing(-3, -17, 7, 13, dark, steel)
      b(-2, -14, 5, 2, yellow)
    }
    if (top) {
      shape(ink, -9, -5, -5, -9, 5, -9, 10, -4, 10, 5, 5, 10, -5, 10, -9, 6)
      housing(-7, -7, 15, 15, mid, hi)
      housing(-4, -8, 9, 13, dark, steel)
      b(-2, -6, 5, 2, '#a1d6df')
      b(-2, -6, 2, 1, white)
      shape(white, -3, 1, 0, -1, 4, 1, 4, 3, 0, 1, -3, 3)
      b(6, -5, 3, 7)
      b(6, -5, 2, 2, '#ff7755')
    }
    return c.canvas
  }
  if (isTower(kind)) {
    c.translate(16, 16)
    if (body) {
      // A 32 px tile pair. Leave room for the rim and the shadow, even
      // when neighbouring emplacements share an edge.
      const plinth = (r: number, cut: number, color: string) => {
        for (let y = 0; y < r; y++) {
          const w = r - Math.max(0, y + cut + 1 - r)
          b(-w, -y - 1, 2 * w, 1, color)
          b(-w, y, 2 * w, 1, color)
        }
      }
      const r = kind === 'turret' ? 12 : 14
      plinth(r, 5, ink)
      plinth(r - 1, 4, steel)
      plinth(r - 2, 4, dark)
      plinth(r - 4, 4, ink)
      for (const side of [-1, 1]) {
        const x = side === -1 ? -r : r - 4
        housing(x, -5, 4, 10, mid, paint)
        b(x + 1, -2, 2, 4, hi)
        for (const y of [2 - r, r - 4]) {
          b(side * (r - 6) - 1, y, 2, 2)
          b(side * (r - 6) - 1, y, 2, 1, light)
        }
      }
      for (const x of [-4, -1, 2]) b(x, r - 3, 2, 1, yellow)
    }
    if (kind === 'turret') {
      if (barrel) {
        // Three slim tubes, one retaining band.
        b(-5, -13, 10, 12)
        for (const x of [-4, -1, 2]) {
          b(x, -14, 2, 10)
          b(x, -13, 2, 8, steel)
          b(x, -13, 1, 8, light)
        }
        b(-5, -11, 10, 3)
        b(-4, -10, 8, 1, steel)
      }
      if (top) {
        housing(-7, -5, 14, 12, paint, hi)
        housing(-5, -6, 10, 6, dark, steel)
        for (const x of [-3, 0, 3]) b(x, -5, 1, 3)
        b(-4, 1, 8, 3)
        b(-3, 2, 5, 1, '#9bd2dc')
        b(-4, 5, 8, 1, mid)
        b(5, -4, 4, 9)
        for (const y of [-3, 0, 3]) b(6, y, 2, 1, yellow)
      }
    } else if (kind === 'cannon') {
      if (barrel) {
        // Wide muzzle brake, reinforced shaft and a brass recoil collar.
        b(-3, -13, 6, 15)
        b(-2, -12, 4, 12, steel)
        b(-1, -12, 2, 11, light)
        b(-5, -15, 10, 4)
        b(-4, -14, 8, 2, light)
        b(-2, -14, 4, 1, dark)
        for (const x of [-4, 3]) b(x, -13, 1, 1, steel)
        b(-4, -6, 8, 4)
        b(-3, -5, 6, 2, yellow)
        b(-2, -5, 4, 1, white)
      }
      if (top) {
        housing(-8, -2, 16, 12, paint, hi)
        for (const x of [-10, 5]) {
          housing(x, -4, 5, 11, dark, steel)
          b(x + 1, -3, 3, 4, mid)
          for (const y of [2, 4]) b(x + 1, y, 3, 1, light)
        }
        housing(-5, -2, 10, 8, mid, paint)
        b(-3, 0, 6, 4)
        b(-2, 1, 4, 1, '#9bd2dc')
        b(-3, 7, 6, 1, white)
      }
    } else {
      if (barrel) {
        // The two racks carry three individual missiles apiece.
        for (const base of [-12, 1]) {
          housing(base, -8, 11, 17, dark, steel)
          for (const x of [base + 2, base + 5, base + 8]) {
            const edge = base < 0 ? x : x - 1
            b(x - 1, -9, 3, 16)
            b(x, -11, 1, 4, '#ed9c78')
            b(edge, -9, 2, 3, '#d56851')
            b(edge, -6, 2, 11, white)
            b(x, -6, 1, 11, light)
          }
          for (const y of [-4, 3]) {
            b(base, y, 11, 3)
            b(base + 1, y + 1, 9, 1, paint)
          }
          b(base + 1, 6, 9, 2, mid)
        }
      }
      if (top) {
        housing(-2, -7, 4, 15, mid, paint)
        b(-1, -5, 2, 5)
        b(-1, -4, 2, 2, '#9bd2dc')
        b(-1, 3, 2, 2, yellow)
      }
    }
    return c.canvas
  }
  if (kind === 'mine') {
    c.translate(24, 24)
    paintMine(c, pen)
    if (part === 'whole') c.drawImage(mineOverlay('machinery', -1), -24, -24)
    return c.canvas
  }
  const factory = isFactory(kind)
  // Keep the tall factory roofs and foundations centred in the three-tile preview.
  c.translate(32, factory ? 31 : 34)
  const size = kind === 'hq' ? 24 : 21
  panel(-size, -size + 6, size * 2, 2 * size - 6, steel, dark, light)
  b(-size + 2, -size + 8, 2 * size - 4, 2 * size - 10, '#56606a')
  for (let i = -size + 3; i < size - 4; i += 6) b(i, size - 3, 3, 2, yellow)
  if (kind === 'hq') {
    panel(-22, -15, 44, 29, dark, ink, steel)
    for (const x of [-23, 13]) {
      panel(x, -12, 10, 28, steel, dark, light)
      panel(x, -14, 10, 13, mid, dk, hi)
      b(x + 2, -11, 6, 6, paint)
      b(x + 2, 4, 6, 8, dark)
      for (let j = 0; j < 3; j++) b(x + 3, 5 + 2 * j, 4, 1, steel)
    }
    b(-13, 3, 26, 14)
    b(-10, 5, 20, 11, steel)
    b(-8, 7, 16, 11)
    for (let j = 0; j < 4; j++) b(-7, 8 + j * 2, 14, 1, dark)
    b(-12, 9, 2, 4, yellow)
    b(10, 9, 2, 4, yellow)
    panel(-16, -21, 32, 24, steel, dark, white)
    b(-13, -1, 26, 4)
    for (let i = -12; i < 12; i += 5) b(i, 0, 4, 2, '#a1d6df')
    panel(-14, -22, 28, 18, paint, dk, hi)
    b(-10, -19, 20, 12, mid)
    b(-9, -18, 18, 10, paint)
    for (const stripe of [-11, 7]) {
      b(stripe, -18, 4, 2, white)
      b(stripe, -14, 4, 2, white)
    }
    b(-20, -28, 2, 18)
    b(-19, -27, 1, 16, light)
    b(-21, -29, 4, 3)
    b(-20, -29, 2, 2, '#ff714d')
    b(9, -32, 2, 12)
    b(10, -32, 1, 11, light)
    shape(dk, 11, -32, 17, -32, 22, -30, 27, -30, 27, -22, 22, -22, 17, -24, 11, -24)
    shape(paint, 11, -32, 17, -32, 22, -30, 27, -30, 27, -24, 22, -24, 17, -26, 11, -26)
    b(11, -32, 6, 1, hi)
  } else if (kind === 'repairTower') {
    for (const side of [-19, 10]) {
      panel(side, -12, 9, 26, mid, dk, hi)
      panel(side + 1, -15, 7, 10, paint, dark, light)
      for (const vent of [1, 4, 7]) b(side + 2, vent, 5, 2, dark)
    }
    panel(-11, -9, 22, 21, dark, ink, steel)
    panel(-9, -8, 18, 17, paint, dk, hi)
    b(-6, 4, 12, 4)
    for (const lamp of [-5, -1, 3]) b(lamp, 5, 2, 2, '#75f7be')
    panel(-13, -23, 26, 23, paint, dk, hi)
    housing(-10, -21, 20, 19, '#183e41', dark)
    b(-3, -19, 6, 15, '#63e9b0')
    b(-8, -14, 16, 5, '#63e9b0')
    b(-2, -18, 4, 12, '#dcffe5')
    b(-7, -13, 14, 3, '#dcffe5')
  } else if (factory) {
    panel(-18, -13, 36, 24, steel, ink, light)
    if (kind === 'airfield') {
      panel(-16, -15, 32, 27, dark, ink, paint)
      for (const x of [-9, 5]) b(x, -10, 4, 17, white)
      b(-5, -4, 10, 4, white)
      b(-14, 10, 28, 2, paint)
    } else {
      b(-16, 0, 30, 15)
      b(-14, 1, 26, 13, steel)
      b(-12, 3, 22, 12)
      for (let j = 0; j < 4; j++) b(-11, 3 + j * 2, 20, 1, dark)
      for (let j = 0; j < 6; j++) {
        b(-12 + j * 4, 1, 2, 2, yellow)
        b(-12 + j * 4, 3, 2, 1, ink)
      }
      panel(-19, -15, 36, 16, paint, dk, hi)
      for (let j = 0; j < 6; j++) {
        b(-16 + j * 5, -12, 2, 10, mid)
        b(-15 + j * 5, -12, 1, 10, hi)
      }
      for (const x of [5, 12]) {
        b(x, -23, 6, 14)
        b(x + 1, -21, 4, 11, steel)
        b(x + 1, -19, 4, 3, light)
        b(x + 1, -15, 4, 2, paint)
      }
      if (kind === 'port') for (const x of [-19, 13]) panel(x, 4, 6, 18, '#bf8852', dark, yellow)
    }
  }
  return c.canvas
}
