import { rotatingTop } from '../game/angles'
import { building } from '../game/catalog'
import { clamp, TICKS_PER_SECOND, type Slot, type Effect } from '../game/model'
import { stream } from '../game/random'
import { art, spriteScale } from './art'
import type { Viewport } from './camera'
import { CELL, fracture, fragmentPose } from './fragments'
import { canvas, S } from './drawing'
import { billow, dustCloud, stamp } from './smoke'

type Pen = CanvasRenderingContext2D
type Boom = Extract<Effect, { type: 'boom' }>
const duration = 2
const cascadeTicks = 4
const fade = (value: number) => clamp(value, 0, 1)

// Only structures removed on player elimination are staggered. Direct kills
// always start at the exact impact tick.
export function destructionTick(fx: Boom) {
  return (
    fx.tick +
    (fx.eliminated && building(fx.kind) ? 1 + Math.floor(stream(fx.id, 34)() * cascadeTicks) : 0)
  )
}

function makeSprites() {
  const light = canvas(96, 96)
  const glow = light.createRadialGradient(48, 48, 0, 48, 48, 48)
  glow.addColorStop(0, '#fff4ae')
  glow.addColorStop(0.35, '#ff9d32a8')
  glow.addColorStop(1, '#ff5b1200')
  light.fillStyle = glow
  light.fillRect(0, 0, 96, 96)
  const flame = stamp(
    [
      '...........1.........',
      '..........11.....2...',
      '.....1...122...11....',
      '.....11.12221.12.....',
      '.....12222321122.....',
      '..1.122333322222..1..',
      '..11123344332223111..',
      '...123344433233321...',
      '...1223443333343221..',
      '..11223333344443321..',
      '.1222333444454433211.',
      '.1233334455555443321.',
      '01234334455555543321.',
      '012333445555555443310',
      '.12334445555554443210',
      '.01233444555544432110',
      '..012333444443332210.',
      '...0112233333221100..',
      '.....001122111000....',
    ],
    ['#6b2a29', '#b8361a', '#f55b19', '#ff9524', '#ffe25a', '#fffbd5'],
  )
  return {
    flame,
    light: light.canvas,
    smoke: stamp(billow, ['#292835', '#363540', '#4c4950', '#645f60', '#857771']),
    ash: stamp(
      billow.map((row) => row.split('').reverse().join('')),
      ['#363440', '#484752', '#565562', '#77717a', '#9e9288'],
    ),
    hot: stamp(billow, ['#832b22', '#be3f22', '#f86a20', '#ffa132', '#ffda56']),
    dust: dustCloud(),
    spray: stamp(billow, ['#3787a6', '#60adbc', '#8cd5d7', '#bdeded', '#eefefd']),
    soot: stamp(
      [
        '.......01....0........',
        '...0....110.010..01...',
        '.....111222222011.....',
        '..11223111113222201...',
        '....2211000011222111..',
        '.112211000000011222...',
        '..2221100000001122211.',
        '111222111001112221....',
        '....1122232222211110..',
        '..01..0111211001......',
        '.....00..11...010..0..',
      ],
      ['#211e24', '#372d2d', '#483937', '#68493b'],
    ),
  }
}
let shared: ReturnType<typeof makeSprites> | undefined

function shatter(fx: Boom, color: number) {
  let image: HTMLCanvasElement
  if (rotatingTop(fx.kind)) {
    const barrel = art(fx.kind, color, 'barrel')
    const side = barrel.width
    const c = canvas(side, side, { willReadFrequently: true })
    c.translate(side / 2, side / 2)
    const center = (layer: HTMLCanvasElement) => c.drawImage(layer, -layer.width / 2, -layer.height / 2)
    center(art(fx.kind, color, 'body'))
    c.rotate(fx.aim + Math.PI / 2)
    center(barrel)
    center(art(fx.kind, color, 'top'))
    image = c.canvas
  } else image = art(fx.kind, color)
  const pixels = image.getContext('2d')!.getImageData(0, 0, image.width, image.height)
  const { width, atlas, pieces } = fracture(pixels.data, image.width, fx.id)
  const c = canvas(width, width)
  c.putImageData(new ImageData(atlas, width, width), 0, 0)
  return { atlas: c.canvas, pieces }
}

