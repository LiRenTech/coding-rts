import 'pixi.js/prepare'
import { Application, Container, RendererType, Sprite, Texture } from 'pixi.js'
import { Viewport } from './camera'
import type { SelectionDrag } from './selection'
import { buildingBox } from './buildGrid'
import { CanvasWaves, Waves, waveStrength } from './waves'
import { Forest } from './forest'
import { Flows } from './flows'
import { CombatView } from './combat'
import { DESTRUCTION_TICKS } from './destruction'
import { drawGoals } from './goals'
import { chassisHalfSize, spriteScale } from './art'
import { paintGround, OVERVIEW_PITCH } from './ground'
import { S, canvas } from './drawing'
import { buildingHalfSize } from '../game/catalog'
import { W, H, Tile, TICK_MS, colors, clamp, type Terrain, type Point } from '../game/model'
import type { Frame } from './frame'

import { UnitLayer } from './unitLayer'
import { BuildOverlay } from './buildOverlay'

export type { Frame } from './frame'

export class World {
  app = new Application()
  world = new Container()
  readonly view = new Viewport()
  private ground = new Sprite()
  private closeGround = new Sprite()
  private overview?: Texture
  private detail?: Texture
  private painter?: Worker
  private waves?: Waves | CanvasWaves
  private water = 0
  private lava = 0
  private forest = new Forest()
  private flows = new Flows()
  private combat = new CombatView()
  private hud = canvas(1, 1)

