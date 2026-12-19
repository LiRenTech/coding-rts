import { BufferImageSource, Container, Mesh, MeshGeometry, Shader, Sprite, Texture } from 'pixi.js'
import { H, W, Tile, clamp, type Terrain } from '../game/model'
import { rng } from '../game/random'
import { canvas, S } from './drawing'
import type { Viewport } from './camera'

// Re-evaluate only on a camera or map change. Large displays can fit the
// whole map even above the normal detail threshold.
export function waveStrength(v: Viewport, map: Terrain, liquid: Tile.Water | Tile.Lava = Tile.Water) {
  const strength =
    liquid === Tile.Lava
      ? clamp(v.size / 10, 0.35, 1)
      : clamp(Math.min((v.size - 8) / 4, (v.zoom / v.fit - 1.1) * 2), 0, 1)
  if (!strength) return 0
  const left = Math.max(0, Math.floor(-v.x / v.size) - 1)
  const top = Math.max(0, Math.floor(-v.y / v.size) - 1)
  const right = Math.min(W, Math.ceil((v.width - v.x) / v.size) + 1)
  const bottom = Math.min(H, Math.ceil((v.height - v.y) / v.size) + 1)
  for (let row = top; row < bottom; row++)
    for (let col = left; col < right; col++) if (map.tiles[row * W + col] === liquid) return strength
  return 0
}

const size = 128

function lavaMask({ tiles }: Terrain) {
  if (!tiles.includes(Tile.Lava)) return canvas(1, 1)
  const mask = canvas(W * 4, H * 4)
  for (let index = 0; index < tiles.length; index++) {
    if (tiles[index] !== Tile.Lava) continue
    const col = index % W
    const row = Math.floor(index / W)
    const left = Number(col > 0 && tiles[index - 1] !== Tile.Lava)
    const right = Number(col < W - 1 && tiles[index + 1] !== Tile.Lava)
    const top = Number(row > 0 && tiles[index - W] !== Tile.Lava)
    const bottom = Number(row < H - 1 && tiles[index + W] !== Tile.Lava)
    mask.fillRect(col * 4 + left, row * 4 + top, 4 - left - right, 4 - top - bottom)
  }
  return mask
}

// Each channel is a different, seamlessly repeating set of slopes. Integer
// wave numbers close at the edges. The shader only has to scroll and mix them.
function waveField() {
  const random = rng(1365)
  const pixels = new Uint8ClampedArray(size * size * 4)
  const sine = Float32Array.from({ length: size }, (_, i) => Math.sin((i * Math.PI * 2) / size))
  for (let channel = 0; channel < 3; channel++) {
    const field = new Float32Array(size * size)
    for (let j = 0; j < 16; j++) {
      const dx = Math.round(random() * 14 - 7)
      const dy = 5 + Math.floor(random() * 10)
      const phase = Math.floor(random() * size)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++)
          field[x + y * size] += sine[(x * dx + y * dy + phase) & (size - 1)]
    }
    for (let i = 0; i < field.length; i++) pixels[i * 4 + channel] = 128 + field[i] * 18
  }
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
  return pixels
}

const vertex = `
  in vec2 aPosition;
  in vec2 aUV;
  uniform mat3 uProjectionMatrix;
  uniform mat3 uWorldTransformMatrix;
  uniform mat3 uTransformMatrix;
  out vec2 vUV;
  out vec2 vPixel;

  void main() {
    vUV = aUV;
    vPixel = aPosition;
    mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((mvp * vec3(aPosition, 1.)).xy, 0., 1.);
  }
`

