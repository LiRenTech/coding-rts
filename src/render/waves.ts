import { BufferImageSource, Mesh, MeshGeometry, Shader, Sprite, Texture } from 'pixi.js'
import { H, W, Tile, clamp, type Terrain } from '../game/model'
import { rng } from '../game/random'
import { canvas, S } from './ground'
import type { Viewport } from './camera'

// Re-evaluate only on a camera or map change. Large displays can fit the
// whole map even above the normal detail threshold.
export function waveStrength(v: Viewport, map: Terrain) {
  const strength = clamp(Math.min((v.size - 8) / 4, (v.zoom / v.fit - 1.1) * 2), 0, 1)
  if (!strength) return 0
  const left = Math.max(0, Math.floor(-v.x / v.size) - 1)
  const top = Math.max(0, Math.floor(-v.y / v.size) - 1)
  const right = Math.min(W, Math.ceil((v.width - v.x) / v.size) + 1)
  const bottom = Math.min(H, Math.ceil((v.height - v.y) / v.size) + 1)
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) if (map.tiles[y * W + x] === Tile.Water) return strength
  return 0
}

const size = 128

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
  uniform sampler2D uField;
  uniform vec4 uColor;
  uniform float uTime;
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

  void main() {
    vec4 ground = texture(uGround, vUV);
    // Only the sea ramp has this blue/red separation. Nearest sampling
    // keeps the shoreline, bridge decks and their shadows pixel-accurate.
    if (ground.b - ground.r > .25) ground.rgb = surface(ground.rgb, floor(vPixel));
    finalColor = ground * uColor;
  }
`

// Replace the close terrain sprite in-place. No extra full-screen pass,
// map-sized animation texture, or per-crest draw list.
export class Waves extends Mesh<MeshGeometry, Shader> {
  constructor(ground: Texture) {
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
            uDetail: { value: 0, type: 'f32' },
            uRipple: { value: 0, type: 'f32' },
          },
        },
      }),
    })
  }
  animate(view: Viewport, seconds: number, strength: number, alpha: number) {
    this.alpha = alpha
    const uniforms = this.shader!.resources.water.uniforms
    uniforms.uTime = seconds
    uniforms.uStrength = strength
    uniforms.uDetail = clamp((view.size - 10) / 8, 0, 1)
    uniforms.uRipple = clamp((view.size - 18) / 12, 0, 1)
  }
  override destroy() {
    this.shader!.resources.uField.destroy()
    this.shader!.destroy()
    this.geometry.destroy(true)
    super.destroy()
  }
}

// Software rendering uses two scrolling reflections from the same wave field.
// Soften their edges with a one-texel-per-tile mask, inset from land and bridges.
export class CanvasWaves extends Sprite {
  private waterMask = canvas(W, H)
  private patterns: CanvasPattern[] = []
  private ctx: CanvasRenderingContext2D
  private lastFrame = -1
  constructor({ tiles }: Terrain) {
    const c = canvas(768, 768)
    super(Texture.from(c.canvas))
    this.ctx = c
    c.imageSmoothingEnabled = true
    const field = waveField()
    for (const channel of [0, 1]) {
      const sheet = canvas(size, size)
      const image = sheet.createImageData(size, size)
      const data = new Uint32Array(image.data.buffer)
      for (let i = 0; i < data.length; i++) {
        const slope = field[i * 4 + channel] - 128
        data[i] =
          slope > 0
            ? 0xfffac5 | (Math.round(slope * slope * 0.006) << 24)
            : 0x482600 | ((-slope / 3) << 24)
      }
      sheet.putImageData(image, 0, 0)
      this.patterns.push(c.createPattern(sheet.canvas, 'repeat')!)
    }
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
          this.waterMask.fillRect(x, y, 1, 1)
      }
  }

  animate(view: Viewport, seconds: number, strength: number, alpha: number) {
    this.alpha = strength * alpha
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
      pattern.setTransform(
        new DOMMatrix()
          .translate(seconds * (i ? -2 : 2), seconds * (i ? 2 : 4))
          .scale(i ? 1.2 : 2.6, i ? 0.55 : 1.4),
      )
      c.fillStyle = pattern
      c.fillRect(x, y, c.canvas.width * step, c.canvas.height * step)
    }
    c.globalCompositeOperation = 'destination-in'
    c.drawImage(this.waterMask.canvas, 0, 0, W * S, H * S)
    c.restore()
    this.texture.source.update()
  }
  override destroy() {
    super.destroy({ texture: true, textureSource: true })
  }
}
