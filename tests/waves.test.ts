import { test } from 'node:test'
import assert from 'node:assert/strict'
import { H, W, Tile, idx, type Terrain } from '../src/game/model'
import { Viewport } from '../src/render/camera'
import { waveStrength } from '../src/render/waves'

const terrain = (tile: Tile): Terrain => ({
  tiles: new Uint8Array(W * H).fill(tile),
  bridgeAxis: new Map(),
  starts: [],
  seed: 0,
  seaLane: 0,
})

test('an overview skips waves even when a large display fits the high resolution terrain', () => {
  const sea = terrain(Tile.Water)
  const view = new Viewport()
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
    [3840, 2160],
  ]) {
    view.resize(width, height)
    view.overview(true)
    assert.equal(waveStrength(view, sea), 0)
    view.focus(view.center, view.min, true)
    assert.equal(waveStrength(view, sea), 0)
    view.focus(view.center, 2, true)
    assert.equal(waveStrength(view, sea), 1)
  }
})

test('waves fade in as tiles become large enough to resolve the crests', () => {
  const sea = terrain(Tile.Water)
  const view = new Viewport()
  view.resize(960, 540)
  const levels = [0.5, 0.55, 0.625, 0.7, 0.75].map((zoom) => {
    view.focus(view.center, zoom, true)
    return waveStrength(view, sea)
  })
  assert.equal(levels[0], 0)
  assert.equal(levels.at(-1), 1)
  for (let i = 1; i < levels.length; i++) assert.ok(levels[i] > levels[i - 1])
})

test('panning away from water stops animation, including along the map edges', () => {
  const map = terrain(Tile.Land)
  const view = new Viewport()
  view.resize(800, 600)
  view.focus({ x: 0, y: 55 }, 2, true)
  assert.equal(waveStrength(view, map), 0)
  map.tiles[idx(W - 1, 55)] = Tile.Water
  assert.equal(waveStrength(view, map), 0)
  view.focus({ x: W, y: 55 }, 2, true)
  assert.equal(waveStrength(view, map), 1)
  view.pan(960, 0)
  assert.equal(waveStrength(view, map), 0)
})

test('lava moves at overview and close zoom independently of water and stops off screen', () => {
  const map = terrain(Tile.Land)
  map.tiles[idx(112, 84)] = Tile.Lava
  const view = new Viewport()
  view.resize(960, 540)
  view.overview(true)
  const overview = waveStrength(view, map, Tile.Lava)
  assert.ok(overview > 0 && overview < 1)
  view.focus(view.center, 2, true)
  assert.equal(waveStrength(view, map, Tile.Lava), 1)
  assert.equal(waveStrength(view, map), 0)
  map.tiles[idx(10, 10)] = Tile.Water
  view.focus({ x: 10, y: 10 }, 2, true)
  assert.equal(waveStrength(view, map, Tile.Lava), 0)
  assert.equal(waveStrength(view, map), 1)
})
