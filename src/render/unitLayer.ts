import { Container, Sprite, Texture } from 'pixi.js'
import { rotatingTop, interpolateAngle } from '../game/angles'
import type { Viewport } from './camera'
import { buildingBox, drawBuildingBox } from './buildGrid'
import type { Forest } from './forest'
import type { CombatView } from './combat'
import { destructionTick } from './destruction'
import { positionAt } from './goals'
import { art, spriteScale, strategicIcon, type LayerArt } from './art'
import { TankTracks } from './tracks'
import { mineFrame, mineOverlay, type MineLayer } from './mine'
import { S } from './drawing'
import { SHADOW } from './lighting'
import { building, defs, isTower, trackedVehicle, type Kind } from '../game/catalog'
import { buildProgress, clamp, type Point, type Entity } from '../game/model'
import type { Frame, Ring } from './frame'
import { drawUnitStatus } from './unitStatus'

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

export class UnitLayer {
  readonly submerged = new Container()
  readonly shadows = new Container()
  readonly pieces = new Container()
  // Exhaust crosses tile boundaries, so it must follow every building,
  // regardless of the order in which neighbouring sites were built.
  readonly exhaust = new Container()
  readonly symbols = new Container()
  readonly tokens = new Map<number, Piece>()
  private retiring = new Map<Piece, number>()
  private textures = new Map<string, Texture>()

  moving = false
  constructor(
    private view: Viewport,
    private forest: Forest,
    private combat: CombatView,
  ) {
    this.pieces.sortableChildren = true
  }
  texture(kind: Kind, paint: number, part: LayerArt | 'icon' = 'whole', left = 0, right = 0) {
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
  private make(e: Entity, paint: number): Piece {
    const split = rotatingTop(e.kind) || e.kind === 'heli' || e.kind === 'bomber'
    const mine = e.kind === 'mine' ? { machinery: new Sprite(), smoke: new Sprite() } : undefined
    const texture = this.texture(e.kind, paint, split || mine ? 'body' : 'whole')
    const unit = new Sprite(texture),
      shadow = new Sprite(texture)
    const top = split ? new Sprite(this.texture(e.kind, paint, 'top')) : undefined
    const barrel = split ? new Sprite(this.texture(e.kind, paint, 'barrel')) : undefined
    const icon = new Sprite(this.texture(e.kind, paint, 'icon'))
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

  clearRetiring() {
    for (const piece of this.retiring.keys()) destroyPiece(piece)
    this.retiring.clear()
  }
  sync(f: Frame, mapChanged: boolean, recolored: boolean, newTick: boolean) {
    if (newTick) this.moving = false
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
        piece = this.make(e, f.config.slots[e.p].color)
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
  draw(
    c: CanvasRenderingContext2D,
    frame: Frame,
    selectedSet: Set<number>,
    sequence: Map<number, number>,
    ring: Ring,
    clock: {
      detail: number
      far: boolean
      blend: number
      simulationTime: number
      time: number
      elapsed: number
    },
  ) {
    const { detail, far, blend, simulationTime, time, elapsed } = clock
    const { state, live, config } = frame
    let redraw = false
    this.pieces.visible = this.shadows.visible = this.exhaust.visible = detail > 0
    this.submerged.alpha = this.pieces.alpha = this.shadows.alpha = this.exhaust.alpha = detail
    this.symbols.visible = detail < 1
    this.symbols.alpha = 1 - detail
    for (const [piece, death] of this.retiring) {
      if (time < death && live) continue
      destroyPiece(piece)
      this.retiring.delete(piece)
    }
    for (const e of state.entities) {
      const piece = this.tokens.get(e.id)!
      const { unit, shadow, top, barrel, tracks, mine, icon, from } = piece
      const pos = positionAt(piece, blend)
      piece.screen = this.view.screen(pos)
      const { x, y } = piece.screen,
        s = this.view.size
      const visible =
        x >= -3 * s - 45 &&
        y >= -3 * s - 20 &&
        x <= this.view.width + 3 * s + 45 &&
        y <= this.view.height + 4 * s + 35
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
          const mineIndex = mine.smoke.visible ? mineFrame(simulationTime, e.id) : -1
          mine.machinery.texture = this.mineTexture('machinery', mineIndex)
          mine.machinery.position.copyFrom(unit.position)
          mine.machinery.alpha = unit.alpha
          if (mine.smoke.visible) {
            mine.smoke.texture = this.mineTexture('smoke', mineIndex)
            mine.smoke.position.copyFrom(unit.position)
            mine.smoke.alpha = unit.alpha
          }
        }
        if (!building(e.kind)) unit.rotation = interpolateAngle(from.angle, e.angle, blend)
        if (tracks?.sample(blend))
          unit.texture = this.texture(e.kind, config.slots[e.p].color, 'body', tracks.left, tracks.right)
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
            top.rotation = elapsed * 13 + e.id
            if (frame.speed) redraw = true
          } else top.rotation = barrel.rotation
        }
        const off = defs[e.kind].layer === 'air' ? 5 : isTower(e.kind) ? 1.5 : building(e.kind) ? 3 : 1
        shadow.position.set(unit.x + off * SHADOW.x, unit.y + off * SHADOW.y)
        shadow.rotation = unit.rotation
        if (!far && selectedUnit && !box)
          ring(pos, e.kind === 'builder' ? 0.53 : 0.99, '#efffaf', 1, '#cefb6133')
      }
      const hp = e.hp + (this.combat.pendingDamage.get(e.id) ?? 0)

      drawUnitStatus(c, this.view, frame, e, {
        screen: piece.screen,
        pos,
        detail,
        far,
        selectedUnit,
        progress,
        sequence,
        hp,
        box,
      })
    }
    return redraw
  }
  destroy() {
    for (const t of this.textures.values()) t.destroy(true)
  }
}
