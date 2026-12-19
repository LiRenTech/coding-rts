import { TICKS_PER_SECOND, clamp } from '../game/model'
import { canvas, poly, rect } from './drawing'
import { billow, stamp } from './smoke'

const ink = '#192630',
  iron = '#465460',
  steel = '#87959b',
  light = '#c8d4d3'
const umber = '#70482d',
  timber = '#b57843',
  oak = '#e5ae68'
const ochre = '#b97625',
  gold = '#efb844',
  gleam = '#fff1a0'
const stackX = 16,
  stackY = -18

// Local coordinates are in source pixels around the centre of the 3×3 site.
export function paintMine(
  c: CanvasRenderingContext2D,
  team: { paint: string; mid: string; dk: string; hi: string },
) {
  const b = (x: number, y: number, w: number, h: number, color = ink) => rect(c, color, x, y, w, h)
  const face = (color: string, ...points: number[]) => poly(c, color, points)

  // A cut into one slate outcrop, with a single exposed vein above the portal.
  face(ink, -22, 15, -22, -4, -17, -12, -11, -14, -6, -21, 3, -21, 7, -16, 12, -16, 18, -9, 21, 15)
  face('#50545a', -20, 9, -19, -4, -16, -11, -10, -13, -5, -20, 2, -20, 6, -15, 11, -15, 17, -8, 18, 8)
  face('#7f8180', -15, -9, -9, -13, -5, -20, 2, -20, 5, -15, 0, -11, -5, -7)
  face('#a3a39a', -10, -13, -5, -20, 2, -20, -2, -18, -4, -14)
  face('#333e47', 0, -8, 6, -15, 10, -15, 7, -10, 12, -7, 10, -1)
  face(ochre, -8, -11, -6, -14, -3, -14, -2, -17, 2, -17, 3, -14, 0, -12, -4, -12, -5, -11)
  b(-6, -14, 3, 2, gold)
  b(-5, -14, 1, 1, gleam)
  b(-2, -16, 4, 3, gold)
  b(-1, -17, 2, 2, gleam)
  b(2, -13, 2, 2, ochre)
  b(5, -13, 2, 1, gold)

  // Foundation, recessed tunnel and strapped wooden lintel.
  b(-21, 9, 42, 10)
  b(-20, 10, 40, 7, iron)
  b(-19, 16, 38, 1, steel)
  b(-9, -6, 18, 22, '#101921')
  b(-7, -3, 14, 2, '#4a3a32')
  for (const x of [-11, 7]) {
    b(x - 1, -6, 6, 20)
    b(x, -4, 4, 16, umber)
    b(x, -4, 3, 14, timber)
    b(x, -4, 1, 13, oak)
    b(x - 1, 9, 6, 4)
    b(x, 10, 4, 2, steel)
  }
  for (const side of [-1, 1]) {
    face(timber, side * 7, -5, side * 2, -5, side * 7, 1)
    face(umber, side * 7, -1, side * 4, -4, side * 2, -4, side * 7, 2)
  }
  b(-13, -10, 26, 6)
  b(-12, -9, 24, 4, umber)
  b(-12, -9, 24, 3, timber)
  b(-12, -9, 24, 1, oak)
  for (const x of [-10, 7]) {
    b(x, -10, 3, 6, iron)
    b(x, -9, 3, 1, steel)
    b(x + 1, -7, 1, 1, light)
  }
  b(-3, -6, 6, 4)
  b(-2, -5, 4, 2, gold)
  b(-1, -5, 2, 2, gleam)

  // The rails continue past the apron, so the empty cart can run back into the dark.
  b(-7, 6, 14, 15)
  for (let y = 3; y <= 20; y += 4) {
    b(-7, y, 14, 3)
    b(-6, y, 12, 2, umber)
    b(-6, y, 12, 1, timber)
  }
  for (const x of [-5, 3]) {
    b(x, 2, 2, 20, steel)
    b(x, 9, 1, 13, light)
  }

  b(-6, 2, 12, 5, '#0e172581')

  // A steel guide for the ram, with the ore bed directly under its bit.
  b(-21, -14, 10, 4)
  b(-20, -13, 8, 2, team.paint)
  b(-20, -10, 8, 16)
  b(-19, -10, 6, 14, iron)
  b(-15, -10, 2, 13, steel)
  face(ink, -23, 14, -22, 8, -18, 5, -12, 6, -10, 11, -10, 16, -21, 16)
  face(ochre, -22, 13, -20, 8, -17, 6, -13, 7, -11, 13, -13, 15, -21, 15)
  face(gold, -21, 11, -18, 6, -15, 7, -14, 10, -18, 12)
  b(-19, 8, 3, 2, gleam)
  b(-15, 11, 3, 2, gold)
  b(-20, 13, 2, 1, gold)

  // Team-painted engine house and banded exhaust stack.
  b(stackX - 3, stackY + 1, 6, 16)
  b(stackX - 2, stackY + 2, 4, 13, iron)
  b(stackX - 2, stackY + 2, 2, 12, steel)
  b(stackX - 2, stackY + 5, 4, 2, light)
  b(stackX - 4, stackY, 8, 4)
  b(stackX - 3, stackY + 2, 6, 1, steel)
  b(10, -4, 12, 20)
  b(11, -2, 10, 16, team.dk)
  b(12, 6, 8, 8)
  for (const y of [7, 9, 11]) b(13, y, 6, 1, steel)
  b(9, -6, 14, 10)
  b(10, -5, 12, 8, team.mid)
  b(10, -5, 12, 6, team.paint)
  b(10, -5, 12, 1, team.hi)
  for (const x of [12, 16, 20]) b(x, -4, 1, 5, team.mid)
  b(11, 4, 10, 1, team.paint)
  // Ore chute next to the cart stop.
  b(8, 13, 12, 5)
  b(9, 14, 10, 1, steel)
  b(9, 16, 10, 1, iron)
  for (const x of [10, 14]) b(x, 16, 2, 1, gold)
}

