import { building, isTower, trackedVehicle, type Kind } from '../game/catalog'
import { colors } from '../game/model'
import { canvas, rect, poly } from './ground'
import { mineOverlay, paintMine } from './mine'

export const TRACK_PITCH = 4

export type LayerArt = 'whole' | 'body' | 'barrel' | 'top'
export function chassisHalfSize(kind: Kind) {
  return kind === 'heavy' ? 11 : 9
}

export function spriteScale(kind: Kind) {
  if (isTower(kind) || kind === 'mine') return 1
  if (kind === 'builder') return 0.55
  if (kind === 'jet') return 0.72
  if (kind === 'destroyer') return 0.9
  return kind === 'hq' ? 1.23 : building(kind) ? 1.02 : kind === 'tank' ? 0.95 : 1.03
}

const ink = '#182530',
  dark = '#33414b',
  steel = '#73818a',
  light = '#c3cdcb',
  white = '#f0f2dc',
  yellow = '#e8bf62'

function sprite(side: number, p: number, part: LayerArt) {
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

export function art(kind: Kind, p: number, part: LayerArt = 'whole', leftTrack = 0, rightTrack = 0) {
  const large = building(kind)
  const side = isTower(kind) ? 32 : kind === 'mine' ? 48 : large ? 64 : 36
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
    if (body) c.drawImage(art(kind, p, 'body'), 0, 0)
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
  if (large) {
    const factory = kind === 'factory' || kind === 'port' || kind === 'airfield'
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
  return unitArt(kind, pen, leftTrack, rightTrack)
}

function unitArt(kind: Kind, pen: ReturnType<typeof sprite>, leftTrack: number, rightTrack: number) {
  const { c, b, body, barrel, top, paint, mid, dk, hi } = pen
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
  } else if (kind === 'builderShip') {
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
  } else if (kind === 'heli') {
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
    if (body && trackedVehicle(kind)) {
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
    } else if (body) {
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
  return c.canvas
}

// Only the small worker needs a closer crop in the menu.
export function portrait(kind: Kind, p: number) {
  const image = art(kind, p)
  if (kind === 'builder') {
    const c = canvas(22, 22)
    c.drawImage(image, -7, -7)
    return c.canvas
  }
  return image
}

// Compact symbols have an opaque outline for legibility on both water and grass.
export function strategicIcon(k: Kind, p: number) {
  const c = canvas(32, 32),
    ink = '#102333',
    team = colors[p]
  c.translate(16, 16)
  function shape(coords: number[], color = team) {
    c.beginPath()
    c.moveTo(coords[0], coords[1])
    for (let i = 2; i < coords.length; i += 2) c.lineTo(coords[i], coords[i + 1])
    c.closePath()
    c.lineJoin = 'round'
    c.strokeStyle = ink
    c.lineWidth = 5
    c.stroke()
    c.fillStyle = color
    c.fill()
  }
  switch (k) {
    case 'hq':
      shape([-13, -7, 0, -13, 13, -7, 13, 8, 0, 14, -13, 8])
      for (const y of [-5, 2]) poly(c, ink, [-8, y, 0, y - 4, 8, y, 8, y + 4, 0, y, -8, y + 4])
      break
    case 'mine':
      shape([-12, 0, 0, -12, 12, 0, 0, 12], '#e4b657')
      rect(c, '#fff6b5', -5, -5, 7, 5)
      break
    case 'repairTower':
      shape([-12, -12, 12, -12, 12, 12, -12, 12])
      rect(c, ink, -9, -4, 18, 8)
      rect(c, ink, -4, -9, 8, 18)
      rect(c, '#87ffca', -7, -2, 14, 4)
      rect(c, '#87ffca', -2, -7, 4, 14)
      break
    case 'factory':
    case 'airfield':
    case 'port':
      shape([-12, -11, 12, -11, 12, 11, -12, 11])
      if (k === 'factory') {
        for (const x of [-7, -1, 5]) rect(c, ink, x, -6, 3, 12)
      } else if (k === 'airfield') {
        rect(c, ink, -8, -7, 4, 14)
        rect(c, ink, 4, -7, 4, 14)
        rect(c, ink, -6, -2, 12, 4)
      } else poly(c, ink, [-9, 0, 0, 5, 9, 0, 7, 5, 0, 8, -7, 5])
      break
    case 'heli':
    case 'jet':
    case 'bomber':
      shape([0, -13, 13, 10, 0, 5, -13, 10])
      break
    case 'bombPlane':
      shape([0, -12, 13, 5, 13, 11, 0, 6, -13, 11, -13, 5])
      rect(c, ink, -2, -3, 4, 7)
      break
    case 'sub':
      shape([-13, 0, -7, -6, 8, -6, 13, 0, 8, 6, -7, 6], '#143848')
      rect(c, team, -6, -2, 12, 4)
      break
    case 'destroyer':
      shape([-13, -5, 13, -5, 7, 7, -7, 7])
      rect(c, ink, -2, -12, 4, 13)
      break
    case 'ship':
    case 'cruiser':
      shape([-13, -3, -5, -3, -5, -10, 5, -10, 5, -3, 13, -3, 7, 8, -7, 8])
      break
    case 'builder':
      shape([-10, 12, -10, 3, -4, -2, 4, -2, 10, 3, 10, 12])
      shape([-11, -3, -7, -11, 0, -13, 7, -11, 11, -3], '#e8bf62')
      break
    case 'builderShip':
      shape([-13, -6, 13, -6, 7, 10, -7, 10])
      rect(c, ink, -8, -9, 16, 8)
      rect(c, ink, -4, -3, 8, 12)
      rect(c, '#e8bf62', -6, -7, 12, 4)
      rect(c, '#e8bf62', -2, -3, 4, 10)
      break
    case 'aaTank':
      shape([-12, -8, 12, -8, 12, 9, -12, 9])
      for (const offset of [-7, 3]) rect(c, ink, offset, -12, 4, 16)
      break
    case 'artillery':
      shape([-12, -4, 12, -4, 12, 11, -12, 11])
      rect(c, ink, -3, -14, 6, 18)
      break
    case 'tank':
    case 'heavy':
      shape([-12, -8, 12, -8, 12, 8, -12, 8])
      if (k === 'heavy') rect(c, ink, -6, -3, 12, 6)
      break
    case 'turret':
      shape([-12, -4, -5, -12, 5, -12, 12, -4, 12, 6, 5, 12, -5, 12, -12, 6])
      for (const x of [-7, -2, 3]) rect(c, ink, x, -6, 4, 12)
      break
    case 'cannon':
      shape([-12, 1, -5, 1, -5, -13, 5, -13, 5, 1, 12, 1, 12, 11, -12, 11])
      rect(c, ink, -7, 4, 14, 4)
      break
    case 'aa':
      shape([-13, -3, -7, -13, 0, -3, 7, -13, 13, -3, 13, 11, -13, 11])
      rect(c, ink, -2, -4, 4, 11)
      rect(c, ink, -10, 3, 20, 4)
  }
  return c.canvas
}
