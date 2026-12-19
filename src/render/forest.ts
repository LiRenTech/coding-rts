import { Container, Sprite, Texture } from 'pixi.js'
import { buildingHalfSize, defs } from '../game/catalog'
import { buildingCenter, clamp, idx, TICKS_PER_SECOND, W, type Point, type State } from '../game/model'
import { stream } from '../game/random'
import { chassisHalfSize, spriteScale } from './art'
import type { Viewport } from './camera'
import { canvas, S } from './drawing'
import { OVERVIEW_PITCH, treeBrush } from './ground'
import { treeSize, type Tree } from './trees'
import { billow, dustCloud, stamp } from './smoke'

// Coordinates below use the native 16-pixel terrain grid. A tree belongs to
// the chunk containing its trunk, with room to paint across the boundary.
const CHUNK = S * 16
const PAD = 24 // Include the projected crowns of trees at the edge of a chunk.
const TOP = 32
const REVEAL_START = 0.06
const REVEAL_DURATION = 0.15
const STRIDE = Math.ceil((W * S) / CHUNK) + 1
const key = (x: number, y: number) => Math.floor(x / CHUNK) + Math.floor(y / CHUNK) * STRIDE
type Patch = { sprite: Sprite; ctx: CanvasRenderingContext2D; dirty: boolean }
type Grove = { trees: Tree[]; near?: Patch; far?: Patch; x: number; y: number }
type Clearing = { site: Point; trees: Tree[]; tick: number }

export class Forest extends Container {
  private groves = new Map<number, Grove>()
  private removed = new Set<Tree>()
  private sites = 0
  private tick = -1
  private positions = new Map<number, Point>()
  private clouds = new Map<number, Clearing>()
  private brushes = new Map<number, ReturnType<typeof treeBrush>>()
  reset(trees: Tree[]) {
    for (const g of this.groves.values()) {
      for (const patch of [g.near, g.far]) patch?.sprite.destroy({ texture: true, textureSource: true })
    }
    this.groves.clear()
    this.restore()
    for (const tree of trees) {
      const id = key(tree.x, tree.y)
      let grove = this.groves.get(id)
      if (!grove) {
        const x = Math.floor(tree.x / CHUNK) * CHUNK - PAD
        const y = Math.floor(tree.y / CHUNK) * CHUNK - TOP
        grove = { x, y, trees: [] }
        this.groves.set(id, grove)
      }
      grove.trees.push(tree)
    }
    for (const g of this.groves.values()) g.trees.sort((a, b) => a.y - b.y)
  }

  private invalidate(g: Grove) {
    if (g.near) g.near.dirty = true
    if (g.far) g.far.dirty = true
  }
  private restore() {
    for (const t of this.removed) {
      const g = this.groves.get(key(t.x, t.y))
      if (g) this.invalidate(g)
    }
    this.removed.clear()
    this.clouds.clear()
    this.sites = 0
    this.tick = -1
    this.positions.clear()
  }

  private clearTrees(
    left: number,
    top: number,
    right: number,
    bottom: number,
    hit: (tree: Tree) => boolean,
    cleared?: Tree[],
  ) {
    for (let v = Math.floor(top / CHUNK); v <= Math.floor(bottom / CHUNK); v++) {
      for (let u = Math.floor(left / CHUNK); u <= Math.floor(right / CHUNK); u++) {
        const g = this.groves.get(u + v * STRIDE)
        if (!g) continue
        for (const t of g.trees) {
          if (t.y > bottom) break
          if (t.y < top || t.x < left || t.x > right || this.removed.has(t) || !hit(t)) continue
          this.removed.add(t)
          cleared?.push(t)
          this.invalidate(g)
        }
      }
    }
  }

  // Include the crowns of trees rooted immediately below the footprint.
  // Remove complete trees rather than cutting rectangular holes in branches.
  private clearSite(site: Point, half: number) {
    const x = site.x * S,
      y = site.y * S
    const cleared: Tree[] = []
    this.clearTrees(
      x - half - PAD,
      y - half - 2,
      x + half + PAD,
      y + half + TOP,
      (tree) => {
        const { radius, height } = treeSize(tree.species, tree.variant)
        return tree.x + radius >= x - half && tree.x - radius < x + half && tree.y - height < y + half
      },
      cleared,
    )
    return cleared
  }

