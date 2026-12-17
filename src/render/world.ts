import 'pixi.js/prepare'
import { Application, Container, RendererType, Sprite, Texture } from 'pixi.js'
import { rotatingTop, interpolateAngle } from '../game/angles'
import { planRow } from '../game/construction'
import { Viewport } from './camera'
import type { SelectionDrag } from './selection'
import {
  buildingBox,
  drawBuildingBox,
  drawBuildGrid,
  drawBuildNumber,
  drawConstruction,
} from './buildGrid'
import { CanvasWaves, Waves, waveStrength } from './waves'
import { Forest } from './forest'
import { Flows } from './flows'
import { CombatView } from './combat'
import { DESTRUCTION_TICKS, destructionTick } from './destruction'
import { drawGoals, positionAt } from './goals'
import { art, chassisHalfSize, spriteScale, strategicIcon, type LayerArt } from './art'
import { TankTracks } from './tracks'
import { mineFrame, mineOverlay, type MineLayer } from './mine'
import { paintGround, S, OVERVIEW_PITCH, canvas } from './ground'
import { SHADOW } from './lighting'
import { building, buildingHalfSize, defs, isTower, trackedVehicle, type Kind } from '../game/catalog'
import {
  W,
  H,
  Tile,
  TICKS_PER_SECOND,
  TICK_MS,
  colors,
  playerName,
  inside,
  BUILD_RANGE,
  isEnemyHQ,
  HQ_PROTECTION_RADIUS,
  visibleTowerRange,
  buildProgress,
  clamp,
  teams,
  type Terrain,
  type Point,
  type Snapshot,
  type Entity,
  type Config,
} from '../game/model'
export type Frame = {
  state: Snapshot
  map: Terrain
  config: Config
  live: boolean
  selected: number[]
  builders: Entity[]
  build?: Kind
  speed: number
}
type Piece = {
  unit: Sprite
  shadow: Sprite
  top?: Sprite
  barrel?: Sprite
  tracks?: TankTracks
  mine?: Record<MineLayer, Sprite>
  icon: Sprite
  from: Entity
  to: Entity
  screen?: Point
}
function destroyPiece(p: Piece) {
  p.mine?.machinery.destroy()
  p.mine?.smoke.destroy()
  p.top?.destroy()
  p.barrel?.destroy()
  p.icon.destroy()
  p.unit.destroy()
  p.shadow.destroy()
}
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
  private submerged = new Container()
  private shadows = new Container()
  private pieces = new Container()
  // Exhaust crosses tile boundaries, so it must follow every building,
  // regardless of the order in which neighbouring sites were built.
  private exhaust = new Container()
  private symbols = new Container()
  private tokens = new Map<number, Piece>()
  private retiring = new Map<Piece, number>()
  private textures = new Map<string, Texture>()
  private hud = canvas(1, 1)
  private resizeObserver?: ResizeObserver
  private resizePending = true
  private ratio = 1
  private frame!: Frame
  private changed = 0
  private moving = false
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
    this.pieces.sortableChildren = true
    this.world.addChild(
      this.ground,
      this.closeGround,
      this.submerged,
      this.flows,
      this.forest,
      this.shadows,
      this.pieces,
      this.exhaust,
      this.symbols,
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
      const piece = this.tokens.get(e.id)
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
  private texture(kind: Kind, p: number, part: LayerArt | 'icon' = 'whole', left = 0, right = 0) {
    const paint = this.frame.config.slots[p].color
    // Four link positions per belt. All tanks of the same paint and size
    // share at most 16 bodies, without adding any sprites to the scene.
    const key = kind + paint + part + left + right
    if (!this.textures.has(key)) {
      const t = Texture.from(
        part === 'icon' ? strategicIcon(kind, paint) : art(kind, paint, part, left, right),
      )
      t.source.scaleMode = part === 'icon' ? 'linear' : 'nearest'
      this.textures.set(key, t)
    }
    return this.textures.get(key)!
  }
  private drawBlueprint(kind: Kind, pos: Point, valid: boolean | 'planned', number?: number) {
    const box = buildingBox(this.view, pos, kind)
    const { x, y, width, height } = box
    if (x + width < 0 || y + height < 0 || x > this.width || y > this.height) return
    const c = this.hud
    const planned = valid === 'planned'
    if (width >= 12) {
      c.save()
      if (planned) {
        c.fillStyle = '#102e42a8'
        c.fillRect(x, y, width, height)
      }
      const sprite = this.texture(kind, 0).source.resource
      const size = sprite.width * this.view.zoom * spriteScale(kind)
      c.imageSmoothingEnabled = false
      c.globalAlpha = planned ? 0.49 : valid ? 0.8 : 0.45
      c.drawImage(sprite, x + (width - size) / 2, y + (height - size) / 2, size, size)
      c.restore()
    }
    drawBuildingBox(c, box, valid)
    if (number) drawBuildNumber(c, box, number, planned ? '#9ff6ed' : '#caff95')
  }
  private mineTexture(layer: MineLayer, frame: number) {
    const key = layer + frame
    let texture = this.textures.get(key)
    if (!texture) {
      texture = Texture.from(mineOverlay(layer, frame))
      texture.source.scaleMode = 'nearest'
      this.textures.set(key, texture)
    }
    return texture
  }
  private make(e: Entity): Piece {
    const split = rotatingTop(e.kind) || e.kind === 'heli' || e.kind === 'bomber'
    const mine = e.kind === 'mine' ? { machinery: new Sprite(), smoke: new Sprite() } : undefined
    const texture = this.texture(e.kind, e.p, split || mine ? 'body' : 'whole')
    const unit = new Sprite(texture),
      shadow = new Sprite(texture)
    const top = split ? new Sprite(this.texture(e.kind, e.p, 'top')) : undefined
    const barrel = split ? new Sprite(this.texture(e.kind, e.p, 'barrel')) : undefined
    const icon = new Sprite(this.texture(e.kind, e.p, 'icon'))
    icon.anchor.set(0.5)
    const scale = spriteScale(e.kind)
    for (const s of [unit, shadow, barrel, top, mine?.machinery, mine?.smoke])
      if (s) {
        s.anchor.set(0.5)
        s.scale.set(scale)
      }
    shadow.tint = SHADOW.color
    shadow.alpha = building(e.kind) ? 0.27 : 0.38
    this.shadows.addChild(shadow)
    if (e.kind === 'sub') {
      this.submerged.addChild(unit)
      unit.alpha = 0.68
    } else this.pieces.addChild(unit)
    if (mine) {
      this.pieces.addChild(mine.machinery)
      this.exhaust.addChild(mine.smoke)
    }
    if (barrel) this.pieces.addChild(barrel)
    if (top) this.pieces.addChild(top)
    if (defs[e.kind].layer === 'air') {
      unit.zIndex = 1
      if (top && barrel) top.zIndex = barrel.zIndex = 1
    }
    this.symbols.addChild(icon)
    const tracks = trackedVehicle(e.kind) ? new TankTracks() : undefined
    return { unit, shadow, icon, top, barrel, tracks, mine, from: e, to: e }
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
      this.moving = false
      this.combat.update(
        !mapChanged && previous && previous.tick < f.state.tick ? previous : undefined,
        f.state,
      )
    }
    if (!f.speed && f.state.winner === null) this.changed = 0
    if (this.frame?.build && !f.build) this.mouse = this.buildStart = undefined
    this.frame = f
    if (mapChanged || !f.live || (previous && f.state.tick < previous.tick)) {
      for (const piece of this.retiring.keys()) destroyPiece(piece)
      this.retiring.clear()
    }
    if (mapChanged) {
      this.loadGround(f.map)
      this.reset(true)
    }
    if (newState) {
      this.forest.sync(f.state, !f.speed)
      const ids = new Set(f.state.entities.map((e) => e.id))
      const deaths = new Map<number, number>()
      if (!mapChanged && f.live)
        for (const fx of f.state.fx) if (fx.type === 'boom') deaths.set(fx.source, destructionTick(fx))
      for (const [id, p] of this.tokens)
        if (mapChanged || recolored || !ids.has(id)) {
          const death = deaths.get(id)
          if (death !== undefined) this.retiring.set(p, death)
          else destroyPiece(p)
          this.tokens.delete(id)
        }
      for (const e of f.state.entities) {
        let piece = this.tokens.get(e.id)
        if (!piece) {
          piece = this.make(e)
          this.tokens.set(e.id, piece)
        }
        if (newTick) {
          piece.from = piece.to
          piece.tracks?.advance(piece.from, e)
          if (piece.from.x !== e.x || piece.from.y !== e.y) this.moving = true
        }
        piece.to = e
      }
    }
    this.redraw = true
  }
  private drawRange(pos: Point, kind: Kind, owner: number) {
    const { range } = defs[kind]
    if (range <= 0) return
    const c = this.hud
    const { x, y } = this.screen(pos)
    const radius = range * this.size
    // A circle can extend on screen from an off-screen building.
    if (x + radius < 0 || y + radius < 0 || x - radius > this.width || y - radius > this.height) return
    c.save()
    c.beginPath()
    c.arc(x, y, radius, 0, 2 * Math.PI)
    c.strokeStyle = kind === 'repairTower' ? '#65f7b4' : colors[this.frame.config.slots[owner].color]
    c.lineWidth = 2
    c.stroke()
    c.restore()
  }
  private drawTowerRanges(selected: Set<number>) {
    for (const id of selected) {
      const tower = this.tokens.get(id)?.to
      if (!tower) continue
      const range = visibleTowerRange(this.frame.config, tower)
      if (!range) continue
      this.drawRange(tower, tower.kind, tower.p)
    }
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
      (!far || this.moving || this.frame.state.projectiles.length > 0 || this.frame.state.fx.length > 0)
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
      this.waves = this.world.addChildAt(layer, this.world.getChildIndex(this.submerged))
    }
    if (this.waves) {
      this.waves.visible = movingLiquid
      if (movingLiquid) this.waves.animate(this.view, this.elapsed, this.water, this.lava, alpha)
    }
    this.ground.visible = alpha < 1 && !(movingLiquid && gpu)
    if (movingLiquid) this.flows.animate(this.view, this.elapsed)
    this.forest.renderTrees(this.view, alpha)
    this.pieces.visible = this.shadows.visible = this.exhaust.visible = detail > 0
    this.submerged.alpha = this.pieces.alpha = this.shadows.alpha = this.exhaust.alpha = detail
    this.symbols.visible = detail < 1
    this.symbols.alpha = 1 - detail
    const { state, live, config, selected, build, builders } = this.frame,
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
    for (const [piece, death] of this.retiring) {
      if (time < death && live) continue
      destroyPiece(piece)
      this.retiring.delete(piece)
    }
    const selectedSet = new Set(selected)
    const sequence = new Map<number, number>()
    if (live) {
      if (build) {
        drawBuildGrid(c, this.view)
        for (const e of state.entities) {
          if (isEnemyHQ(config, 0, e)) ring(e, HQ_PROTECTION_RADIUS, '#ff5958', 1, '#ff183f50')
          if (e.kind === 'repairTower' && e.p === 0 && !e.buildRemaining)
            ring(e, defs.repairTower.range, '#65f7b480', 1, '#65f7b410')
        }
      }
      if (!config.watch) {
        for (const unit of builders)
          ring(unit, BUILD_RANGE, '#a5ed83', 1, build ? '#a5ed831c' : undefined)
        // Shared sites have one label. Prefer the order of the selected crew.
        const queues = Object.entries(state.buildQueues).sort(
          ([a], [b]) => Number(selectedSet.has(+b)) - Number(selectedSet.has(+a)),
        )
        for (const [, queue] of queues)
          queue?.forEach((id, i) => {
            if (!sequence.has(id)) sequence.set(id, i + 1)
          })
        for (const plan of state.plans)
          this.drawBlueprint(plan.kind, plan, 'planned', sequence.get(plan.id))
      }
      this.drawTowerRanges(selectedSet)
      drawGoals(c, this.view, state.goals, selectedSet, this.tokens, blend, simulationTime)
    }
    for (const e of state.entities) {
      const piece = this.tokens.get(e.id)!
      const { unit, shadow, top, barrel, tracks, mine, icon, from } = piece
      const pos = positionAt(piece, blend)
      piece.screen = this.screen(pos)
      const { x, y } = piece.screen,
        color = colors[config.slots[e.p].color],
        s = this.size
      const visible =
        x >= -3 * s - 45 &&
        y >= -3 * s - 20 &&
        x <= this.width + 3 * s + 45 &&
        y <= this.height + 4 * s + 35
      icon.visible = detail < 1 && visible
      unit.visible = visible && detail > 0
      shadow.visible = unit.visible && e.kind !== 'sub'
      if (top) top.visible = unit.visible
      if (barrel) barrel.visible = unit.visible
      if (mine) {
        mine.machinery.visible = unit.visible
        mine.smoke.visible = unit.visible && live && !e.buildRemaining
      }
      if (!visible) continue
      const selectedUnit = selectedSet.has(e.id)
      const progress = e.buildRemaining
        ? buildProgress(from) * (1 - blend) + buildProgress(e) * blend
        : 1
      const box = selectedUnit && building(e.kind) ? buildingBox(this.view, pos, e.kind) : undefined
      if (box) drawBuildingBox(c, box)
      if (icon.visible) {
        const pixels =
          e.kind === 'hq'
            ? clamp(s * 5.4, 16, 34)
            : building(e.kind)
              ? clamp(s * (isTower(e.kind) ? 2 : 2.8), 6, 20)
              : e.kind === 'builder'
                ? clamp(s * 1.3, 5, 10)
                : clamp(s * 2, 5, 14)
        icon.scale.set(pixels / 32 / this.view.zoom)
        icon.alpha = 0.55 + 0.45 * progress
        icon.position.set(pos.x * S, pos.y * S)
        if (far && selectedUnit && !box) ring(pos, (pixels * 0.62 + 2) / s, '#f3ffb6')
      }
      if (unit.visible) {
        if (building(e.kind)) {
          const alpha = this.forest.reveal(e.id, time) * (0.38 + 0.62 * progress)
          unit.alpha = alpha
          shadow.alpha = 0.27 * alpha
          if (top && barrel) top.alpha = barrel.alpha = alpha
        }
        unit.position.set(pos.x * S, pos.y * S)
        if (mine) {
          const frame = mine.smoke.visible ? mineFrame(simulationTime, e.id) : -1
          mine.machinery.texture = this.mineTexture('machinery', frame)
          mine.machinery.position.copyFrom(unit.position)
          mine.machinery.alpha = unit.alpha
          if (mine.smoke.visible) {
            mine.smoke.texture = this.mineTexture('smoke', frame)
            mine.smoke.position.copyFrom(unit.position)
            mine.smoke.alpha = unit.alpha
          }
        }
        if (!building(e.kind)) unit.rotation = interpolateAngle(from.angle, e.angle, blend)
        if (tracks?.sample(blend))
          unit.texture = this.texture(e.kind, e.p, 'body', tracks.left, tracks.right)
        if (top && barrel) {
          const aim = rotatingTop(e.kind) ? interpolateAngle(from.aim, e.aim, blend) : unit.rotation
          const kick = (this.combat.kicks.get(e.id) ?? 0) * spriteScale(e.kind)
          // On the bomber these two layers are the port and starboard rails.
          const right = this.combat.rightWing.has(e.id)
          const recoil = right ? top : barrel
          const fixed = right ? barrel : top
          recoil.position.set(unit.x - Math.cos(aim) * kick, unit.y - Math.sin(aim) * kick)
          fixed.position.copyFrom(unit.position)
          barrel.rotation = aim + (building(e.kind) ? Math.PI / 2 : 0)
          if (e.kind === 'heli') {
            top.rotation = this.elapsed * 13 + e.id
            if (this.frame.speed) this.redraw = true
          } else top.rotation = barrel.rotation
        }
        const off = defs[e.kind].layer === 'air' ? 5 : isTower(e.kind) ? 1.5 : building(e.kind) ? 3 : 1
        shadow.position.set(unit.x + off * SHADOW.x, unit.y + off * SHADOW.y)
        shadow.rotation = unit.rotation
        if (!far && selectedUnit && !box)
          ring(pos, e.kind === 'builder' ? 0.53 : 0.99, '#efffaf', 1, '#cefb6133')
      }
      if (e.kind === 'hq' && (live || s < 4.5)) {
        const by = box
          ? box.y - 21
          : y - ((1 - detail) * Math.max(20, s * 2.7 + 11) + detail * (s * 2.3 + 10))
        c.font = 'bold 12px system-ui,sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillStyle = '#101a24ec'
        c.strokeStyle = color
        c.lineWidth = 1.4
        c.beginPath()
        const label = playerName(config.slots[e.p], e.p)
        const width = Math.max(28, Math.min(96, c.measureText(label).width + 10))
        c.roundRect(x - width / 2, by - 8, width, 17, 4)
        c.fill()
        c.stroke()
        c.fillStyle = 'white'
        c.fillText(label, x, by + 1, width - 8)
      } else if (e.kind === 'hq') {
        const mine = e.p === 0 && !config.watch
        const text =
          playerName(config.slots[e.p], e.p) +
          (mine ? '  ·  你' : '  ·  ' + teams[config.slots[e.p].team] + ' 队')
        c.font = 'bold 13px system-ui, sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        const tw = Math.ceil(c.measureText(text).width / 2) + 11
        const by = y - 2.5 * s - 21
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
      if (e.buildRemaining) {
        const siteBox = box ?? buildingBox(this.view, pos, e.kind)
        drawConstruction(c, siteBox, progress)
        const number = sequence.get(e.id)
        if (number && sequence.size > 1)
          drawBuildNumber(c, siteBox, number, number === 1 ? '#ffcf70' : '#9ff6ed')
        continue
      }
      const hp = e.hp + (this.combat.pendingDamage.get(e.id) ?? 0)
      if (live && (!far || selectedUnit) && (hp < defs[e.kind].hp || selectedUnit || e.queue.length)) {
        const half = buildingHalfSize(e.kind)
        const span = half ? Math.min(2.7, 1.8 * half) : e.kind === 'builder' ? 0.8 : 1.45
        const w = clamp(s * span, 18, 90)
        const y1 = half
          ? y - s * half - (e.queue.length ? 11 : 8)
          : y - s * (e.kind === 'builder' ? 0.7 : 1)
        c.fillStyle = '#0e1922'
        c.fillRect(x - w / 2 - 1, y1 - 1, w + 2, 5)
        c.fillStyle = hp < defs[e.kind].hp * 0.3 ? '#ff714a' : color
        c.fillRect(x - w / 2, y1, (w * hp) / defs[e.kind].hp, 3)
        if (e.queue.length) {
          c.fillStyle = '#ffed89'
          c.fillRect(x - w / 2, y1 + 4, (w * e.work) / (defs[e.queue[0]].seconds * TICKS_PER_SECOND), 2)
        }
      }
    }
    this.app.render()
    this.forest.drawDust(c, this.view, time)
    this.combat.draw(c, this.view, state, time, config.slots)
    for (const fx of state.fx) {
      if (fx.type !== 'construction' && fx.type !== 'ready') continue
      const age = state.tick - fx.tick + blend
      c.globalAlpha = clamp(1 - age / 6, 0, 1)
      if (fx.type === 'construction') {
        const kind = this.tokens.get(fx.source)?.to.kind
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
    let placementError = ''
    if (build && this.mouse && !this.drag) {
      const pointer = this.position(this.mouse)
      const start = this.buildStart ?? pointer
      if (inside(start.x, start.y)) {
        const row = planRow(
          this.frame,
          {
            type: 'build',
            ids: builders.map((u) => u.id),
            kind: build,
            ...start,
            end: this.buildStart ? pointer : undefined,
          },
          state.plans,
        )
        const last = row.at(-1)
        if (last) this.drawRange(last.pos, build, 0)
        let count = 0,
          cost = 0
        for (const item of row) {
          if ('error' in item) {
            placementError = item.error
            this.drawBlueprint(build, item.pos, false)
          } else {
            if (!item.plan.existing) cost += defs[build].cost
            count++
            this.drawBlueprint(build, item.pos, true, row.length > 1 ? count : undefined)
          }
        }
        if (count && row.length > 1) {
          const skip = row.length - count
          placementError = `${count} 座 · ${cost} 金，逐座扣费${skip ? ' · 跳过 ' + skip + ' 处' : ''} · 松开确认`
        } else if (cost > state.players[0].gold) {
          placementError = '点击规划 · 金币足够后自动开工 · 拖动成排'
        }
      }
    }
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
    for (const t of this.textures.values()) t.destroy(true)
    this.hud.canvas.remove()
  }
}