function drawDebris(c: Pen, shards: ReturnType<typeof shatter>, t: number) {
  for (const piece of shards.pieces) {
    const { x, y, height, rotation, scale } = fragmentPose(piece, t)
    const opacity = fade((1.25 + piece.flight * 0.6 - t) * 3.5)
    if (!opacity) continue
    const w = Math.sqrt(piece.pixels) * scale
    c.globalAlpha = opacity * 0.32
    c.fillStyle = '#1c171d'
    c.fillRect(x - w / 2, y - w * 0.15, w, w * 0.43)
    c.save()
    c.translate(x, y - height)
    c.rotate(rotation)
    c.scale(scale, scale * (0.74 + 0.26 * Math.cos(rotation * 1.6)))
    c.globalAlpha = opacity
    c.drawImage(shards.atlas, piece.sx, piece.sy, CELL, CELL, -CELL / 2, -CELL / 2, CELL, CELL)
    c.restore()
  }
}

function fire(c: Pen, fx: Boom, t: number, detailed: boolean, shards?: ReturnType<typeof shatter>) {
  const sprites = (shared ??= makeSprites())
  const random = stream(fx.id, 781)
  const wind = (random() - 0.5) * 28
  const water = fx.kind === 'port'
  const puff = (
    sprite: HTMLCanvasElement,
    x: number,
    y: number,
    width: number,
    alpha: number,
    aspect = 1,
  ) => {
    if (alpha <= 0 || width < 1) return
    c.globalAlpha = fade(alpha)
    const h = (width * aspect * sprite.height) / sprite.width
    c.drawImage(sprite, x - width / 2, y - h / 2, width, h)
  }
  if (!detailed) {
    puff(sprites.smoke, 0, -t * 20, 24 + 16 * t, 0.8 - t)
    puff(sprites.flame, 0, -t * 24, 36 - 42 * t, 1.5 - 3 * t)
    return
  }

  // A charred footprint, then a low skirt of dust moving across the ground.
  if (!water) puff(sprites.soot, 0, 3, 58, (duration - t) * 0.68)
  c.globalCompositeOperation = 'lighter'
  puff(sprites.light, 0, 2, 135, 0.85 - t * 1.7, 0.78)
  c.globalCompositeOperation = 'source-over'
  for (let i = 0; i < 10; i++) {
    const a = random() * 0.4 + i * 2.4
    const r = (33 + 14 * random()) * (1 - Math.exp(-t * 6))
    puff(
      water ? sprites.spray : sprites.dust,
      Math.cos(a) * r,
      Math.sin(a) * r * 0.58,
      12 + t * 24,
      0.68 - t,
      0.65,
    )
  }

  // Offset secondary detonations break up the silhouette into rolling lobes.
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4 + random() * 0.7
    const age = t - random() * 0.24
    const spread = 12 + random() * 12
    const lift = 21 + random() * 23
    const w = 17 + random() * 14
    if (age < 0) continue
    const r = spread * (1 - Math.exp(-age * 8))
    const x = Math.cos(a + 0.4 * age) * r + wind * age
    const y = Math.sin(a) * r * 0.7 - age * lift
    const size = w * (0.58 + Math.min(1, age * 4) * 0.46 + age * 0.32)
    puff(
      i % 3 === 0 ? sprites.ash : sprites.smoke,
      x,
      y,
      size,
      Math.min(age * 6, 0.83, (1.6 - age) * 0.88),
      0.87 + 0.21 * Math.sin(a + age * 4),
    )
    puff(sprites.hot, x, y + 3, size, 1.25 - age * 3.2)
    puff(sprites.ash, x + Math.cos(a) * 8, y - age * 13, size * 0.52, Math.min(age, 1.48 - age) * 0.84)
  }

  if (shards) drawDebris(c, shards, t)
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4 + random()
    const age = t - (i === 0 ? 0 : 0.04 + random() * 0.28)
    const r = i === 0 ? 0 : random() * 18
    const width = i === 0 ? 47 : 12 + random() * 14
    if (age < 0 || age > 0.61) continue
    const size = width * (0.6 + 0.53 * fade(age * 10)) * fade(1.36 - age * 2.22)
    puff(
      i % 2 ? sprites.hot : sprites.flame,
      Math.cos(a) * r,
      Math.sin(a) * r * 0.64 - age * 28,
      size,
      2 - age * 3.3,
      1 + 0.27 * Math.sin(24 * age + i),
    )
  }
  c.globalCompositeOperation = 'lighter'
  puff(sprites.light, 0, -6, 88, (1 - fade(t * 4)) ** 2 + 0.46 * fade(1.5 - t * 2))

  // Fast incandescent streaks give way to slower, falling embers.
  const travel = (s: number) => 0.24 * (1 - Math.exp(-s * 8)) + 0.22 * s
  for (let i = 0; i < 42; i++) {
    const a = random() * Math.PI * 2
    const age = t - random() * (i < 23 ? 0.05 : 0.47)
    const life = 0.24 + random() * 0.57
    const velocity = 60 + random() * 128
    if (age < 0 || age > life) continue
    const vx = Math.cos(a) * velocity,
      vy = Math.sin(a) * velocity * 0.7 - 48
    const x = vx * travel(age),
      y = vy * travel(age) + 96 * age * age
    c.globalAlpha = fade((life - age) * 6)
    if (age < 0.34) {
      const tail = Math.max(0, age - 0.11 * (1 - age / 0.34))
      c.strokeStyle = '#ff8b24'
      c.lineWidth = 1.2
      c.beginPath()
      c.moveTo(vx * travel(tail), vy * travel(tail) + 96 * tail * tail)
      c.lineTo(x, y)
      c.stroke()
    }
    c.fillStyle = age < 0.21 ? '#fffad1' : i % 2 ? '#ffb22b' : '#ff6721'
    c.fillRect(x - 1, y - 1, 2, 2)
  }
  c.globalCompositeOperation = 'source-over'
  for (let i = 0; i < 20; i++) {
    const age = t - random() * 0.86
    const x = (random() - 0.5) * 36 + age * wind + 2 * Math.sin(age * 12 + i)
    const y = 6 - age * (28 + 28 * random())
    if (age < 0 || age > 0.76) continue
    c.globalAlpha = fade(2 - age * 2.65)
    c.fillStyle = Math.sin(19 * age + i) > 0 ? '#ffe388' : '#ff7537'
    c.fillRect(x, y, 1.1, 1.6)
  }
}

