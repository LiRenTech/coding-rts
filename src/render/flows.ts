import { Container, Sprite, Texture } from 'pixi.js'
import { rng } from '../game/random'
import type { Viewport } from './camera'
import { canvas, rect, S } from './drawing'
import type { Cascade } from './mountains'
import { billow, stamp } from './smoke'

type Context = CanvasRenderingContext2D
const center = 76
const headroom = 64

function pool(ctx: Context, ink: string, level: number, radius: number, depth: number) {
  for (let row = -depth; row <= depth; row++) {
    const span = radius * Math.sqrt(1 - (row / (depth + 0.45)) ** 2)
    rect(ctx, ink, -span + Math.sin(row * 0.85), level + row, 2 * span + Math.cos(row * 1.7), 1)
  }
}

function magma(ctx: Context, fall: Cascade, drop: number, time: number, smoke: HTMLCanvasElement) {
  const random = rng(Math.floor(fall.x * 401 + fall.summit * 859))
  const phase = random() * Math.PI * 2
  const size = Math.round(fall.radius * S * (0.19 + 0.06 * random()))
  const depth = Math.round(size * 0.48)
  pool(ctx, '#ff4d1517', 0, size * 1.8, depth * 2)
  pool(ctx, '#251f26ab', 1, size + 3, depth + 2)
  for (let col = -size; col <= size; col++) {
    const span = Math.sqrt(1 - (col / size) ** 2) * depth
    const ridge = Math.round(Math.sin(phase + col * 0.24) + random() * 1.5)
    const top = ridge - span
    rect(ctx, '#271f26cd', col, top - 2, 1, 2 * span + 6)
    rect(ctx, '#a96042', col, top - 1, 1, 2)
    rect(ctx, '#762024', col, top + 1, 1, 2 * span)
    rect(ctx, '#fc4e14', col, ridge - span * 0.25, 1, span * 0.95)
    const pulse = Math.sin(phase + col * 0.55 + time * 3)
    rect(ctx, pulse > 0.6 ? '#ffed78' : '#ffab1c', col, ridge + pulse, 1, span * 0.46)
  }
  const outlet = (random() - 0.5) * size
  const course = (row: number) => {
    const position = (row / drop) * (fall.channel.length - 1)
    const step = Math.floor(position)
    const fraction = position - step
    const bend = fall.channel[step] * (1 - fraction) + (fall.channel[step + 1] ?? 0) * fraction
    const ripple = 2.8 * Math.sin(row * 0.15 - phase) + 1.2 * Math.sin(row * 0.37)
    return outlet * (1 - row / drop) + bend * S * 0.8 + ripple
  }
  const side = random() < 0.5 ? -1 : 1
  for (const branch of [side, -side, 0]) {
    const fork = branch === side ? 0.22 * random() : 0.3 + 0.24 * random()
    const start = branch ? Math.floor(drop * fork) : 0
    const length = branch ? Math.floor(drop * (0.16 + random() * 0.26)) : drop
    const spread = branch * Math.min(21, length * (0.35 + random() * 0.32))
    for (let step = 0; step <= length; step++) {
      const row = start + step
      const progress = step / length
      const across = branch
        ? course(start) + spread * Math.sqrt(progress) + 2 * Math.sin(step * 0.25)
        : course(row)
      const width = branch
        ? 0.45 + 1.9 * (1 - progress)
        : 3.2 + Math.cos(row * 0.17) + 1.25 * Math.sin(row * 0.076 + phase)
      const pulse = Math.sin(row * 0.22 - time * 4 + branch) + Math.sin(row * 0.51 - time * 9) * 0.7
      const stripe = (color: string, half: number) =>
        rect(ctx, color, across - half, row + 2, 2 * half, 1)
      stripe('#ff53151f', width * 2.8 + 2)
      stripe('#421d20bb', width + 1.5)
      if (branch && progress > 0.75 && pulse < 0) continue
      stripe(pulse < -0.65 ? '#dd3713' : '#ff6014', width)
      if (pulse > -1.1) stripe(pulse > 0.9 ? '#ffe65a' : '#ffad22', width * 0.49)
    }
  }
  for (let puff = 0; puff < 8; puff++) {
    const age = (puff / 8 + time * 0.28) % 1
    const span = 10 + age * 28
    ctx.globalAlpha = (1 - age) * 0.56
    ctx.drawImage(
      smoke,
      Math.round(29 * age - span / 2 + Math.sin(age * 9) * 4),
      Math.round(-5 - age * 54 - span / 2),
      Math.round(span),
      Math.round(span * 0.75),
    )
  }
  ctx.globalAlpha = 1
  for (let spark = 0; spark < 18; spark++) {
    const age = (random() + time * (0.52 + random() * 0.35)) % 1
    const across = (random() - 0.5) * size * 1.6 + age * 11
    rect(ctx, age < 0.45 ? '#ffe579' : '#ff7925', across, -age * (16 + random() * 28), 1, 2 - age)
  }
}