  private clearPath(from: Point, to: Point, radius: number) {
    const dx = to.x - from.x,
      dy = to.y - from.y
    const lengthSquared = dx * dx + dy * dy
    if (!lengthSquared) return
    this.clearTrees(
      Math.min(from.x, to.x) - radius,
      Math.min(from.y, to.y) - radius,
      Math.max(from.x, to.x) + radius,
      Math.max(from.y, to.y) + radius,
      (tree) => {
        const offsetX = tree.x - from.x,
          offsetY = tree.y - from.y
        const along = clamp((offsetX * dx + offsetY * dy) / lengthSquared, 0, 1)
        return (offsetX - along * dx) ** 2 + (offsetY - along * dy) ** 2 <= radius ** 2
      },
    )
  }

  sync(state: State, paused = false) {
    if (state.tick < this.tick || state.clearedSites.length < this.sites) this.restore()
    if (state.tick !== this.tick) {
      const next = new Map<number, Point>()
      for (const unit of state.entities) {
        if (defs[unit.kind].layer !== 'land' || unit.hp <= 0) continue
        const from = this.positions.get(unit.id)
        const to = { x: unit.x * S, y: unit.y * S }
        if (from) this.clearPath(from, to, chassisHalfSize(unit.kind) * spriteScale(unit.kind))
        next.set(unit.id, to)
      }
      this.positions = next
      this.tick = state.tick
    }
    // This append-only list also covers off-screen construction and snapshots
    // skipped between placement and destruction. Only recent orders make dust.
    while (this.sites < state.clearedSites.length) {
      const { site: i, kind } = state.clearedSites[this.sites++]
      const site = buildingCenter(kind, { x: i % W, y: Math.floor(i / W) })
      const trees = this.clearSite(site, buildingHalfSize(kind) * S)
      if (!trees.length) continue
      const fx = state.fx
        .slice()
        .reverse()
        .find((f) => f.type === 'buildStart' && idx(f.x, f.y) === i)
      if (fx?.type === 'buildStart') this.clouds.set(fx.source, { site, trees, tick: fx.tick })
    }
    // Orders can be placed while paused. Leave the new building fully visible
    // with the dust suspended, then continue from that point when play resumes.
    if (paused) {
      for (const cloud of this.clouds.values())
        cloud.tick = Math.min(cloud.tick, state.tick - 0.3 * TICKS_PER_SECOND)
    }
  }

  private createPatch(g: Grove, pitch: number) {
    const scale = pitch / S
    const ctx = canvas((CHUNK + 2 * PAD) * scale, (CHUNK + TOP + PAD) * scale)
    ctx.scale(scale, scale)
    ctx.translate(-g.x, -g.y)
    const sprite = new Sprite(Texture.from(ctx.canvas))
    sprite.texture.source.scaleMode = pitch === S ? 'nearest' : 'linear'
    sprite.scale.set(1 / scale)
    sprite.position.set(g.x, g.y)
    sprite.zIndex = g.y
    this.addChild(sprite)
    return { sprite, ctx, dirty: true }
  }
  private brush(pitch: number) {
    let draw = this.brushes.get(pitch)
    if (!draw) {
      draw = treeBrush(pitch)
      this.brushes.set(pitch, draw)
    }
    return draw
  }
  private show(g: Grove, layer: 'near' | 'far', alpha: number) {
    if (alpha <= 0) {
      if (g[layer]) g[layer].sprite.visible = false
      return
    }
    const pitch = layer === 'near' ? S : OVERVIEW_PITCH
    const patch = (g[layer] ??= this.createPatch(g, pitch))
    const { sprite, ctx } = patch
    sprite.visible = true
    sprite.alpha = alpha
    if (!patch.dirty) return
    const draw = this.brush(pitch)
    ctx.clearRect(g.x, g.y, CHUNK + 2 * PAD, CHUNK + TOP + PAD)
    for (const t of g.trees) if (!this.removed.has(t)) draw(ctx, t, 'shadow')
    for (const t of g.trees) if (!this.removed.has(t)) draw(ctx, t, 'tree')
    sprite.texture.source.update()
    patch.dirty = false
  }
  renderTrees(view: Viewport, detail: number) {
    const left = -view.x / view.zoom,
      top = -view.y / view.zoom
    const right = left + view.width / view.zoom,
      bottom = top + view.height / view.zoom
    for (const g of this.groves.values()) {
      const visible =
        g.x < right && g.y < bottom && g.x + CHUNK + 2 * PAD > left && g.y + CHUNK + TOP + PAD > top
      this.show(g, 'far', visible ? 1 - detail : 0)
      this.show(g, 'near', visible ? detail : 0)
    }
  }

