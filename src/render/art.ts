import { building, type Kind } from '../game/catalog'
import { colors } from '../game/model'
import { canvas, rect, poly } from './ground'

export type LayerArt = 'whole' | 'body' | 'barrel' | 'top'
export function chassisHalfSize(kind: Kind) {
  return kind === 'heavy' ? 11 : 9
}

export function spriteScale(kind: Kind) {
  if (kind === 'builder') return 0.55
  return kind === 'hq'
    ? 1.23
    : kind === 'mine'
      ? 0.98
      : building(kind)
        ? 1.02
        : kind === 'tank'
          ? 0.95
          : 1.03
}

export function art(kind: Kind, p: number, part: LayerArt = 'whole') {
  const large = building(kind)
  const side = kind === 'cannon' && (part === 'barrel' || part === 'whole') ? 84 : large ? 64 : 36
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
    hi = shade(1.32)
  const ink = '#182530',
    dark = '#33414b',
    steel = '#73818a',
    light = '#c3cdcb',
    white = '#f0f2dc',
    yellow = '#ffd351'
  const b = (x: number, y: number, w: number, h: number, color = ink) => rect(c, color, x, y, w, h)
  const shape = (color: string, ...points: number[]) => poly(c, color, points)
  function panel(x: number, y: number, w: number, h: number, top: string, front: string, lite: string) {
    b(x + 1, y, w - 2, h + 3)
    b(x, y + 1, w, h + 1)
    b(x + 1, y + 2, w - 2, h, front)
    b(x + 1, y + 1, w - 2, h - 2, top)
    b(x + 2, y + 1, w - 4, 1, lite)
    b(x + 1, y + 2, 1, h - 4, lite)
    b(x + 2, y + h - 1, w - 4, 1, '#23313e77')
  }
  const body = part === 'body' || part === 'whole'
  const barrel = part === 'barrel' || part === 'whole'
  const top = part === 'top' || part === 'whole'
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
      panel(-3, -17, 7, 13, dark, ink, steel)
      b(-2, -14, 5, 2, yellow)
    }
    if (top) {
      shape(ink, -9, -5, -5, -9, 5, -9, 10, -4, 10, 5, 5, 10, -5, 10, -9, 6)
      panel(-7, -7, 15, 13, mid, dk, hi)
      panel(-4, -8, 9, 12, dark, ink, steel)
      b(-2, -6, 5, 2, '#8ef4ff')
      b(-2, -6, 2, 1, white)
      shape(white, -3, 1, 0, -1, 4, 1, 4, 3, 0, 1, -3, 3)
      b(6, -5, 3, 7)
      b(6, -5, 2, 2, '#ff7755')
    }
    return c.canvas
  }
  if (kind === 'turret' || kind === 'cannon' || kind === 'aa') {
    c.translate(side / 2, side / 2)
    if (body) {
      // Chamfered rotating plinth, broad outriggers on the heavier emplacements.
      const w = kind === 'turret' ? 15 : kind === 'aa' ? 20 : 19
      const slab = (y: number, width: number, h: number, color: string) =>
        shape(
          color,
          -width + 6,
          y - h,
          width - 6,
          y - h,
          width,
          y - h + 6,
          width,
          y + h - 6,
          width - 6,
          y + h,
          6 - width,
          y + h,
          -width,
          y + h - 6,
          -width,
          y - h + 6,
        )
      slab(7, w, 14, '#17263088')
      slab(4, w, 15, ink)
      slab(4, w - 2, 13, dark)
      slab(0, w, 15, ink)
      slab(0, w - 2, 13, light)
      slab(1, w - 2, 12, steel)
      slab(1, w - 5, 10, dark)
      for (const side of [-1, 1]) {
        const x = side * (w - 3)
        panel(x - 3, -6, 7, 13, mid, dk, hi)
        b(x - 1, -2, 3, 5, paint)
        for (const y of [-11, 11]) {
          b(side * (w - 8) - 1, y - 1, 3, 3, ink)
          b(side * (w - 8) - 1, y - 1, 2, 1, white)
        }
      }
      for (const x of [-6, -2, 2, 6]) b(x - 1, 15, 2, 2, yellow)
    }
    if (kind === 'turret') {
      if (barrel) {
        // Slender clustered barrels with two dark retaining bands.
        b(-5, -25, 11, 24)
        for (const x of [-4, 0, 4]) {
          b(x - 1, -26, 3, 21)
          b(x - 1, -24, 2, 17, steel)
          b(x - 1, -24, 1, 16, light)
        }
        for (const y of [-23, -15]) {
          b(-6, y, 13, 4)
          b(-5, y + 1, 11, 2, dark)
          b(-4, y + 1, 5, 1, steel)
        }
      }
      if (top) {
        panel(-8, -10, 17, 18, mid, dk, hi)
        panel(-6, -9, 13, 8, dark, ink, steel)
        for (const x of [-4, 0, 4]) b(x - 1, -7, 2, 4, ink)
        panel(-14, -5, 7, 11, paint, dk, hi)
        b(-12, -2, 3, 5, dark)
        panel(8, -6, 7, 12, dark, ink, steel)
        for (let y = -4; y < 6; y += 3) {
          b(9, y, 6, 2, '#c67c23')
          b(10, y, 4, 1, yellow)
        }
        b(-4, 1, 9, 4)
        b(-3, 2, 6, 1, '#89faff')
        b(-5, 6, 11, 1, paint)
      }
    } else if (kind === 'cannon') {
      if (barrel) {
        b(-6, -38, 13, 38)
        b(-4, -36, 9, 30, dark)
        b(-4, -36, 6, 30, steel)
        b(-3, -36, 2, 30, light)
        b(-7, -40, 15, 9)
        b(-5, -39, 11, 6, steel)
        b(-4, -39, 9, 2, ink)
        b(-5, -36, 3, 3, light)
        for (const x of [-7, 5]) b(x, -38, 3, 3, ink)
        b(-5, -30, 11, 4, ink)
        b(-4, -29, 9, 2, yellow)
        panel(-7, -20, 15, 14, steel, dark, light)
        b(-4, -18, 9, 9, mid)
        b(-3, -18, 2, 7, paint)
      }
      if (top) {
        shape(ink, -15, -6, -10, -11, 10, -11, 15, -6, 15, 7, 9, 13, -9, 13, -15, 7)
        panel(-10, -9, 21, 17, paint, dk, hi)
        for (const x of [-15, 9]) {
          panel(x, -9, 7, 16, dark, ink, light)
          b(x + 1, -7, 5, 6, mid)
          for (const y of [0, 3]) b(x + 2, y, 3, 1, steel)
        }
        panel(-6, -6, 13, 9, mid, dk, hi)
        b(-4, -4, 9, 4, dark)
        b(-3, -3, 6, 1, '#a9efff')
        b(-5, 6, 11, 2, white)
      }
    } else {
      if (barrel) {
        // Two three-wide racks. Pale bodies and coral tips remain visible
        // in the small build-menu portrait as well as in the battle view.
        for (const side of [-1, 1]) {
          const base = side === -1 ? -20 : 2
          panel(base, -12, 19, 22, dark, ink, steel)
          for (let j = 0; j < 3; j++) {
            const x = base + 3 + 6 * j
            b(x - 2, -17, 5, 24)
            b(x - 1, -20, 3, 6)
            b(x, -21, 1, 3)
            b(x - 1, -16, 3, 19, light)
            b(x - 1, -14, 2, 12, white)
            b(x - 1, -17, 3, 4, '#ee5b3d')
            b(x, -19, 1, 3, '#ff9471')
            b(x - 1, -5, 3, 3, mid)
            b(x - 1, 1, 3, 4, steel)
          }
          for (const y of [-10, 0]) {
            b(base, y, 19, 4, ink)
            b(base + 1, y, 17, 2, mid)
            b(base + 2, y, 15, 1, hi)
            for (const x of [base + 3, base + 9, base + 15]) b(x - 1, y + 1, 3, 1, dark)
          }
          b(base + 1, 5, 17, 4, paint)
          b(base + 2, 5, 15, 1, hi)
        }
      }
      if (top) {
        panel(-3, -9, 7, 20, mid, dk, hi)
        b(-2, -6, 5, 7, ink)
        b(-1, -5, 3, 4, '#8ae7ef')
        b(-1, 4, 3, 4, yellow)
      }
    }
    return c.canvas
  }
  if (large) {
    const factory = kind === 'factory' || kind === 'port' || kind === 'airfield'
    // Keep the tall factory roofs and foundations centred in the three-tile preview.
    c.translate(32, factory ? 31 : 34)
    const size = kind === 'hq' ? 24 : factory ? 21 : 16
    b(-size + 1, -size + 10, size * 2 + 4, size * 2 - 5, '#172f35a0')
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
      for (let i = -12; i < 12; i += 5) b(i, 0, 4, 2, '#8ef4ff')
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
    } else if (kind === 'mine') {
      shape(ink, -18, 5, -15, -10, -7, -18, 6, -20, 15, -9, 18, 5, 9, 11, -10, 12)
      shape('#69523a', -17, 5, -13, -9, -5, -17, 6, -18, 15, -6, 16, 6, 0, 9)
      for (const [x, y] of [
        [-9, -9],
        [-4, -13],
        [5, -14],
        [10, -7],
        [-14, -2],
        [13, 1],
        [-12, 6],
        [7, 7],
        [12, 11],
      ]) {
        shape('#9d641c', x - 5, y + 2, x - 1, y - 6, x + 4, y - 3, x + 4, y + 3, x - 1, y + 5)
        shape('#ffb523', x - 4, y + 1, x - 1, y - 6, x + 3, y - 3, x + 2, y + 2, x - 2, y + 3)
        b(x - 2, y - 3, 3, 3, '#ffe05b')
        b(x - 1, y - 4, 2, 2, '#fff5bf')
      }
      b(-9, -5, 18, 14)
      b(-10, -5, 20, 3, '#efb361')
      for (const x of [-9, 6]) b(x, -2, 3, 11, '#bc7940')
      b(-7, 8, 14, 3, paint)
      for (const x of [-5, 3]) b(x, 5, 2, 10, light)
    }
    return c.canvas
  }
  c.translate(18, 18)
  if (kind === 'builder') {
    // Upright worker, with team overalls, boots, a hand hammer and a hard hat.
    b(-5, 4, 10, 5)
    b(-5, 8, 4, 2)
    b(2, 8, 4, 2)
    b(-6, -2, 12, 9)
    b(-5, -1, 10, 6, paint)
    b(-5, 3, 10, 2, mid)
    for (const x of [-3, 2]) b(x, 0, 2, 5, hi)
    b(-7, 0, 3, 5)
    b(-6, 1, 2, 3, yellow)
    b(6, -3, 2, 10)
    b(4, -5, 6, 4)
    b(5, -4, 4, 2, light)
    b(4, 2, 4, 3, yellow)
    b(-5, -7, 10, 8)
    b(-3, -5, 7, 5, '#ffbf86')
    b(2, -4, 2, 2)
    b(-6, -9, 11, 5)
    b(-4, -10, 7, 2)
    b(-7, -6, 14, 3)
    b(-5, -8, 9, 3, yellow)
    b(-3, -9, 5, 3, yellow)
    b(-3, -8, 2, 2, white)
    b(-6, -5, 12, 1, '#f09b20')
    return c.canvas
  }
  if (kind === 'builderShip') {
    // Work barge with twin pontoons and an open foredeck.
    for (const y of [-9, 4]) {
      shape(ink, -15, y, 9, y, 16, y + 3, 10, y + 6, -15, y + 6)
      b(-14, y + 1, 24, 4, paint)
      b(-13, y + 1, 22, 1, hi)
    }
    panel(-13, -6, 24, 11, steel, dark, light)
    panel(-10, -6, 10, 10, paint, dk, hi)
    b(-5, -4, 4, 7)
    b(-4, -3, 2, 5, '#a7eeff')
    panel(0, -4, 6, 7, yellow, dark, white)
    b(3, -2, 11, 5)
    b(3, -1, 10, 3, yellow)
    b(4, -1, 8, 1, white)
    b(12, -1, 2, 6)
    b(10, 4, 4, 2, yellow)
    return c.canvas
  }
  if (
    kind === 'tank' ||
    kind === 'heavy' ||
    kind === 'ship' ||
    kind === 'cruiser' ||
    kind === 'heli' ||
    kind === 'sub'
  ) {
    if (body && (kind === 'tank' || kind === 'heavy')) {
      const s = chassisHalfSize(kind)
      for (const y of [-s, s - 5]) {
        b(-s, y, 2 * s, 6)
        b(1 - s, y + 1, 2 * s - 2, 4, dark)
        for (let i = 2 - s; i < s - 1; i += 4) b(i, y + 1, 2, 3, steel)
      }
      panel(-s, -s + 3, s * 2, s * 2 - 7, mid, dk, hi)
      b(2 - s, 3 - s, 3, s * 2 - 6, dk)
      for (let y = 5 - s; y < s - 3; y += 3) b(2 - s, y, 3, 1, dark)
    } else if (body && kind === 'heli') {
      b(-15, -2, 18, 5)
      b(-14, -1, 14, 2, paint)
      b(-14, -5, 3, 10, dark)
      panel(-5, -6, 16, 12, paint, dk, hi)
      b(5, -4, 5, 8, dark)
      b(7, -3, 2, 5, '#96eff8')
    } else if (body) {
      shape(ink, -15, -6, 7, -6, 17, 0, 7, 7, -15, 7)
      shape(steel, -14, -5, 6, -5, 15, 0, 6, 6, -14, 6)
      b(-12, -4, 18, 8, mid)
      b(-13, -4, 2, 8, hi)
    }
    if (barrel && kind === 'cruiser') {
      for (const y of [-3, 3]) {
        b(2, y - 2, 10, 5, ink)
        b(4, y - 1, 9, 3, white)
        b(10, y - 1, 3, 3, '#ff6549')
      }
    } else if (barrel && kind === 'heli') {
      b(9, -2, 6, 4)
      b(10, -1, 5, 1, light)
    } else if (barrel && kind !== 'sub') {
      for (const y of kind === 'tank' ? [-1] : [-3, 1]) {
        b(0, y - 1, 16, 4)
        b(1, y, 14, 2, light)
        b(13, y - 1, 4, 4, dark)
        b(14, y, 2, 1, steel)
      }
    }
    if (top && kind === 'heli') {
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2)
        b(0, -1, 16, 2, '#112933d6')
        b(6, 1, 8, 1, '#172a374d')
        b(13, -1, 2, 2, '#ffdd78dc')
      }
      b(-2, -2, 4, 4, ink)
      b(-1, -1, 2, 2, light)
    } else if (top) {
      panel(-5, -5, 11, 9, paint, dk, hi)
      b(-3, -3, 4, 4, mid)
      b(-2, -3, 3, 1, white)
    }
  } else if (kind === 'bomber' || kind === 'jet') {
    shape(ink, -13, -12, -4, -6, 2, -6, 15, 0, 2, 7, -5, 7, -13, 12, -9, 0)
    shape(steel, -6, -15, 8, -1, 8, 1, -6, 16, -5, 4, -11, 1, -11, -1, -5, -4)
    shape(paint, -6, -12, 7, 0, -6, 13, -3, 0)
    b(-13, -4, 14, 8, mid)
    b(-10, -2, 21, 4, hi)
    b(3, -2, 6, 4, dark)
    if (kind === 'bomber') for (const y of [-8, 7]) b(-8, y, 12, 2, white)
  }
  return c.canvas
}

