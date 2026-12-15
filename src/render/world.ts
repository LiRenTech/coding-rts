import { Application, Container, Sprite, Texture } from 'pixi.js'
import { art } from './art'
import { paintGround, S, canvas } from './ground'
import {
  W,
  H,
  colors,
  idx,
  cell,
  inside,
  placement,
  building,
  clamp,
  stat,
  defs,
  teams,
  type Terrain,
  type Point,
  type State,
  type Entity,
  type Config,
  type Kind,
} from '../game/model'
export type Frame = {
  state: State
  map: Terrain
  config: Config
  live: boolean
  selected: number[]
  build?: Kind
  speed: number
}
type Piece = { unit: Sprite; shadow: Sprite; from: Point; to: Point }
export class World {
  app = new Application()
  world = new Container()
  private ground = new Sprite()
  private shadows = new Container()
  private pieces = new Container()
  private tokens = new Map<number, Piece>()
  private textures = new Map<string, Texture>()
  private hud = canvas(1, 1)
  private resizeObserver?: ResizeObserver
  private ratio = 1
  private size = 1
  private width = 1
  private height = 1
  private center: Point = { x: W / 2, y: H / 2 }
  private frame!: Frame
  private changed = 0
  private redraw = true
  private stopped = false
  private raf = 0
  zoom = 1
  drag?: { start: Point; end: Point }
  mouse?: Point
  mark?: Point & { time: number; attack: boolean }
  constructor(private host: HTMLDivElement) {}
  async init() {
    this.ratio = Math.min(2, devicePixelRatio || 1)
    const gpu = !!document.createElement('canvas').getContext('webgl2')
    await this.app.init({
      width: 10,
      height: 10,
      resolution: this.ratio,
      autoDensity: true,
      antialias: false,
      preference: gpu ? 'webgl' : 'canvas',
      background: 0x1c6390,
      autoStart: false,
    })
    if (this.stopped) {
      this.app.destroy(true)
      return
    }
    this.app.stage.addChild(this.world)
    this.world.addChild(this.ground, this.shadows, this.pieces)
    this.host.append(this.app.canvas, this.hud.canvas)
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(this.host)
    this.resize()
    this.draw()
  }
  private resize() {
    this.width = this.host.clientWidth || 1
    this.height = this.host.clientHeight || 1
    this.app.renderer.resize(this.width, this.height)
    this.hud.canvas.width = this.width * this.ratio
    this.hud.canvas.height = this.height * this.ratio
    this.hud.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    this.layout()
  }
  private layout() {
    const fit = Math.min(this.width / W, this.height / H)
    this.size = Math.min(Math.max(this.width / W, this.height / H), fit * 1.18) * this.zoom
    const dx = Math.min(W / 2, this.width / this.size / 2),
      dy = Math.min(H / 2, this.height / this.size / 2)
    this.center.x = clamp(this.center.x, dx, W - dx)
    this.center.y = clamp(this.center.y, dy, H - dy)
    this.world.scale.set(this.size / S)
    this.world.position.set(
      this.width / 2 - this.center.x * this.size,
      this.height / 2 - this.center.y * this.size,
    )
    this.redraw = true
  }
  camera(zoom: number, anchor?: Point) {
    const pos = anchor ? this.position(anchor) : undefined
    this.zoom = clamp(zoom, 1, 4)
    this.layout()
    if (anchor && pos) {
      const after = this.position(anchor)
      this.center.x += pos.x - after.x
      this.center.y += pos.y - after.y
      this.layout()
    }
  }
  pan(dx: number, dy: number) {
    this.center.x -= dx / this.size
    this.center.y -= dy / this.size
    this.layout()
  }
  focus(pos: Point, zoom = 2) {
    this.center = { x: pos.x, y: pos.y }
    this.camera(zoom)
  }
  reset() {
    this.center = { x: W / 2, y: H / 2 }
    this.camera(1)
  }
  position(pos: Point) {
    return { x: (pos.x - this.world.x) / this.size, y: (pos.y - this.world.y) / this.size }
  }
  screen(pos: Point) {
    return { x: pos.x * this.size + this.world.x, y: pos.y * this.size + this.world.y }
  }
  refresh() {
    this.redraw = true
  }
  private texture(kind: Kind, p: number) {
    const key = kind + p
    if (!this.textures.has(key)) {
      const t = Texture.from(art(kind, p))
      t.source.scaleMode = 'nearest'
      this.textures.set(key, t)
    }
    return this.textures.get(key)!
  }
  private make(e: Entity): Piece {
    const texture = this.texture(e.kind, e.p)
    const unit = new Sprite(texture),
      shadow = new Sprite(texture)
    const scale =
      e.kind === 'hq'
        ? 1.23
        : e.kind === 'mine'
          ? 0.98
          : building(e.kind)
            ? 1.02
            : e.kind === 'tank'
              ? 0.95
              : 1.03
    for (const s of [unit, shadow]) {
      s.anchor.set(0.5)
      s.scale.set(scale)
    }
    shadow.tint = 0x102229
    shadow.alpha = building(e.kind) ? 0.27 : 0.38
    this.shadows.addChild(shadow)
    this.pieces.addChild(unit)
    return { unit, shadow, from: e, to: e }
  }
  update(f: Frame) {
    const mapChanged = f.map !== this.frame?.map
    const newState = f.state !== this.frame?.state
    this.frame = f
    if (mapChanged) {
      if (this.ground.texture !== Texture.EMPTY) this.ground.texture.destroy(true)
      const surface = Texture.from(paintGround(f.map))
      surface.source.scaleMode = 'nearest'
      this.ground.texture = surface
      this.reset()
    }
    if (newState) {
      this.changed = performance.now()
      const ids = new Set(f.state.entities.map((e) => e.id))
      for (const [id, p] of this.tokens)
        if (mapChanged || !ids.has(id)) {
          p.unit.destroy()
          p.shadow.destroy()
          this.tokens.delete(id)
        }
      for (const e of f.state.entities) {
        let piece = this.tokens.get(e.id)
        if (!piece) {
          piece = this.make(e)
          this.tokens.set(e.id, piece)
        }
        piece.from = piece.to
        piece.to = e
      }
    }
    this.redraw = true
  }
  private draw = () => {
    if (this.stopped) return
    this.raf = requestAnimationFrame(this.draw)
    if (!this.frame) return
    const now = performance.now(),
      blend = this.frame.speed
        ? clamp(((now - this.changed) * Math.min(2, this.frame.speed)) / 100, 0, 1)
        : 1
    if (!this.redraw && !this.mark) return
    this.redraw = blend < 1
    const { state, live, config, selected, build, map } = this.frame,
      c = this.hud
    c.clearRect(0, 0, this.width, this.height)
    const ring = (pt: Point, r: number, color: string, ratio = 1, fill?: string) => {
      const { x, y } = this.screen(pt)
      c.beginPath()
      c.ellipse(x, y, r * this.size, r * this.size * ratio, 0, 0, 2 * Math.PI)
      if (fill) {
        c.fillStyle = fill
        c.fill()
      }
      c.lineWidth = 1.8
      c.strokeStyle = color
      c.stroke()
    }
    for (const e of state.entities) {
      const { unit, shadow, from } = this.tokens.get(e.id)!
      const pos = { x: from.x + (e.x - from.x) * blend, y: from.y + (e.y - from.y) * blend }
      unit.position.set(pos.x * S, pos.y * S)
      if (!building(e.kind)) unit.rotation = e.angle
      const off = defs[e.kind][8] === 'air' ? 8 : 3
      shadow.position.set(unit.x + off * 0.64, unit.y + off)
      shadow.rotation = unit.rotation
      const { x, y } = this.screen(pos),
        color = colors[e.p],
        s = this.size
      if (selected.includes(e.id))
        ring(pos, building(e.kind) ? 1.93 : 0.99, '#efffaf', 0.82, '#cefb6133')
      if (e.kind === 'hq' && (live || s < 11)) {
        const by = live ? y - s * 1.8 : y - s * 2.6 - 9
        c.font = 'bold 12px system-ui,sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillStyle = '#101a24ec'
        c.strokeStyle = color
        c.lineWidth = 1.4
        c.beginPath()
        c.roundRect(x - 14, by - 8, 28, 17, 4)
        c.fill()
        c.stroke()
        c.fillStyle = 'white'
        c.fillText('P' + (e.p + 1), x, by + 1)
      } else if (e.kind === 'hq') {
        const mine = e.p === 0 && !config.watch
        const text =
          'P' + (e.p + 1) + (mine ? '  ·  你' : '  ·  ' + teams[config.slots[e.p].team] + ' 队')
        c.font = 'bold 13px system-ui, sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        const tw = Math.ceil(c.measureText(text).width / 2) + 11
        const by = y - 2.5 * s - 18
        c.fillStyle = '#101a24ed'
        c.strokeStyle = color
        c.lineWidth = 1.8
        c.beginPath()
        c.roundRect(Math.round(x - tw), Math.round(by - 12), tw * 2, 25, 5)
        c.fill()
        c.stroke()
        c.fillStyle = color
        c.beginPath()
        c.moveTo(x - 5, by + 13)
        c.lineTo(x + 5, by + 13)
        c.lineTo(x, by + 18)
        c.fill()
        c.fillStyle = '#fff'
        c.fillText(text, x, by + 1)
      }
      if (live && (e.hp < defs[e.kind][2] || selected.includes(e.id) || e.queue.length)) {
        const w = clamp(s * (building(e.kind) ? 2.7 : 1.45), 18, 90)
        const y1 = y - s * (e.kind === 'hq' ? 2.38 : building(e.kind) ? 1.65 : 1)
        c.fillStyle = '#0e1922'
        c.fillRect(x - w / 2 - 1, y1 - 1, w + 2, 5)
        c.fillStyle = e.hp < defs[e.kind][2] * 0.3 ? '#ff714a' : color
        c.fillRect(x - w / 2, y1, (w * e.hp) / defs[e.kind][2], 3)
        if (e.queue.length) {
          c.fillStyle = '#ffed89'
          c.fillRect(x - w / 2, y1 + 4, (w * e.work) / (stat(e.queue[0]).seconds * 10), 2)
        }
      }
    }
    this.app.render()
    for (const fx of state.fx) {
      const a = this.screen(fx),
        age = state.tick - fx.tick + blend
      if (fx.to) {
        const b = this.screen(fx.to)
        c.globalAlpha = clamp(1 - age / 3, 0, 1)
        c.beginPath()
        c.moveTo(a.x, a.y)
        c.lineTo(b.x, b.y)
        c.strokeStyle = '#ffdc69'
        c.lineWidth = 2.2
        c.stroke()
        ring(fx.to, 0.12 + age * 0.08, '#fff8ca', 1, '#ffbf43')
      } else {
        c.globalAlpha = clamp(1 - age / 6, 0, 1)
        if (fx.type === 'boom') {
          ring(fx, 0.42 + age * 0.22, '#ff9c38', 1, '#f4702c')
          ring(fx, 0.3 + age * 0.12, '#fff8ae', 1, '#ffdb59')
        } else ring(fx, 0.45 + age * 0.12, colors[fx.p])
      }
      c.globalAlpha = 1
    }
    if (this.mark) {
      const age = (now - this.mark.time) / 500
      if (age > 1) this.mark = undefined
      else ring(this.mark, 0.18 + age * 0.75, this.mark.attack ? '#ff5638' : '#d9ff63', 0.8)
    }
    if (build && this.mouse) {
      const home = state.entities.find((e) => e.p === 0 && e.kind === 'hq')
      if (home) {
        c.setLineDash([5, 5])
        ring(home, build === 'port' ? 17 : 10, '#e4ffbba6', 1, '#cafe9e18')
        c.setLineDash([])
      }
      const p = this.position(this.mouse)
      if (inside(p.x, p.y)) {
        const snap = cell(idx(p.x, p.y)),
          valid = !placement(map, state, 0, build, snap),
          pt = this.screen(snap)
        ring(snap, 1.7, valid ? '#c3ff7e' : '#ff504e', 0.9, valid ? '#bcff7466' : '#ff504e66')
        c.globalAlpha = 0.8
        c.drawImage(
          this.texture(build, 0).source.resource,
          pt.x - 2 * this.size,
          pt.y - 2 * this.size,
          4 * this.size,
          4 * this.size,
        )
        c.globalAlpha = 1
      }
    }
    if (this.drag) {
      const { start: a, end: b } = this.drag
      c.strokeStyle = '#dbffac'
      c.fillStyle = '#b3f75e30'
      c.lineWidth = 1.5
      c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
      c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
    }
  }
  destroy() {
    this.stopped = true
    cancelAnimationFrame(this.raf)
    this.resizeObserver?.disconnect()
    if (this.ground.texture && this.ground.texture !== Texture.EMPTY) this.ground.texture.destroy(true)
    if (this.app.renderer) this.app.destroy(true, { children: true })
    for (const t of this.textures.values()) t.destroy(true)
    this.hud.canvas.remove()
  }
}
