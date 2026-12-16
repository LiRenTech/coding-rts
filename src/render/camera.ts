import { W, H, clamp, type Point } from '../game/model'
import { S } from './ground'
export const MAX_ZOOM = 5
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
  contains(p: Point) {
    const { x, y } = this.screen(p)
    return x >= 0 && x <= this.width && y >= 0 && y <= this.height
  }
  pan(dx: number, dy: number) {
    this.autoFit = false
    this.anchor = this.follow = undefined
    this.center.x -= dx / this.size
    this.center.y -= dy / this.size
    this.bound()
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
    if (this.zoom === this.target && !this.follow) return false
    const k = 1 - Math.exp(-Math.min(dt, 0.05) * 15)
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