  clearing(id: number) {
    return this.clouds.get(id)
  }
  reveal(id: number, time: number) {
    const clearing = this.clouds.get(id)
    if (!clearing) return 1
    const seconds = (time - clearing.tick) / TICKS_PER_SECOND
    return clamp((seconds - REVEAL_START) / REVEAL_DURATION, 0, 1)
  }
  drawDust(c: CanvasRenderingContext2D, view: Viewport, time: number) {
    for (const [id, cloud] of this.clouds) {
      const t = (time - cloud.tick) / TICKS_PER_SECOND
      if (t >= 0.8) {
        this.clouds.delete(id)
        continue
      }
      if (view.size < 8) continue
      const { x, y } = view.screen(cloud.site),
        margin = view.size * 4
      if (x < -margin || y < -margin || x > view.width + margin || y > view.height + margin) continue
      c.save()
      c.translate(x, y)
      c.scale(view.zoom, view.zoom)
      c.imageSmoothingEnabled = false
      if (t < 0.24) {
        const draw = this.brush(S)
        for (const tree of cloud.trees) {
          const u = clamp((t - 0.05 * tree.variant) / 0.19, 0, 1)
          if (u >= 1) continue
          const dx = tree.x - cloud.site.x * S
          c.save()
          c.translate(dx, tree.y - cloud.site.y * S)
          c.rotate((dx < 0 ? -1 : 1) * (0.9 + tree.variant * 0.4) * u ** 2)
          c.scale(1 - u * 0.28, 1 - u * 0.62)
          c.globalAlpha = 1 - u ** 3
          draw(c, tree, 'tree', 0, 0)
          c.restore()
        }
      }
      if (t > 0) dust(c, cloud, t)
      c.restore()
    }
  }
}

const chips = [
  ['#295836', '#61964b'],
  ['#487733', '#a3c75b'],
  ['#805835', '#e2b16d'],
]
let clouds: HTMLCanvasElement[] | undefined
function dust(c: CanvasRenderingContext2D, { trees, site }: Clearing, t: number) {
  clouds ??= [dustCloud(), stamp(billow, ['#766147', '#998060', '#bea278', '#dcc594', '#f6e1b7'])]
  // Stagger puffs at the actual trunks. In dense groves sample evenly across
  // the whole footprint to keep the building visible beneath the dust.
  const count = Math.min(trees.length, 16)
  for (let i = 0; i < count; i++) {
    const tree = trees[Math.floor((i * trees.length) / count)]
    const x = tree.x - site.x * S,
      y = tree.y - site.y * S
    const v = tree.variant
    const u = clamp((t - v * 0.08) / (0.49 + 0.22 * v), 0, 1)
    if (u <= 0 || u >= 1) continue
    const random = stream(tree.x, tree.y)
    const spread = 1 - (1 - u) ** 3
    const a = Math.atan2(y, x) + (v - 0.5) * 0.72
    const dx = Math.cos(a),
      dy = Math.sin(a) * 0.7
    const w = (13 + 8 * v) * (0.66 + 0.88 * spread)
    const cx = x + dx * spread * 10,
      cy = y - 6 + dy * spread * 11 - u * 13
    c.globalAlpha = (0.92 - (0.28 * count) / 16) * Math.min(u * 6, 1 - u * u)
    c.drawImage(clouds[i % 2], cx - w / 2, cy - w * 0.36, w, w * 0.72)
    const n = random() < 0.5 ? 1 : 2
    for (let j = 0; j < n; j++) {
      const angle = a + (random() - 0.5) * 2.5
      const range = 12 + random() * 18
      const height = 7 + random() * 14
      const spin = random() * 16 - 8
      const [dark, light] = chips[Math.floor(random() * chips.length)]
      const progress = clamp((u - random() * 0.18) * 1.33, 0, 1)
      if (progress <= 0 || progress >= 1) continue
      c.save()
      c.translate(
        x + Math.cos(angle) * progress * range,
        y - 6 + Math.sin(angle) * progress * range * 0.75 - height * 4 * progress * (1 - progress),
      )
      c.rotate(angle + progress * spin)
      c.globalAlpha = clamp((1 - progress) * 3, 0, 1)
      c.fillStyle = dark
      c.fillRect(-1.5, -1, 3, 2)
      c.fillStyle = light
      c.fillRect(-1, -1, 2, 1)
      c.restore()
    }
  }
}