type Blast = { fx: Boom; start: number; shards?: ReturnType<typeof shatter>; simplified?: boolean }
export const DESTRUCTION_TICKS = duration * TICKS_PER_SECOND + cascadeTicks
const MAX_DETAILED = 6

// Only the six most recent ticks are sent over the wire. Keep the longer
// smoke/debris tail on the client and only build atlases inside the viewport.
export class Destructions {
  private active = new Map<number, Blast>()
  update(from: number | undefined, effects: Effect[]) {
    if (from === undefined) this.active.clear()
    else
      for (const [id, { start }] of this.active) {
        if (from - start >= duration * TICKS_PER_SECOND) this.active.delete(id)
      }
    for (const fx of effects) {
      if (fx.type === 'boom' && building(fx.kind) && !this.active.has(fx.source))
        this.active.set(fx.source, { fx, start: destructionTick(fx) })
    }
  }
  destroyed(id: number, tick: number) {
    return this.active.get(id)?.fx.tick === tick
  }
  draw(c: Pen, view: Viewport, time: number, slots: Slot[] = []) {
    if (view.size < 5.5) return
    let budget = MAX_DETAILED
    for (const blast of this.active.values()) {
      const { fx } = blast
      const age = (time - blast.start) / TICKS_PER_SECOND
      if (age < 0 || age >= duration) continue
      const { x, y } = view.screen(fx)
      const margin = view.size * 6
      if (x < -margin || y < -margin || x > view.width + margin || y > view.height + margin) continue
      // Don't let a simplified blast pop back into view when a slot frees up.
      if (view.size >= 10 && !budget) blast.simplified = true
      const detailed = view.size >= 10 && !blast.simplified
      if (detailed) budget--
      if (!detailed && age >= 0.8) continue
      if (detailed && age < 1.82) blast.shards ??= shatter(fx, slots[fx.p]?.color ?? fx.p)
      c.save()
      c.imageSmoothingEnabled = false
      c.translate(x, y)
      const scale = (view.size / S) * spriteScale(fx.kind)
      c.scale(scale, scale)
      fire(c, fx, age, detailed, blast.shards)
      c.restore()
    }
  }
}