// Neutral mechanisms and smoke are shared by every team. One cycle lasts
// 2.4 game seconds, with two drill strikes and a round trip for the cart.
const frames = 48
export const mineFrame = (time: number, id: number) =>
  (Math.floor((time * 20) / TICKS_PER_SECOND) + id * 17) % frames

export function minePose(frame: number) {
  const strike = frame % 24
  const smooth = (t: number) => {
    const u = clamp(t, 0, 1)
    return u * u * (3 - 2 * u)
  }
  return {
    drop: Math.round(8 * (1 - smooth((strike - 2) / 14) + smooth((strike - 19) / 5))),
    cart: Math.round(10 * (smooth((frame - 2) / 16) - smooth((frame - 26) / 16))),
    tilt: 0.73 * (smooth((frame - 17) / 5) - smooth((frame - 24) / 5)),
    load: frame < 22 || frame >= 45,
    strike,
  }
}

function machinery(c: CanvasRenderingContext2D, frame: number) {
  const { drop, cart, tilt, load, strike } = minePose(frame)
  const b = (x: number, y: number, w: number, h: number, color = ink) => rect(c, color, x, y, w, h)
  // The polished piston telescopes from the fixed guide. Chips follow short arcs.
  const y = -12 + drop
  b(-18, -11, 4, drop + 2)
  b(-17, -11, 2, drop + 1, light)
  b(-19, y + 6, 5, 4)
  b(-18, y + 7, 3, 3, steel)
  b(-17, y + 8, 1, 3, light)
  b(-21, y, 9, 8)
  b(-20, y + 1, 7, 5, ochre)
  b(-20, y + 1, 5, 5, gold)
  b(-20, y + 1, 7, 1, gleam)
  b(-20, y + 4, 7, 1, umber)
  b(-19, y + 6, 5, 1, steel)
  if (strike < 8) {
    const t = strike / 8
    for (const [dx, dy] of [
      [-6, 5],
      [5, 4],
      [-4, 8],
      [3, 6],
    ]) {
      b(-17 + dx * t, 6 - 4 * dy * t * (1 - t) + 3 * t, t < 0.5 ? 2 : 1, 1, t < 0.35 ? gleam : gold)
    }
  }

  // The hopper pivots on the right axle, leaving the wheels on the rails.
  const v = 2 + cart
  b(-6, v + 5, 12, 3)
  for (const x of [-5, 3]) b(x, v + 7, 2, 2, iron)
  c.save()
  c.translate(5, v + 5)
  c.rotate(tilt)
  c.drawImage(hopper(load), -12, -9)
  c.restore()
  for (let i = 0; i < 3; i++) {
    const t = (frame - 20 - i) / 5
    if (t < 0 || t >= 1) continue
    const x = 4 + (8 + i * 2) * t,
      y = 9 - 3 * t + 9 * t * t
    b(x, y, 3, 3, ochre)
    b(x, y, 2, 2, i === 1 ? gleam : gold)
  }
}

function hopper(load: boolean) {
  const c = canvas(14, 11)
  const b = (x: number, y: number, w: number, h: number, color = ink) => rect(c, color, x, y, w, h)
  b(0, 4, 14, 4)
  b(1, 8, 12, 3)
  b(1, 5, 12, 3, iron)
  b(1, 5, 12, 1, light)
  b(2, 7, 10, 3, iron)
  b(3, 7, 8, 2, steel)
  if (load) {
    b(2, 2, 10, 3, ochre)
    b(3, 1, 4, 3, gold)
    b(4, 0, 3, 2, gleam)
    b(7, 2, 4, 2, gold)
    b(8, 1, 2, 2, gleam)
  }
  return c.canvas
}

export type MineLayer = 'machinery' | 'smoke'

export function mineOverlay(layer: MineLayer, frame: number) {
  // Both sprites pivot at the mine's centre. Only the smoke extends off-site.
  const c = layer === 'machinery' ? canvas(48, 48) : canvas(72, 96)
  c.translate(c.canvas.width / 2, c.canvas.height / 2)
  if (layer === 'machinery') machinery(c, frame < 0 ? 17 : frame)
  else smoke(c, frame)
  return c.canvas
}

let exhaust: HTMLCanvasElement | undefined

function smoke(c: CanvasRenderingContext2D, frame: number) {
  const cloud = (exhaust ??= stamp(billow, ['#646f75', '#808b91', '#9ba6a9', '#b1bbbb', '#c8cfcc']))
  // Draw the denser, younger puffs in front as the plume drifts downwind.
  const age = frame % 8
  for (let elapsed = age + 32; elapsed >= 0; elapsed -= 8) {
    const t = elapsed / 34
    if (t >= 1) continue
    const puff = (frame - elapsed + frames) % frames
    const x = stackX + Math.round(8 * t * t + Math.sin(puff + t * 6) * 2 * t)
    const y = stackY - Math.round(20 * t)
    const r = 2 + Math.round(t * 6)
    c.globalAlpha = 0.95 * (1 - t * t) * Math.min(1, t * 12)
    c.drawImage(cloud, x - r, y - r, 2 * r, 2 * r)
  }
}
