import { clamp, type Effect, type Point } from './game/model'
import { profiles } from './game/projectiles'

const samples = [
  'start',
  'toggle',
  'order',
  'build',
  'buildStart',
  'construction',
  'ready',
  'hit-a',
  'hit-b',
  'burst-a',
  'burst-b',
  'end',
] as const
type Cue = (typeof samples)[number]
type View = { center: Point; size: number; width: number; height: number }
type Mix = { pan: number; gain: number; cutoff: number }
type Voice = {
  source: AudioBufferSourceNode
  filter: BiquadFilterNode
  spatial: GainNode
  pan: StereoPannerNode
  release: GainNode
  point?: Point
  ambient: boolean
  priority: number
}
type Options = { point?: Point; volume?: number; delay?: number; ambient?: boolean }
const neutral = { pan: 0, gain: 1, cutoff: 15000 }
const MAX_VOICES = 16

// Distances are in half-view widths and heights. Audio follows the actual camera,
// including while its scale is interpolating and parts of the view lie off-map.
export function spatialMix(view: View | undefined, point?: Point, ambient = true): Mix {
  if (!view || !point) return neutral
  const dx = ((point.x - view.center.x) * view.size * 2) / view.width
  const dy = ((point.y - view.center.y) * view.size * 2) / view.height
  const distance = Math.hypot(dx, dy)
  const pan = 0.9 * Math.tanh(dx * 1.2)
  const gain = clamp((3 - distance) / 1.2, 0, 1) / (1 + 0.85 * distance * distance)
  // UI confirmations retain a quiet centred component even for remote orders.
  return ambient
    ? { pan, gain, cutoff: 1800 + 13200 / (1 + distance * distance) }
    : { pan: pan * 0.65, gain: 0.55 + 0.45 * gain, cutoff: 9500 + 5500 * gain }
}
export function rateFor(name: Cue, random = Math.random()) {
  const cents = name.startsWith('hit') ? 85 : name.startsWith('burst') ? 65 : name === 'end' ? 12 : 35
  return 2 ** (((2 * random - 1) * cents) / 1200)
}

// Shape each recording only once, at decode time. Four low, diffuse reflections
// reuse the original signal so short clicks and impacts have a natural decay.
export function soften(input: Float32Array, hz: number, battle: boolean) {
  const n = input.length
  const attack = Math.min(n * 0.16, hz * (battle ? 0.012 : 0.008))
  const release = Math.min(n * 0.44, hz * (battle ? 0.34 : 0.42))
  const out = new Float32Array(n + Math.round(hz * (battle ? 0.44 : 0.22)))
  for (let i = 0; i < n; i++) {
    const u = Math.min(1, i / attack, (n - i - 1) / release)
    out[i] = input[i] * u * u * (3 - 2 * u)
  }
  const gaps = battle ? [0.031, 0.047, 0.068, 0.089] : [0.012, 0.019, 0.027, 0.037]
  const wet = battle ? 0.089 : 0.065
  for (const gap of gaps) {
    const length = Math.max(1, Math.round(gap * hz))
    const delay = new Float32Array(length)
    let low = 0
    for (let i = 0; i < out.length; i++) {
      const slot = i % length
      low += 0.43 * (delay[slot] - low)
      delay[slot] = out[i] + low * 0.32
      out[i] += wet * low
    }
  }
  const tail = Math.ceil(hz * 0.04)
  for (let i = 0; i < tail; i++) out[out.length - i - 1] *= i / tail
  return out
}

const isBattle = (name: Cue) => name.startsWith('hit') || name.startsWith('burst')

// Independent real-time budgets allow simultaneous shots and explosions, while
// bounding the density at high simulation speed. A sudden volley can spend the reserve.
class BurstBudget {
  private credit: number
  private last = 0
  constructor(
    private max: number,
    private refillMs: number,
  ) {
    this.credit = max
  }
  take(now: number, wanted: number) {
    this.credit = Math.min(this.max, this.credit + Math.max(0, now - this.last) / this.refillMs)
    this.last = now
    const count = Math.min(wanted, Math.floor(this.credit))
    this.credit -= count
    return count
  }
}

class GameAudio {
  private context?: AudioContext
  private output?: GainNode
  private buffers = new Map<Cue, Promise<AudioBuffer | undefined>>()
  private active = new Set<Voice>()
  private master?: GainNode
  private volume = 1
  private session = 0
  private view?: View
  private budgets = {
    shot: new BurstBudget(4, 68),
    boom: new BurstBudget(3, 145),
    buildStart: new BurstBudget(3, 250),
    construction: new BurstBudget(3, 250),
    ready: new BurstBudget(3, 300),
  }
  private hit = 0
  private burst = 0

