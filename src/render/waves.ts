import { Sprite, Texture, Container } from 'pixi.js'
import { rng } from '../game/random'
import { Tile, W, H, type Terrain } from '../game/model'
import { canvas, S, rect } from './ground'
import type { Viewport } from './camera'

type Crest = { x: number; y: number; phase: number; rate: number; span: number }
export class Waves extends Container {
  private crests: Crest[] = []
  private pool: Sprite[] = []
  private foam: Texture
  constructor() {
    super()
    const c = canvas(24, 8)
    rect(c, '#21799b', 3, 5, 11, 1)
    rect(c, '#9ae3dd', 1, 3, 5, 1)
    rect(c, '#d8fff1', 6, 2, 9, 1)
    rect(c, '#b4f8e9', 14, 3, 6, 1)
    rect(c, '#a7ece5', 20, 4, 3, 1)
    rect(c, '#e1ffff', 7, 5, 5, 1)
    this.foam = Texture.from(c.canvas)
    this.foam.source.scaleMode = 'linear'
  }
  reset(map: Terrain) {
    const random = rng(map.seed + 770)
    this.crests = []
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = x + y * W
        if (map.tiles[i] !== Tile.Water || random() > 0.32) continue
        if ([i - 1, i + 1, i - W, i + W].some((j) => map.tiles[j] !== Tile.Water)) continue
        this.crests.push({
          x: x + 0.5,
          y: y + 0.5,
          phase: random() * 6.28,
          rate: 1.3 + random() * 0.85,
          span: 0.57 + random() * 0.74,
        })
      }
  }
  animate(v: Viewport, seconds: number, far: boolean) {
    let used = 0
    const left = -v.x / v.size - 2,
      right = left + v.width / v.size + 4,
      top = -v.y / v.size - 2,
      bottom = top + v.height / v.size + 4
    // Bound the number of animated sprites when the full ocean is visible.
    const stride = far ? Math.max(3, Math.ceil(this.crests.length / 650)) : 1
    for (let i = 0; i < this.crests.length; i += stride) {
      const f = this.crests[i]
      if (f.x < left || f.y < top || f.x > right || f.y > bottom) continue
      const phase = seconds * f.rate + f.phase,
        h = 0.5 + 0.5 * Math.sin(phase)
      if (h < 0.09) continue
      let s = this.pool[used]
      if (!s) {
        s = new Sprite(this.foam)
        s.anchor.set(0.5)
        this.addChild(s)
        this.pool.push(s)
      }
      used++
      s.visible = true
      s.position.set(S * (f.x + 0.26 * Math.sin(phase * 0.57)), S * (f.y - 0.36 * Math.cos(phase)))
      s.scale.set(f.span * (0.4 + 0.38 * h), far ? 1.4 : 0.64 + 0.45 * h)
      s.alpha = h * (far ? 0.92 : 0.82)
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i].visible = false
  }
  release() {
    this.foam.destroy(true)
  }
}