  private readonly units = new UnitLayer(this.view, this.forest, this.combat)
  private readonly construction = new BuildOverlay(this.hud, this.view, this.units)
  private resizeObserver?: ResizeObserver
  private resizePending = true
  private ratio = 1
  private frame!: Frame
  private changed = 0
  private redraw = true
  private stopped = false
  private raf = 0
  private last = 0
  private waterFrame = -1
  private placementError = ''
  private elapsed = 0
  drag?: SelectionDrag
  mouse?: Point
  buildStart?: Point
  mark?: Point & { time: number; attack: boolean }
  constructor(
    private host: HTMLDivElement,
    private report: (view: Viewport) => void,
    private reportPlacement: (error: string) => void,
  ) {}
  private get size() {
    return this.view.size
  }
  private get width() {
    return this.view.width
  }
  private get height() {
    return this.view.height
  }
  get zoom() {
    return this.view.target
  }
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
      background: 0x000000,
      autoStart: false,
    })
    if (this.stopped) {
      this.app.destroy(true)
      return
    }
    this.app.stage.addChild(this.world)
    this.world.addChild(
      this.ground,
      this.closeGround,
      this.units.submerged,
      this.flows,
      this.forest,
      this.units.shadows,
      this.units.pieces,
      this.units.exhaust,
      this.units.symbols,
    )
    this.host.append(this.app.canvas, this.hud.canvas)
    // Resizing clears both canvases. Do it immediately before drawing, so a
    // sidebar transition never presents an empty frame between resize and paint.
    this.resizeObserver = new ResizeObserver(() => {
      this.resizePending = true
    })
    this.resizeObserver.observe(this.host)
    this.draw()
  }
  private resize() {
    this.resizePending = false
    const width = this.host.clientWidth || 1,
      height = this.host.clientHeight || 1
    if (width === this.width && height === this.height) return
    this.view.resize(width, height)
    this.app.renderer.resize(this.width, this.height)
    this.hud.canvas.width = this.width * this.ratio
    this.hud.canvas.height = this.height * this.ratio
    this.hud.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    this.layout()
  }
  private layout() {
    this.water = this.frame ? waveStrength(this.view, this.frame.map) : 0
    this.lava = this.frame ? waveStrength(this.view, this.frame.map, Tile.Lava) : 0
    this.world.scale.set(this.view.zoom)
    this.world.position.set(this.view.x, this.view.y)
    this.report(this.view)
    this.redraw = true
  }
  camera(zoom: number, anchor?: Point) {
    this.view.scaleTo(zoom, anchor)
  }
  pan(dx: number, dy: number) {
    this.view.pan(dx, dy)
    this.layout()
  }
  focus(pos: Point) {
    this.view.focus(pos, 2)
  }
  reset(immediate = false) {
    this.view.overview(immediate)
    this.layout()
  }
  start(manual: boolean, map: Terrain) {
    if (manual) this.view.focus(map.starts[0], 1.5, true)
    else this.view.overview(true)
    this.layout()
  }
  position(pos: Point) {
    return this.view.position(pos)
  }
  screen(pos: Point) {
    return this.view.screen(pos)
  }
  updateSelection() {
    if (!this.drag) return
    const { state, config } = this.frame
    const manual = !config.watch && state.players[0].alive
    const ids: number[] = []
    const unitIds: number[] = []
    for (const e of state.entities) {
      if (manual && e.p !== 0) continue
      // Use the same interpolated centres and zoom level as the displayed frame.
      const piece = this.units.tokens.get(e.id)
      const center = piece?.screen ?? this.screen(e)
      const footprint = buildingHalfSize(e.kind)
      const half = footprint
        ? footprint * this.size
        : Math.max(
            3,
            this.view.zoom *
              (this.size < 9 && piece?.screen
                ? piece.icon.width / 2
                : chassisHalfSize(e.kind) * spriteScale(e.kind)),
          )
      if (!this.drag.hits(center, half, footprint > 0)) continue
      ids.push(e.id)
      if (!footprint) unitIds.push(e.id)
    }
    this.drag.update(ids, unitIds)
  }
  refresh() {
    this.redraw = true
  }
  private clearGround() {
    this.painter?.terminate()
    this.ground.texture = Texture.EMPTY
    this.closeGround.texture = Texture.EMPTY
    this.waves?.destroy()
    this.waves = undefined
    this.flows.reset([])
    this.overview?.destroy(true)
    this.overview = undefined
    if (this.detail) {
      const resource = this.detail.source.resource
      this.detail.destroy(true)
      resource?.close?.()
      this.detail = undefined
    }
  }
  private loadGround(map: Terrain) {
    this.clearGround()
    const ctx = canvas(W * OVERVIEW_PITCH, H * OVERVIEW_PITCH)
    const { trees, falls } = paintGround(map, ctx, OVERVIEW_PITCH, 'collect')
    this.forest.reset(trees)
    this.flows.reset(falls)
    this.overview = Texture.from(ctx.canvas)
    this.overview.source.scaleMode = 'linear'
    this.ground.texture = this.overview
    this.ground.scale.set(S / OVERVIEW_PITCH)
    const install = (resource: ImageBitmap | HTMLCanvasElement) => {
      this.detail = Texture.from(resource)
      this.detail.source.scaleMode = 'nearest'
      this.closeGround.texture = this.detail
      // Preload independently of the first wheel event at the detail threshold.
      const renderer = this.app.renderer
      if (renderer && 'prepare' in renderer) void renderer.prepare.upload(this.detail)
      this.refresh()
    }
    const fallback = () => {
      const ctx = canvas(W * S, H * S)
      paintGround(map, ctx, S, 'skip')
      install(ctx.canvas)
    }
    if (typeof OffscreenCanvas === 'undefined') {
      fallback()
      return
    }
    const worker = (this.painter = new Worker(new URL('./ground.worker.ts', import.meta.url), {
      type: 'module',
    }))
    worker.onmessage = ({ data }: MessageEvent<ImageBitmap>) => {
      worker.terminate()
      if (this.stopped || this.frame.map !== map) {
        data.close()
        return
      }
      install(data)
    }
    worker.onerror = () => {
      worker.terminate()
      if (!this.stopped && this.frame.map === map) fallback()
    }
    worker.postMessage(map)
  }
  update(f: Frame) {
    const mapChanged = f.map !== this.frame?.map
    const previous = this.frame?.state
    const recolored =
      !mapChanged && f.config.slots.some((slot, p) => slot.color !== this.frame.config.slots[p].color)
    const newState = f.state !== previous || recolored
    const newTick = mapChanged || f.state.tick !== previous?.tick || this.frame?.live !== f.live
    if (newTick) {
      this.changed = performance.now()
      this.combat.update(
        !mapChanged && previous && previous.tick < f.state.tick ? previous : undefined,
        f.state,
      )
    }
    if (!f.speed && f.state.winner === null) this.changed = 0
    if (this.frame?.build && !f.build) this.mouse = this.buildStart = undefined
    this.frame = f
    if (mapChanged || !f.live || (previous && f.state.tick < previous.tick)) {
      this.units.clearRetiring()
    }
    if (mapChanged) {
      this.loadGround(f.map)
      this.reset(true)
    }
    if (newState) {
      this.forest.sync(f.state, !f.speed)
      this.units.sync(f, mapChanged, recolored, newTick)
    }
    this.redraw = true
  }
  private draw = () => {
    if (this.stopped) return
    this.raf = requestAnimationFrame(this.draw)
    if (!this.frame) return
    if (this.resizePending) this.resize()
    const now = performance.now(),
      blend = this.frame.speed
        ? clamp(((now - this.changed) * Math.min(2, this.frame.speed)) / TICK_MS, 0, 1)
        : 1
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0
    this.last = now
    if (this.view.step(dt)) this.layout()
    const far = this.size < 9
    if (this.frame.speed) this.elapsed += dt
    const movingLiquid = (this.lava > 0 || this.water > 0) && !!this.detail
    const gpu = this.app.renderer.type === RendererType.WEBGL
    const waterFrame = movingLiquid ? Math.floor(this.elapsed * (gpu && this.size >= 12 ? 24 : 12)) : 0
    if (!this.redraw && !this.mark && waterFrame === this.waterFrame) return
    this.waterFrame = waterFrame
    this.redraw =
      blend < 1 &&
      (!far ||
        this.units.moving ||
        this.frame.state.projectiles.length > 0 ||
        this.frame.state.fx.length > 0)
    // Crossfade only in the short overlap. At either end a single terrain
    // texture and a single set of unit sprites participate in the draw.
    const detail = clamp((this.size - 7.5) / 3, 0, 1)
    const alpha = this.detail ? detail : 0
    this.closeGround.alpha = alpha
    this.closeGround.visible = alpha > 0 && !(movingLiquid && gpu)
    if (movingLiquid && !this.waves) {
      const layer = gpu
        ? new Waves(this.detail!, this.overview!, this.frame.map)
        : new CanvasWaves(this.frame.map)
      this.waves = this.world.addChildAt(layer, this.world.getChildIndex(this.units.submerged))
    }
    if (this.waves) {
      this.waves.visible = movingLiquid
      if (movingLiquid) this.waves.animate(this.view, this.elapsed, this.water, this.lava, alpha)
    }
    this.ground.visible = alpha < 1 && !(movingLiquid && gpu)
    if (movingLiquid) this.flows.animate(this.view, this.elapsed)
    this.forest.renderTrees(this.view, alpha)
    const { state, live, config, selected } = this.frame,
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
    // Let the last destruction finish behind the results dialog. A normal
    // pause still freezes every shard at the same point in its flight.
    const tail = state.winner === null ? 0 : (now - this.changed) / TICK_MS
    if (state.winner !== null && tail < DESTRUCTION_TICKS) this.redraw = true
    const simulationTime = this.combat.prepare(state, blend)
    const time = simulationTime + tail
    const selectedSet = new Set(selected)

    const sequence = this.construction.drawPlans(this.frame, selectedSet, ring)
    if (live) drawGoals(c, this.view, state.goals, selectedSet, this.units.tokens, blend, simulationTime)
    if (
      this.units.draw(c, this.frame, selectedSet, sequence, ring, {
        detail,
        far,
        blend,
        simulationTime,
        time,
        elapsed: this.elapsed,
      })
    )
      this.redraw = true
    this.app.render()
    this.forest.drawDust(c, this.view, time)
    this.combat.draw(c, this.view, state, time, config.slots)
    for (const fx of state.fx) {
      if (fx.type !== 'construction' && fx.type !== 'ready') continue
      const age = state.tick - fx.tick + blend
      c.globalAlpha = clamp(1 - age / 6, 0, 1)
      if (fx.type === 'construction') {
        const kind = this.units.tokens.get(fx.source)?.to.kind
        if (kind) {
          const box = buildingBox(this.view, fx, kind)
          c.fillStyle = colors[config.slots[fx.p].color] + '44'
          c.fillRect(box.x, box.y, box.width, box.height)
        }
      } else ring(fx, 0.45 + age * 0.12, colors[config.slots[fx.p].color])
      c.globalAlpha = 1
    }
    if (this.mark) {
      const age = (now - this.mark.time) / 500
      if (age > 1) this.mark = undefined
      else ring(this.mark, 0.18 + age * 0.75, this.mark.attack ? '#ff5638' : '#d9ff63', 0.8)
    }

    const placementError = this.construction.preview(
      this.frame,
      this.drag ? undefined : this.mouse,
      this.buildStart,
    )
    if (this.placementError !== placementError) {
      this.placementError = placementError
      this.reportPlacement(placementError)
    }
    this.shadeMapEdges()
    if (this.drag) {
      // Moving units and camera motion can change the set even while the pointer is still.
      this.updateSelection()
      this.drag.draw(c)
    }
  }
  // The HUD layer also masks shadows and effects protruding past the playable map.
  private shadeMapEdges() {
    const c = this.hud,
      { x, y, size, width, height } = this.view
    const right = x + W * size,
      bottom = y + H * size
    const fade = clamp(size * 2.8, 10, 36)
    if (x < -fade && right > width + fade && y < -fade && bottom > height + fade) return
    c.save()
    c.fillStyle = '#000'
    if (x > 0) c.fillRect(0, 0, x, height)
    if (y > 0) c.fillRect(0, 0, width, y)
    if (right < width) c.fillRect(right, 0, width - right, height)
    if (bottom < height) c.fillRect(0, bottom, width, height - bottom)
    const shade = (a: number, b: number, dx: number, dy: number) => {
      const gradient = c.createLinearGradient(a, b, a + dx, b + dy)
      gradient.addColorStop(0, 'rgba(0,0,0,.84)')
      gradient.addColorStop(0.34, 'rgba(0,0,0,.32)')
      gradient.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = gradient
      c.fillRect(a, b, dx || W * size, dy || H * size)
    }
    if (x > -fade) shade(x, y, fade, 0)
    if (y > -fade) shade(x, y, 0, fade)
    if (right < width + fade) shade(right, y, -fade, 0)
    if (bottom < height + fade) shade(x, bottom, 0, -fade)
    c.restore()
  }
  destroy() {
    this.stopped = true
    cancelAnimationFrame(this.raf)
    this.resizeObserver?.disconnect()
    this.clearGround()
    this.forest.reset([])
    if (this.app.renderer) this.app.destroy(true, { children: true })
    this.units.destroy()
    this.hud.canvas.remove()
  }
}