function waterfall(ctx: Context, fall: Cascade, drop: number, time: number) {
  const random = rng(Math.floor(fall.x * 179))
  const width = Math.round(6 + random() * 6)
  pool(ctx, '#22383e', -1, width + 4, 5)
  pool(ctx, '#47959c', 0, width + 2, 4)
  pool(ctx, '#a2ebe3', 1, width, 3)
  pool(ctx, '#9cf7ed66', drop + 1, width * 1.65, 6)
  for (let row = 0; row < drop; row++) {
    const spread = width * (1 - 0.2 * Math.sin((Math.PI * row) / drop))
    const shift = 1.2 * Math.sin(row * 0.13)
    rect(ctx, '#18263274', shift - spread - 1, row, 2 * spread + 5, 1)
    rect(ctx, '#388ea4', shift - spread, row, 2 * spread, 1)
    rect(ctx, '#78cfd2', shift - spread, row, spread * 1.55, 1)
    rect(ctx, '#bdeee8', shift - spread * 0.81, row, spread * 0.48, 1)
  }
  for (let jet = 0; jet < width * 3; jet++) {
    const age = (time * (0.9 + random() * 0.7) + random()) % 1
    const row = age * age * drop
    const across = (random() - 0.5) * width * 1.93
    rect(
      ctx,
      jet % 3 ? '#eeffffd9' : '#a9e8ebbd',
      across,
      row,
      1 + random(),
      Math.min(drop - row, 3 + age * 14),
    )
  }
  for (let ring = 0; ring < 3; ring++) {
    const age = (ring / 3 + time * 0.76) % 1
    ctx.globalAlpha = 1 - age
    for (let step = -14; step <= 14; step++) {
      const angle = step * 0.1
      rect(
        ctx,
        '#d3fff5',
        (width + 15 * age) * Math.sin(angle),
        drop + (2 + age * 10) * Math.cos(angle),
        2,
        1,
      )
    }
  }
  ctx.globalAlpha = 1
  for (let splash = 0; splash < 55; splash++) {
    const age = (time * (1.5 + random()) + random()) % 1
    const across = (random() - 0.5) * (2 * width + 15 * age)
    const row = drop + 3 - (2 + random() * 9) * Math.sin(age * Math.PI)
    rect(ctx, splash % 2 ? '#f3fffa' : '#b4f4f0c0', across, row, 1 + random() * 3, 1 + random() * 2)
  }
}

export class Flows extends Container {
  private smoke = stamp(billow, ['#372933', '#4c3f49', '#675a61', '#846e6b', '#a88c7a'])
  private patches: { sprite: Sprite; draw: (time: number) => void }[] = []
  private frame = -1

  reset(falls: Cascade[]) {
    for (const { sprite } of this.patches) sprite.destroy({ texture: true, textureSource: true })
    this.patches = falls.map((fall) => {
      const top = Math.round(fall.lip * S)
      const drop = Math.round(fall.y * S) - top
      const ctx = canvas(center * 2, headroom + drop + 18)
      ctx.translate(center, headroom)
      const sprite = this.addChild(new Sprite(Texture.from(ctx.canvas)))
      sprite.texture.source.scaleMode = 'nearest'
      sprite.position.set(fall.x * S - center, top - headroom)
      const draw = (time: number) => {
        ctx.clearRect(-center, -headroom, ctx.canvas.width, ctx.canvas.height)
        if (fall.lava) magma(ctx, fall, drop, time, this.smoke)
        else waterfall(ctx, fall, drop, time)
        sprite.texture.source.update()
      }
      draw(0)
      return { sprite, draw }
    })
  }

  animate(view: Viewport, seconds: number) {
    const frame = Math.floor(seconds * 12)
    if (this.frame === frame) return
    this.frame = frame
    for (const { sprite, draw } of this.patches) {
      const left = view.x + sprite.x * view.zoom
      const top = view.y + sprite.y * view.zoom
      if (
        left > view.width ||
        top > view.height ||
        left + sprite.width * view.zoom < 0 ||
        top + sprite.height * view.zoom < 0
      )
        continue
      draw(frame / 12)
    }
  }
}