  setView(view: View) {
    this.view = view
    for (const voice of this.active) if (voice.point) this.position(voice, false)
  }
  private position(v: Voice, initial: boolean) {
    const mix = spatialMix(this.view, v.point, v.ambient)
    const now = this.context!.currentTime
    const set = (param: AudioParam, value: number) => {
      if (initial) param.value = value
      else param.setTargetAtTime(value, now, 0.038)
    }
    set(v.pan.pan, mix.pan)
    set(v.spatial.gain, mix.gain)
    set(v.filter.frequency, mix.cutoff)
  }
  private unlock() {
    if (!this.context) {
      const ctx = (this.context = new AudioContext())
      const bus = (this.output = ctx.createGain()),
        compressor = ctx.createDynamicsCompressor()
      bus.gain.value = 0.76
      compressor.threshold.value = -16
      compressor.knee.value = 12
      compressor.ratio.value = 4
      compressor.attack.value = 0.006
      compressor.release.value = 0.25
      // Control the entire mix after compression, preserving the original mix at 100%.
      this.master = ctx.createGain()
      this.master.gain.value = this.volume
      bus.connect(compressor).connect(this.master).connect(ctx.destination)
      for (const name of samples) {
        this.buffers.set(
          name,
          fetch(new URL('audio/' + name + '.mp3', document.baseURI))
            .then((r) => r.arrayBuffer())
            .then((bytes) => ctx.decodeAudioData(bytes))
            .then((buffer) => {
              const pcm = soften(buffer.getChannelData(0), buffer.sampleRate, isBattle(name))
              const sample = ctx.createBuffer(1, pcm.length, buffer.sampleRate)
              sample.copyToChannel(pcm, 0)
              return sample
            })
            .catch(() => undefined),
        )
      }
    }
    if (this.context.state === 'suspended') void this.context.resume().catch(() => {})
  }
  setVolume(percent: number) {
    this.volume = clamp(percent, 0, 100) / 100
    if (this.master) {
      this.master.gain.setTargetAtTime(this.volume, this.master.context.currentTime, 0.012)
    }
    if (!this.volume) this.stop(0.025)
  }
  private retire(v: Voice, seconds: number) {
    const now = this.context!.currentTime
    // Only this gain controls retirement. Panning cannot cancel the fade.
    v.release.gain.setTargetAtTime(0, now, seconds / 6)
    v.source.stop(now + seconds)
    this.active.delete(v)
  }
  stop(seconds = 0.1) {
    this.session++
    for (const v of this.active) this.retire(v, seconds)
  }
  play(name: Cue, { point, volume = 1, delay = 0, ambient = false }: Options = {}) {
    if (!this.volume || typeof AudioContext === 'undefined') return
    try {
      this.unlock()
    } catch {
      return
    }
    const session = this.session
    void this.buffers.get(name)?.then((buffer) => {
      if (!buffer || !this.volume || session !== this.session) return
      const ctx = this.context!,
        bus = this.output!
      const priority = ambient ? (name.startsWith('hit') ? 0 : 1) : 2
      if (this.active.size >= MAX_VOICES) {
        const quietest = [...this.active].sort(
          (a, b) => a.priority - b.priority || a.spatial.gain.value - b.spatial.gain.value,
        )[0]
        if (quietest.priority > priority) return
        this.retire(quietest, 0.045)
      }
      const source = ctx.createBufferSource(),
        level = ctx.createGain()
      const voice: Voice = {
        source,
        point,
        ambient,
        priority,
        filter: ctx.createBiquadFilter(),
        spatial: ctx.createGain(),
        pan: ctx.createStereoPanner(),
        release: ctx.createGain(),
      }
      source.buffer = buffer
      source.playbackRate.value = rateFor(name)
      voice.filter.type = 'lowpass'
      voice.filter.Q.value = -3
      this.position(voice, true)
      level.gain.value = volume * (0.94 + 0.12 * Math.random())
      source
        .connect(voice.filter)
        .connect(level)
        .connect(voice.spatial)
        .connect(voice.pan)
        .connect(voice.release)
        .connect(bus)
      source.onended = () => {
        this.active.delete(voice)
        for (const node of [source, voice.filter, level, voice.spatial, voice.pan, voice.release])
          node.disconnect()
      }
      this.active.add(voice)
      source.start(ctx.currentTime + delay)
    })
  }
  events(fx: Effect[], player?: number) {
    if (!this.volume || !fx.length) return
    const now = performance.now()
    for (const type of ['buildStart', 'construction', 'ready', 'shot', 'boom'] as const) {
      const notification = type === 'buildStart' || type === 'construction' || type === 'ready'
      const matching = fx.filter(
        (f) =>
          f.type === type ||
          (type === 'boom' && f.type === 'impact' && profiles[f.projectile.kind].splash > 0),
      )
      if (!matching.length) continue
      // Keep the player's build and production cues audible when the camera is away from base.
      // Nearby AI and spectator events share the positional mix and density limits.
      if (notification && player !== undefined) {
        const own = matching.filter((f) => f.p === player)
        own.forEach((point, i) =>
          this.play(type, {
            point,
            volume: 0.95 / Math.sqrt(own.length),
            delay: i * 0.04,
          }),
        )
      }
      const candidates = matching
        .filter((f) => !notification || f.p !== player)
        .map((f) => ({ point: f, ...spatialMix(this.view, f) }))
        .filter((s) => s.gain > 0.025)
        .sort((a, b) => b.gain - a.gain)
      const count = this.budgets[type].take(now, candidates.length)
      if (!count) continue
      // Let both flanks be heard before layering more sounds from the same cluster.
      const chosen: typeof candidates = []
      for (const c of candidates) {
        if (chosen.length === count) break
        if (chosen.every((other) => Math.abs(other.pan - c.pan) > 0.24)) chosen.push(c)
      }
      for (const c of candidates) {
        if (chosen.length === count) break
        if (!chosen.includes(c)) chosen.push(c)
      }
      const level =
        (notification ? 0.68 : type === 'boom' ? 0.78 : 0.56) /
        Math.sqrt(1 + 0.38 * (chosen.length - 1) + 0.1 * this.active.size)
      chosen.forEach(({ point }, i) => {
        const name = notification
          ? type
          : type === 'boom'
            ? this.burst++ % 2
              ? 'burst-a'
              : 'burst-b'
            : this.hit++ % 2
              ? 'hit-a'
              : 'hit-b'
        this.play(name, {
          point,
          ambient: true,
          volume: point.type === 'impact' ? level * 0.58 : level,
          delay: i * (notification ? 0.042 : 0.018) + Math.random() * 0.014,
        })
      })
    }
  }
}
export const gameAudio = new GameAudio()
