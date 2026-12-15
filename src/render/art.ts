import { building, type Kind } from '../game/catalog'
import { colors } from '../game/model'
import { canvas, rect, poly } from './ground'

export type LayerArt = 'whole' | 'body' | 'top'
export function spriteScale(kind: Kind) {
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
  const c = canvas(large ? 64 : 36, large ? 64 : 36)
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
      shape(white, -6, -15, 0, -18, 6, -15, 6, -12, 0, -15, -6, -12)
      shape(white, -6, -10, 0, -13, 6, -10, 6, -8, 0, -10, -6, -8)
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
    } else {
      panel(-12, -10, 24, 20, mid, dk, hi)
      if (part === 'body') return c.canvas
      if (part === 'top') c.clearRect(-32, -34, 64, 64)
      panel(-9, -12, 18, 15, steel, dark, light)
      for (const x of kind === 'cannon' ? [0] : [-4, 4]) {
        b(x - 2, -24, 5, 18)
        b(x - 1, -23, 3, 16, steel)
        b(x - 1, -23, 1, 16, light)
        b(x - 2, -23, 5, 4, dark)
        if (kind === 'aa') b(x - 2, -24, 5, 5, paint)
      }
      b(-6, -6, 12, 7, paint)
      b(-4, -6, 8, 1, hi)
    }
    return c.canvas
  }
  c.translate(18, 18)
  if (kind === 'tank' || kind === 'heavy') {
    const s = kind === 'heavy' ? 11 : 9
    for (const y of [-s, s - 5]) {
      b(-s, y, 2 * s, 6)
      b(1 - s, y + 1, 2 * s - 2, 4, dark)
      for (let i = 2 - s; i < s - 1; i += 4) b(i, y + 1, 2, 3, steel)
    }
    panel(-s, -s + 3, s * 2, s * 2 - 7, mid, dk, hi)
    b(2 - s, 3 - s, 3, s * 2 - 6, dk)
    for (let y = 5 - s; y < s - 3; y += 3) b(2 - s, y, 3, 1, dark)
    if (part === 'body') return c.canvas
    if (part === 'top') c.clearRect(-18, -18, 36, 36)
    for (const y of kind === 'heavy' ? [-3, 1] : [-1]) {
      b(0, y - 1, 16, 4)
      b(1, y, 14, 2, light)
      b(13, y - 1, 4, 4, dark)
    }
    panel(-5, -5, 11, 9, paint, dk, hi)
    b(-3, -3, 4, 4, mid)
    b(-2, -3, 3, 1, white)
  } else if (kind === 'heli') {
    b(-15, -2, 18, 5)
    b(-14, -1, 14, 2, paint)
    b(-14, -5, 3, 10, dark)
    panel(-5, -6, 16, 12, paint, dk, hi)
    b(5, -4, 5, 8, dark)
    b(7, -3, 2, 5, '#96eff8')
    if (part === 'body') return c.canvas
    if (part === 'top') c.clearRect(-18, -18, 36, 36)
    for (let i = 0; i < 4; i++) {
      c.rotate(Math.PI / 2)
      b(0, -1, 16, 2, '#112933d6')
      b(6, 1, 8, 1, '#172a374d')
      b(13, -1, 2, 2, '#ffdd78dc')
    }
    b(-2, -2, 4, 4, ink)
    b(-1, -1, 2, 2, light)
  } else if (kind === 'bomber' || kind === 'jet') {
    shape(ink, -13, -12, -4, -6, 2, -6, 15, 0, 2, 7, -5, 7, -13, 12, -9, 0)
    shape(steel, -6, -15, 8, -1, 8, 1, -6, 16, -5, 4, -11, 1, -11, -1, -5, -4)
    shape(paint, -6, -12, 7, 0, -6, 13, -3, 0)
    b(-13, -4, 14, 8, mid)
    b(-10, -2, 21, 4, hi)
    b(3, -2, 6, 4, dark)
    if (kind === 'bomber') for (const y of [-8, 7]) b(-8, y, 12, 2, white)
  } else {
    shape(ink, -15, -6, 7, -6, 17, 0, 7, 7, -15, 7)
    shape(steel, -14, -5, 6, -5, 15, 0, 6, 6, -14, 6)
    b(-12, -4, 18, 8, mid)
    b(-13, -4, 2, 8, hi)
    if (part === 'body') return c.canvas
    if (part === 'top') c.clearRect(-18, -18, 36, 36)
    panel(-5, -4, 10, 7, paint, dk, hi)
    if (kind !== 'sub') {
      b(4, -1, 10, 3, dark)
      b(5, -1, 8, 1, white)
    }
  }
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
    case 'tank':
    case 'heavy':
      shape([-12, -8, 12, -8, 12, 8, -12, 8])
      if (k === 'heavy') rect(c, ink, -6, -3, 12, 6)
      break
    default:
      shape([0, -13, 13, 0, 0, 13, -13, 0])
      rect(c, ink, -4, -4, 8, 8)
  }
  return c.canvas
}
