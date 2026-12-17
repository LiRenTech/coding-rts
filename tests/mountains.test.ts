import assert from 'node:assert/strict'
import { test } from 'node:test'
import { H, Tile, W, idx } from '../src/game/model'
import { soil } from '../src/render/biomes'
import { OVERVIEW_PITCH, S } from '../src/render/ground'
import { SHADOW } from '../src/render/lighting'
import { mountainRelief, Surface, tintMountain } from '../src/render/mountains'

test('continuous ranges keep narrow passes, coastlines and isolated rocks readable at both scales', () => {
  const tiles = new Uint8Array(W * H)
  for (let row = 0; row < 24; row++) {
    for (let col = 0; col < 32; col++) {
      if (row !== 10 && col !== 12) tiles[idx(col, row)] = Tile.Rock
    }
  }
  tiles[idx(W - 1, H - 1)] = Tile.Rock
  const map = { tiles, starts: [], seed: 12, seaLane: 0, bridgeAxis: new Map() }
  for (const pitch of [OVERVIEW_PITCH, S]) {
    const width = W * pitch
    const mask = new Uint8Array(width * H * pitch).fill(Surface.Land)
    const shore = 24 * pitch * width
    mask.fill(Surface.Water, shore, shore + width)
    mountainRelief(map, pitch, mask)
    assert.ok(mask.subarray(shore, shore + width).every((pixel) => pixel === Surface.Water))
    const habitats = new Set<number>()
    for (let index = 0; index < tiles.length; index++) {
      const row = Math.floor(index / W) * pitch + pitch / 2
      const col = (index % W) * pitch + pitch / 2
      const surface = mask[row * width + col]
      assert.equal(surface >= Surface.Rock, tiles[index] === Tile.Rock)
      if (surface >= Surface.Rock) habitats.add(surface & 0xf0)
    }
    assert.deepEqual(habitats, new Set([Surface.Rock, Surface.Foothill]))
  }
})

test('a higher ridge casts a longer, continuous shadow that fades into the valley at both scales', () => {
  for (const pitch of [OVERVIEW_PITCH, S]) {
    // Keep the eastern foot and relief noise fixed. More rock behind the
    // same edge raises the crest without moving the start of the shadow.
    function shadowAlongRay(thickness: number) {
      const tiles = new Uint8Array(W * H)
      for (let y = 10; y < 31; y++)
        for (let x = 31 - thickness; x < 31; x++) tiles[idx(x, y)] = Tile.Rock
      const width = W * pitch
      const mask = new Uint8Array(width * H * pitch).fill(Surface.Land)
      mountainRelief({ tiles, starts: [], seed: 12, seaLane: 0, bridgeAxis: new Map() }, pitch, mask)
      const foot = (25 * width + 31) * pitch
      const step = SHADOW.y * width + SHADOW.x
      assert.ok(mask[foot - step] >= Surface.Rock)
      assert.equal(mask[foot - (thickness + 1) * pitch * step], Surface.Land)
      const shades: number[] = []
      for (let i = foot; mask[i] !== Surface.Land; i += step) {
        assert.ok(mask[i] >= Surface.Shadow && mask[i] < Surface.Rock)
        shades.push(mask[i])
      }
      return shades
    }
    const low = shadowAlongRay(1)
    const high = shadowAlongRay(11)
    assert.ok(low.length > 0 && high.length > low.length)
    assert.ok(high[0] > high.at(-1)!)
    assert.ok(high.every((value, i) => i === 0 || value <= high[i - 1]))
  }
})

test('the same rock face keeps the local climate tint without triggering the water shader', () => {
  const slope = (wet: number, heat: number) => tintMountain(soil(wet, heat, 4), Surface.Rock + 5)
  const desert = slope(0, 1),
    grass = slope(0.75, 1),
    tundra = slope(0, 0)
  const red = (pixel: number) => pixel & 255
  const green = (pixel: number) => (pixel >>> 8) & 255
  const blue = (pixel: number) => (pixel >>> 16) & 255
  assert.ok(red(desert) > green(desert))
  assert.ok(green(grass) > red(grass))
  assert.ok(blue(tundra) > blue(desert))
  const ground = soil(0.75, 1, 4)
  const shade = tintMountain(ground, Surface.Rock - 1)
  assert.ok(green(shade) < green(tintMountain(ground, Surface.Shadow)))
  assert.ok(green(shade) > red(shade))
  for (const pixel of [desert, grass, tundra, shade]) {
    assert.equal(pixel >>> 24, 255)
    assert.ok(blue(pixel) - red(pixel) <= 64)
  }
})