const fragment = `
  precision highp float;
  in vec2 vUV;
  in vec2 vPixel;
  uniform sampler2D uGround;
  uniform sampler2D uOverview;
  uniform sampler2D uLava;
  uniform sampler2D uField;
  uniform vec4 uColor;
  uniform float uTime;
  uniform float uFlowTime;
  uniform float uHeat;
  uniform float uBlend;
  uniform float uStrength;
  uniform float uDetail;
  uniform float uRipple;
  out vec4 finalColor;

  vec3 surface(vec3 base, vec2 p) {
    // Broad swells bend the smaller wave fronts. Cross seas travel at a
    // different speed, so the reflections split and reform as they pass.
    vec3 swell = texture(uField, (p - uTime * vec2(4., 6.)) / vec2(900., 520.)).rgb - .5;
    vec2 q = p + swell.xy * vec2(9., 6.);
    vec3 wave = texture(uField, (q - uTime * vec2(2., 4.)) / vec2(320., 168.)).rgb - .5;
    float slope = .35 * swell.r + wave.g;
    float chop = 0.;
    float glint = 0.;
    if (uDetail > 0.) {
      vec2 crossSea = vec2(q.x, q.y - q.x * .12) + wave.rb * 2.2;
      chop = texture(uField, (crossSea + uTime * vec2(2., -1.8)) / vec2(127., 58.)).b - .5;
      chop *= uDetail;
      slope += chop * .67;
      if (uRipple > 0.) {
        vec2 small = p + wave.rg * 2. + vec2(chop, chop * .55);
        glint = texture(uField, (small - uTime * vec2(-1.3, 1.1)) / vec2(87., 36.)).g - .5;
        glint *= uRipple;
        slope += .27 * glint;
      }
    }

    // Keep the broad faces quiet. Break only the sunward rims into silver.
    float face = smoothstep(.08, .18, slope);
    float crest = smoothstep(.32, .41, slope);
    float light = smoothstep(.63, .74, slope + .46 * chop + .45 * glint);
    float trough = smoothstep(.10, .29, -slope);
    float shelf = clamp((base.g - .53) * 3.65, 0., 1.);
    vec3 water = base * (1. - .103 * trough + swell.r * .075);
    water += vec3(.033, .05, .052) * face + vec3(.086, .115, .118) * crest;
    water = mix(water, vec3(.84, .94, .96), light * (.78 - .49 * shelf));

    // The green channel of the shelf palette falls with distance to land.
    // Advance the broken edge towards shore and let it wash out on the sand.
    if (shelf > 0.) {
      float phase = (1. - shelf) * 1.48 + uTime * .26 + swell.b * .86 + wave.r * .21;
      float front = abs(fract(phase) - .5);
      float foam = 1. - smoothstep(.038, .14, front + chop * .17 + glint * .09);
      foam *= smoothstep(-.27, .20, wave.b + swell.g + .045);
      float wash = smoothstep(.77, 1., shelf + .24 * wave.b + chop * .21);
      water = mix(water, vec3(.86, 1., .94), max(wash * .6, foam * smoothstep(.04, .57, shelf) * .75));
    }
    return mix(base, water, uStrength);
  }

  vec3 magma(vec3 base, vec2 pixel) {
    vec2 current = pixel - uFlowTime * vec2(3.5, 5.);
    vec3 drift = texture(uField, current / vec2(520., 780.)).rgb - .5;
    vec2 bend = current + drift.xy * 20.;
    vec3 crust = texture(uField, (bend + uFlowTime * vec2(5., 1.)) / vec2(190., 350.)).rgb - .5;
    vec3 eddy = texture(uField, (bend + crust.xy * 6. - uFlowTime * vec2(1., 2.)) / vec2(92., 165.)).rgb - .5;
    float seam = abs(crust.r + eddy.b * .32 * uHeat);
    float split = 1. - smoothstep(.006, .12 - .052 * uHeat, seam);
    float heat = .23 + .23 * base.r + .16 * base.g + drift.b * .88 + crust.g * .33 - seam * .68;
    heat += split * (.24 + .24 * uHeat + .24 * eddy.r);
    vec3 melt = mix(vec3(.22, .10, .16), vec3(.85, .17, .055), smoothstep(.04, .51, heat));
    melt = mix(melt, vec3(1., .51, .08), smoothstep(.46, .79, heat));
    melt = mix(melt, vec3(1., .94, .48), smoothstep(.75, 1.07, heat));
    return mix(base, melt, .76 * uHeat);
  }

  void main() {
    vec4 ground = uBlend > 0. ? texture(uGround, vUV) : texture(uOverview, vUV);
    if (uBlend > 0. && uBlend < 1.) ground = mix(texture(uOverview, vUV), ground, uBlend);
    // Only the sea ramp has this blue/red separation. Nearest sampling
    // keeps the shoreline, bridge decks and their shadows pixel-accurate.
    if (ground.b - ground.r > .25) {
      if (uStrength > 0.) ground.rgb = surface(ground.rgb, floor(vPixel));
    } else if (uHeat > 0. && ground.r - ground.g > .065) {
      float molten = texture(uLava, vUV).a;
      if (molten > 0.) ground.rgb = mix(ground.rgb, magma(ground.rgb, floor(vPixel)), molten);
    }
    finalColor = ground * uColor;
  }
`

