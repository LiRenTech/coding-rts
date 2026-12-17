import type { Point } from '../game/model'
import type { Species } from './biomes'
import type { Ctx } from './ground'

export type Tree = Point & { species: Species; variant: number }

// Height and crown radius, from sapling to mature tree, in native pixels.
const sizes = {
  pine: [11, 28, 3, 8],
  birch: [11, 25, 3, 7],
  oak: [10, 23, 5, 11],
  willow: [10, 22, 5, 10],
  acacia: [9, 19, 5, 12],
  palm: [12, 27, 5, 11],
  banyan: [11, 24, 5, 12],
}

// Eight sizes, each with four variations in branching and leaf colour.
export function treeSize(species: Species, variant: number) {
  const [short, tall, narrow, wide] = sizes[species]
  const age = Math.floor(variant * 8) / 7
  return {
    height: Math.round(short + age * (tall - short)),
    radius: Math.round(narrow + age * (wide - narrow)),
  }
}

// Keep the same deep shadows but vary the colour of exposed leaves.
const foliage = {
  pine: ['#1c3835', '#254c42', '#366551', '#568665', '#87ac75'],
  birch: ['#384b37', '#596e42', '#7a914f', '#a2b363', '#cfd589'],
  oak: ['#293e31', '#3a5838', '#567441', '#799652', '#afc473'],
  willow: ['#2a493e', '#40654e', '#5e865e', '#8ba967', '#bbce89'],
  acacia: ['#4a402d', '#6c5c38', '#90804b', '#b3a25d', '#d7c37c'],
  palm: ['#224137', '#29593f', '#498253', '#7aa454', '#b6ca77'],
  banyan: ['#1c3a36', '#235343', '#377652', '#5c985f', '#96bb71'],
}
const warmLeaves = {
  pine: ['#456c4f', '#6b9059', '#99ae71'],
  birch: ['#918952', '#b8a861', '#dccd87'],
  oak: ['#6a7d4a', '#92a05b', '#bbca75'],
  willow: ['#6b8b5a', '#96ad6b', '#c8d08b'],
  acacia: ['#95754a', '#b69155', '#dcc180'],
  palm: ['#65874a', '#91ab56', '#c4ca78'],
  banyan: ['#477a4d', '#739b59', '#a0be72'],
}