// The menu doesn't need the transparent margin used for turret rotation.
export function portrait(kind: Kind, p: number) {
  const image = art(kind, p)
  if (kind === 'builder') {
    const c = canvas(22, 22)
    c.drawImage(image, -7, -7)
    return c.canvas
  }
  if (kind !== 'turret' && kind !== 'cannon' && kind !== 'aa') return image
  const size = kind === 'cannon' ? 64 : kind === 'aa' ? 46 : 50
  const c = canvas(size, size)
  c.drawImage(image, (size - image.width) / 2, kind === 'cannon' ? -1 : kind === 'aa' ? -9 : -5)
  return c.canvas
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
      shape([-12, 0, 0, -12, 12, 0, 0, 12], '#ffce45')
      rect(c, '#fff6b5', -5, -5, 7, 5)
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
    case 'ship':
    case 'sub':
    case 'cruiser':
      shape([-13, -3, -5, -3, -5, -10, 5, -10, 5, -3, 13, -3, 7, 8, -7, 8])
      break
    case 'builder':
      shape([-10, 12, -10, 3, -4, -2, 4, -2, 10, 3, 10, 12])
      shape([-11, -3, -7, -11, 0, -13, 7, -11, 11, -3], '#ffda55')
      break
    case 'builderShip':
      shape([-13, -6, 13, -6, 7, 10, -7, 10])
      rect(c, ink, -8, -9, 16, 8)
      rect(c, ink, -4, -3, 8, 12)
      rect(c, '#ffda55', -6, -7, 12, 4)
      rect(c, '#ffda55', -2, -3, 4, 10)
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