export class Waves extends Mesh<MeshGeometry, Shader> {
  private wind: number

  constructor(ground: Texture, overview: Texture, map: Terrain) {
    const w = W * S,
      h = H * S
    super({
      geometry: new MeshGeometry({
        positions: new Float32Array([0, 0, w, 0, w, h, 0, h]),
        uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      }),
      shader: Shader.from({
        gl: { vertex, fragment },
        resources: {
          uGround: ground.source,
          uOverview: overview.source,
          uLava: Texture.from(lavaMask(map).canvas).source,
          uField: new BufferImageSource({
            resource: waveField(),
            width: size,
            height: size,
            addressMode: 'repeat',
            scaleMode: 'linear',
            format: 'rgba8unorm',
          }),
          water: {
            uStrength: { value: 0, type: 'f32' },
            uTime: { value: 0, type: 'f32' },
            uFlowTime: { value: 0, type: 'f32' },
            uHeat: { value: 0, type: 'f32' },
            uBlend: { value: 0, type: 'f32' },
            uDetail: { value: 0, type: 'f32' },
            uRipple: { value: 0, type: 'f32' },
          },
        },
      }),
    })
    this.wind = map.seaLane ? 1 : 0.65
  }
  animate(view: Viewport, seconds: number, water: number, lava: number, alpha: number) {
    const uniforms = this.shader!.resources.water.uniforms
    uniforms.uTime = seconds * this.wind
    uniforms.uFlowTime = seconds
    uniforms.uHeat = lava
    uniforms.uBlend = alpha
    uniforms.uStrength = water * this.wind
    uniforms.uDetail = clamp((view.size - 10) / 8, 0, 1)
    uniforms.uRipple = clamp((view.size - 18) / 12, 0, 1)
  }
  override destroy() {
    this.shader!.resources.uLava.destroy()
    this.shader!.resources.uField.destroy()
    this.shader!.destroy()
    this.geometry.destroy(true)
    super.destroy()
  }
}