export function paintTree(c: Ctx, species: Species, variant: number, r: () => number) {
  const { height: h, radius: w } = treeSize(species, variant)
  const [edge, shade, ...coolLeaves] = foliage[species]
  const [leaf, sun, light] = r() < 0.33 ? warmLeaves[species] : coolLeaves
  const side = r() < 0.5 ? -1 : 1
  function box(color: string, x: number, y: number, width = 1, height = 1) {
    c.fillStyle = color
    c.fillRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height))
  }
  box('#13301f50', 2 - w, -1, 2 * w, 2)
  box('#13301f48', 2 - w * 0.7, -2, 1.4 * w, 4)
  box('#13301f42', -2, -1, 5, 2)
  const bark = species === 'birch' ? '#3a4130' : '#483626'
  const wood = species === 'birch' ? '#e5dea9' : '#976534'
  const trunk = h >= 20 ? 3 : 2
  function branch(x: number, y: number, dx: number, dy: number, width = trunk) {
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)))
    for (let i = 0; i <= steps; i++) {
      const a = x + (dx * i) / steps,
        b = y + (dy * i) / steps
      box(bark, a - 1, b, width, 2)
      if (species !== 'birch' || r() > 0.21) box(wood, a - 1, b + 1, width - 1)
    }
  }

  // A stepped, uneven clump of leaves. Overlap these from back to front so
  // each bough has its own shaded underside and broken sunlit rim.
  function tuft(x: number, y: number, rx: number, ry: number) {
    rx = Math.max(1, Math.round(rx))
    ry = Math.max(1, Math.round(ry))
    const lit = r() < 0.72
    for (let j = -ry; j <= ry; j++) {
      const v = j / ry
      const span = Math.round(rx * Math.sqrt(1 - (j / (ry + 0.35)) ** 2))
      const left = Math.round(x) - span + Math.floor(r() * 1.4)
      const right = Math.round(x) + span - Math.floor(r() * 1.55)
      const width = right - left + 1
      box(v > 0.56 ? edge : shade, left, y + j, width)
      if (j === ry) continue
      const face = Math.min(width, width * (0.89 - 0.26 * v - r() * 0.22))
      box(v > 0.55 ? shade : leaf, left, y + j, face)
      if (v > 0.3) continue
      const bright = Math.round(face * (0.65 - 0.24 * v - r() * 0.23))
      if (lit || v < -0.4) box(sun, left + (r() < 0.5 ? 1 : 0), y + j, bright)
      if (r() < 0.67) box(v < -0.35 ? light : sun, left + r() * (bright - 1), y + j, Math.min(2, span))
    }
  }

  if (species === 'palm') {
    const bend = side * Math.round(w * 0.23)
    const joint = -Math.round(h * 0.4)
    const top = -h + Math.round(w * 0.63)
    branch(0, -1, -bend, joint + 1)
    branch(-bend, joint, bend, top - joint)
    // Pairs of arching fronds, from the upright spear to the two hanging tips.
    for (const sign of [side, -side]) {
      for (const [reach, rise, drop] of [
        [0.55, 0.62, 0.15],
        [1, 0.35, 0.49],
        [0.67, 0.04, 0.78],
      ]) {
        const length = Math.round(w * reach)
        const lift = w * rise * (0.8 + r() * 0.2)
        for (let i = 0; i <= length; i++) {
          const t = i / length
          const y = top - lift * (1 - (1 - 1.45 * t) ** 2) + w * drop * t * t
          const depth = 1 + Math.round((1 - t) * w * 0.32)
          box(shade, sign * i, y, 1, depth + (i % 3 === 1 ? 2 : 1))
          box(leaf, sign * i, y, 1, depth)
          box(i < length * 0.6 && sign < 0 ? light : sun, sign * i, y)
        }
      }
    }
    box('#a9682f', -1, top + 1, 2, 2)
    return
  }

  branch(0, -1, 0, -Math.floor(h * 0.66))
  if (species === 'pine') {
    const tiers = h < 17 ? 3 : 4
    for (let i = tiers - 1; i >= 0; i--) {
      const tip = -h + Math.round((i * (h - 3)) / (tiers + 1))
      const depth = Math.round((2 * (h - 3)) / (tiers + 1))
      const reach = Math.round(w * (0.57 + (0.43 * i) / (tiers - 1)))
      // Stagger the tips of the hanging boughs instead of drawing straight bands.
      for (let j = -reach; j <= reach; j++) {
        const start = Math.round(depth * Math.abs(j / reach) ** 0.83)
        const end = depth + Math.floor(r() * 2)
        box(edge, j, tip + start, 1, Math.max(1, end - start + 1))
        if (start >= end) continue
        box(shade, j, tip + start, 1, end - start)
        if (j > reach * 0.55) continue
        box(leaf, j, tip + start, 1, Math.max(1, (end - start) * (0.45 + r() * 0.53)))
        if (j <= 0)
          box(j < 0 && r() < 0.28 ? light : sun, j, tip + start, 1, Math.min(end - start, 1 + r() * 2))
      }
    }
  } else if (species === 'acacia') {
    for (const sign of [-1, 1]) branch(0, -h * 0.28, sign * w * 0.63, -h * 0.42, 2)
    tuft(-w * 0.55, -h * 0.7, w * 0.45, h * 0.12)
    tuft(w * 0.54, -h * 0.74, w * 0.46, h * 0.14)
    tuft(side * w * 0.13, -h * 0.85, w * 0.64, h * 0.15)
  } else if (species === 'birch') {
    tuft(-side * w * 0.24, -h * 0.53, w * 0.76, h * 0.21)
    tuft(side * w * 0.29, -h * 0.63, w * 0.71, h * 0.21)
    tuft(0, -h * 0.78, w * 0.68, h * 0.22)
  } else {
    for (const sign of [-1, 1]) branch(0, -h * 0.21, sign * w * 0.55, -h * 0.35, 2)
    if (species === 'willow') {
      tuft(0, -h * 0.67, w * 0.94, h * 0.31)
      for (let i = -w; i <= w; i++) {
        const length = h * (0.29 + r() * 0.34) * (Math.abs(i) < w * 0.32 ? 0.72 : 1)
        box(edge, i, -h * 0.65, 1, length)
        box(r() < 0.3 ? shade : leaf, i, -h * 0.65, 1, length * 0.9)
        if (r() < 0.6) box(sun, i, -h * 0.68, 1, length * 0.65)
      }
      tuft(-w * 0.17, -h * 0.8, w * 0.67, h * 0.2)
    } else {
      if (species === 'banyan') {
        for (let i = 1 - w; i < w; i++) {
          if (r() < 0.6) continue
          box(bark, i, -h * 0.59, 1, h * (0.33 + r() * 0.25))
        }
        tuft(-side * w * 0.45, -h * 0.74, w * 0.5, h * 0.22)
      }
      tuft(0, -h * 0.55, w * 0.78, h * 0.28)
      tuft(side * w * 0.53, -h * 0.59, w * 0.47, h * 0.23)
      tuft(-side * w * 0.53, -h * 0.55, w * 0.47, h * 0.21)
      tuft(side * w * 0.15, -h * 0.77, w * 0.57, h * 0.23)
      tuft(-side * w * 0.32, -h * 0.7, w * 0.43, h * 0.16)
    }
  }
}
