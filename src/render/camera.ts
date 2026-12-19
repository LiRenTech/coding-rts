import { W, H, clamp, type Point } from '../game/model'
import { S } from './drawing'
export const MAX_ZOOM = 5
const PAN_SPEED = 800 // CSS pixels per second
const PAN_TIME = 0.08 // seconds
const panDirections = [
  { keys: ['w', 'arrowup'], x: 0, y: -1 },
  { keys: ['s', 'arrowdown'], x: 0, y: 1 },
  { keys: ['a', 'arrowleft'], x: -1, y: 0 },
  { keys: ['d', 'arrowright'], x: 1, y: 0 },
]
export const PAN_KEYS = new Set(panDirections.flatMap((d) => d.keys))

// A logical 100% is always 16 CSS pixels per tile, independent of screen size.
export class Viewport {
  width = 1
  height = 1
  zoom = 1
  target = 1
  center: Point = { x: W / 2, y: H / 2 }
  private anchor?: Point
  private follow?: Point
  private autoFit = true
  private held = new Set<string>()
  private pressed = new Set<string>()
  private velocity = { x: 0, y: 0 }
  get fit() {
    return Math.min(MAX_ZOOM, this.width / W / S, this.height / H / S)
  }
  get min() {
    return this.fit * 0.5
  }
  get size() {
    return this.zoom * S
  }
  get x() {
    return this.width / 2 - this.center.x * this.size
  }
  get y() {
    return this.height / 2 - this.center.y * this.size
  }
  resize(w: number, h: number) {
    this.width = w
    this.height = h
    this.anchor = undefined
    if (this.autoFit) this.overview(true)
    else {
      this.zoom = Math.max(this.min, this.zoom)
      this.target = Math.max(this.min, this.target)
      this.bound()
    }
  }
  private bound() {
    // At any zoom a map corner may sit exactly at the centre of the screen.
    this.center.x = clamp(this.center.x, 0, W)
    this.center.y = clamp(this.center.y, 0, H)
  }
  position(p: Point) {
    return { x: (p.x - this.x) / this.size, y: (p.y - this.y) / this.size }
  }
  screen(p: Point) {
    return { x: p.x * this.size + this.x, y: p.y * this.size + this.y }
  }
  contains(p: Point, halfSize = 0) {
    const { x, y } = this.screen(p)
    const margin = halfSize * this.size
    return x >= -margin && x <= this.width + margin && y >= -margin && y <= this.height + margin
  }
  pan(dx: number, dy: number) {
    this.stopPan()
    this.moveCenter(-dx, -dy)
  }
  private moveCenter(dx: number, dy: number) {
    this.autoFit = false
    this.anchor = this.follow = undefined
    this.center.x += dx / this.size
    this.center.y += dy / this.size
    this.bound()
  }
  setPanKey(key: string, down: boolean) {
    if (down) {
      this.held.add(key)
      // A quick tap can start and end between two rendered frames.
      this.pressed.add(key)
    } else this.held.delete(key)
  }
  stopPan() {
    this.held.clear()
    this.pressed.clear()
    this.velocity.x = this.velocity.y = 0
  }
  private stepPan(dt: number) {
    const v = this.velocity
    if (!dt || (!this.held.size && !this.pressed.size && !v.x && !v.y)) return false
    let x = 0,
      y = 0
    for (const d of panDirections) {
      if (d.keys.some((key) => this.held.has(key) || this.pressed.has(key))) {
        x += d.x
        y += d.y
      }
    }
    this.pressed.clear()
    if (!x && !y && !v.x && !v.y) return false
    const speed = PAN_SPEED / (Math.hypot(x, y) || 1)
    const k = 1 - Math.exp(-dt / PAN_TIME)
    // Integrate the easing curve so travel is independent of the frame rate.
    const dvx = (x * speed - v.x) * k
    const dvy = (y * speed - v.y) * k
    v.x += dvx
    v.y += dvy
    const beforeX = this.center.x,
      beforeY = this.center.y
    this.moveCenter(x * speed * dt - dvx * PAN_TIME, y * speed * dt - dvy * PAN_TIME)
    if (Math.abs(v.x) < 1 || this.center.x === beforeX) v.x = 0
    if (Math.abs(v.y) < 1 || this.center.y === beforeY) v.y = 0
    return this.center.x !== beforeX || this.center.y !== beforeY
  }
  scaleTo(zoom: number, anchor?: Point) {
    this.target = clamp(zoom, this.min, MAX_ZOOM)
    this.autoFit = false
    this.anchor = anchor
    this.follow = undefined
  }
  overview(immediate = false) {
    this.focus({ x: W / 2, y: H / 2 }, this.fit, immediate)
    this.autoFit = true
  }
  focus(pos: Point, zoom = 2, immediate = false) {
    this.stopPan()
    this.scaleTo(zoom)
    this.follow = { x: clamp(pos.x, 0, W), y: clamp(pos.y, 0, H) }
    if (immediate) {
      this.zoom = this.target
      this.center = this.follow
      this.follow = undefined
    }
  }
  // Exponential easing in log space keeps the same perceived speed at all scales.
  step(dt: number) {
    dt = Math.min(dt, 0.05)
    const panned = this.stepPan(dt)
    if (this.zoom === this.target && !this.follow) return panned
    const k = 1 - Math.exp(-dt * 15)
    const pivot = this.anchor && this.position(this.anchor)
    const delta = Math.log(this.target / this.zoom)
    this.zoom = Math.abs(delta) < 0.001 ? this.target : this.zoom * Math.exp(delta * k)
    if (this.anchor && pivot) {
      const after = this.position(this.anchor)
      this.center.x += pivot.x - after.x
      this.center.y += pivot.y - after.y
    }
    if (this.follow) {
      this.center.x += (this.follow.x - this.center.x) * k
      this.center.y += (this.follow.y - this.center.y) * k
      if (
        this.zoom === this.target &&
        Math.hypot(this.follow.x - this.center.x, this.follow.y - this.center.y) * this.size < 0.3
      ) {
        this.center = this.follow
        this.follow = undefined
      }
    }
    this.bound()
    return true
  }
}