// Software rendering uses two scrolling reflections from the same wave field.
// Soften their edges with a one-texel-per-tile mask, inset from land and bridges.
class Reflections extends Sprite {
  private shoreMask: CanvasRenderingContext2D
  private patterns: CanvasPattern[] = []
  private ctx: CanvasRenderingContext2D
  private lastFrame = -1
  constructor(
    map: Terrain,
    field: Uint8ClampedArray,
    private lava: boolean,
  ) {
    const c = canvas(768, 768)
    super(Texture.from(c.canvas))
    this.ctx = c
    c.imageSmoothingEnabled = true
    this.shoreMask = lava ? lavaMask(map) : canvas(W, H)
    for (const channel of [0, 1]) {
      const sheet = canvas(size, size)
      const image = sheet.createImageData(size, size)
      const data = new Uint32Array(image.data.buffer)
      for (let i = 0; i < data.length; i++) {
        const slope = field[i * 4 + channel] - 128
        if (lava) {
          const seam = Math.abs(slope + (field[i * 4 + 2] - 128) * 0.35)
          if (!channel) {
            data[i] =
              slope > 0
                ? 0x126bff | (Math.min(160, slope * 2) << 24)
                : 0x28122b | (Math.min(195, -slope * 2.4) << 24)
          } else if (seam < 24) {
            data[i] = (seam < 7 ? 0x60dfff : 0x105bff) | (Math.round((24 - seam) * 8) << 24)
          }
          continue
        }
        data[i] =
          slope > 0
            ? 0xfffac5 | (Math.round(slope * slope * 0.006) << 24)
            : 0x482600 | ((-slope / 3) << 24)
      }
      sheet.putImageData(image, 0, 0)
      this.patterns.push(c.createPattern(sheet.canvas, 'repeat')!)
    }
    if (lava) return
    const { tiles } = map
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = x + y * W
        if (
          tiles[i] === Tile.Water &&
          tiles[i - 1] === Tile.Water &&
          tiles[i + 1] === Tile.Water &&
          tiles[i - W] === Tile.Water &&
          tiles[i + W] === Tile.Water
        )
          this.shoreMask.fillRect(x, y, 1, 1)
      }
  }

  animate(view: Viewport, seconds: number, alpha: number) {
    this.visible = alpha > 0
    if (!this.visible) return
    this.alpha = alpha
    const c = this.ctx
    const step = Math.max(
      1,
      Math.ceil(Math.max(view.width, view.height) / view.zoom / (c.canvas.width - 2)),
    )
    const x = Math.floor(-view.x / view.zoom / step) * step,
      y = Math.floor(-view.y / view.zoom / step) * step
    const frame = Math.floor(seconds * 12)
    if (frame === this.lastFrame && this.x === x && this.y === y && this.scale.x === step) return
    this.lastFrame = frame
    this.position.set(x, y)
    this.scale.set(step)
    c.clearRect(0, 0, c.canvas.width, c.canvas.height)
    c.save()
    c.setTransform(1 / step, 0, 0, 1 / step, -x / step, -y / step)
    for (let i = 0; i < 2; i++) {
      const pattern = this.patterns[i]
      const transform = new DOMMatrix()
      if (this.lava)
        transform
          .translateSelf(seconds * (i ? -2 : 4), seconds * (i ? 4 : 6))
          .scaleSelf(i ? 1.5 : 3, i ? 2.6 : 5)
      else
        transform
          .translateSelf(seconds * (i ? -2 : 2), seconds * (i ? 2 : 4))
          .scaleSelf(i ? 1.2 : 2.6, i ? 0.55 : 1.4)
      pattern.setTransform(transform)
      c.fillStyle = pattern
      c.fillRect(x, y, c.canvas.width * step, c.canvas.height * step)
    }
    c.globalCompositeOperation = 'destination-in'
    c.drawImage(this.shoreMask.canvas, 0, 0, W * S, H * S)
    c.restore()
    this.texture.source.update()
  }
  override destroy() {
    super.destroy({ texture: true, textureSource: true })
  }
}

export class CanvasWaves extends Container {
  private wind: number
  private water?: Reflections
  private lava?: Reflections

  constructor(map: Terrain) {
    super()
    this.wind = map.seaLane ? 1 : 0.65
    const field = waveField()
    if (map.tiles.includes(Tile.Water)) this.water = this.addChild(new Reflections(map, field, false))
    if (map.tiles.includes(Tile.Lava)) this.lava = this.addChild(new Reflections(map, field, true))
  }

  animate(view: Viewport, seconds: number, water: number, lava: number, alpha: number) {
    this.water?.animate(view, seconds * this.wind, water * this.wind * alpha)
    this.lava?.animate(view, seconds, lava)
  }

  override destroy() {
    super.destroy({ children: true })
  }
}
