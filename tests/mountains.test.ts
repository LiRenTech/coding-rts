import assert from 'node:assert/strict'
import { test } from 'node:test'
import { H, Tile, W, idx } from '../src/game/model'
import { soil } from '../src/render/biomes'
import { OVERVIEW_PITCH, S } from '../src/render/ground'
import { mountainRelief, Surface, tintMountain } from '../src/render/mountains'

test('continuous ranges keep narrow passes, coastlines and isolated rocks readable at both scales', () => {
  const tiles = new Uint8Array(W * H)
  for (let row = 0; row < 24; row++) {
    for (let col = 0; col < 32; col++) {
      if (row !== 10 && col !== 12) tiles[idx(col, row)] = Tile.Rock
    }
  }
  tiles[idx(W - 1, H - 1)] = Tile.Rock
  const map = { tiles, starts: [], seed: 12, seaLane: 0 }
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
  for (const pixel of [desert, grass, tundra]) {
    assert.equal(pixel >>> 24, 255)
    assert.ok(blue(pixel) - red(pixel) <= 64)
  }
})
