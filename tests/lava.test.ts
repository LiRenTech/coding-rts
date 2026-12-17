import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planBuild } from '../src/game/construction'
import { tileDistances } from '../src/game/distanceField'
import { landforms, volcanism } from '../src/game/landforms'
import { generate } from '../src/game/map'
import { canEnter, cell, H, idx, Tile, W } from '../src/game/model'
import { Paths } from '../src/game/pathfinding'
import { createScenario } from '../src/game/scenario'
import { climate } from '../src/render/biomes'
import { lavaField } from '../src/render/lava'
import { findCascades } from '../src/render/mountains'
import { newSlot } from '../src/ui/settings'

test('lava remains separate from water, bridges and both types of building site', () => {
  const config = { seed: 427681, watch: false, slots: [0, 1, 2, 3].map(newSlot) }
  const { map, state } = createScenario(config.seed, config.slots.length)
  const site = map.tiles.indexOf(Tile.Lava)
  assert.ok(site >= 0)
  assert.equal(canEnter('land', Tile.Lava), false)
  assert.equal(canEnter('sea', Tile.Lava), false)
  assert.equal(canEnter('air', Tile.Lava), true)
  const id = state.entities.find((unit) => unit.kind === 'builder')!.id
  for (const kind of ['mine', 'port'] as const) {
    const result = planBuild({ config, map, state }, 0, { type: 'build', id, kind, ...cell(site) })
    assert.equal(result, kind === 'port' ? '海军工厂需要建在水面' : '只能在平地建造')
  }
  const coast = tileDistances(map.tiles, (tile) => tile === Tile.Water || tile === Tile.Bridge)
  assert.ok(
    map.tiles.every(
      (tile, index) => tile !== Tile.Lava || (coast[index] >= 3 && !map.bridgeAxis.has(index)),
    ),
  )
})

test('large lava seas leave connected bases while other seeds keep open plains', () => {
  const map = generate(18, 4)
  assert.ok(map.tiles.filter((tile) => tile === Tile.Lava).length > W * H * 0.12)
  const home = map.starts[0]
  const routes = new Paths(map).field('land', idx(home.x, home.y))
  assert.ok(map.starts.every((start) => routes[idx(start.x, start.y)] >= 0))
  assert.equal(lavaField(generate(20, 4).tiles, [], 20), undefined)
})

test('equal shoreline distances are drier near a sea than a small lake, including damp riverbanks', () => {
  function basin(radius: number) {
    const tiles = new Uint8Array(W * H)
    for (let row = 84 - radius; row < 84 + radius; row++)
      tiles.fill(Tile.Lava, idx(112 - 2 * radius, row), idx(112, row))
    return lavaField(tiles, [], 12)!
  }
  const lake = basin(6)
  const sea = basin(50)
  assert.equal(lake.drought(120, 84), 1)
  assert.ok(sea.drought(134, 84) > 0.85)
  assert.ok(lake.drought(134, 84) < 0.5)
  assert.ok(sea.drought(144, 84) > 0 && sea.drought(144, 84) < 1)
  const dry = climate(12, sea.drought)
  assert.ok(dry.moisture(132, 84, 0) < 0.1)
  assert.equal(dry.moisture(170, 84, 0), climate(12).moisture(170, 84, 0))
  assert.equal(sea.drought(W - 1, 84), 0)
})

test('lava never builds new mountains on a plain or across a lake', () => {
  for (const seed of [1, 18, 35, 46, 427681]) {
    const original = landforms(seed).tiles
    const map = generate(seed, 4)
    assert.ok(map.tiles.includes(Tile.Lava))
    assert.ok(map.tiles.every((tile, index) => tile !== Tile.Rock || original[index] === Tile.Rock))
  }
})

test('magma respects a continuous range and skips isolated hills even beside a lava sea', () => {
  const tiles = new Uint8Array(W * H)
  const map = { tiles, starts: [], seed: 18, seaLane: 0, bridgeAxis: new Map() }
  for (let row = 0; row < H; row++) tiles.fill(Tile.Rock, idx(100, row), idx(114, row))
  volcanism(map)
  assert.ok(tiles.includes(Tile.Lava))
  assert.equal(tiles.filter((tile) => tile === Tile.Rock).length, H * 14)
  const lava = Array.from(tiles.keys()).filter((index) => tiles[index] === Tile.Lava)
  const columns = lava.map((index) => index % W)
  assert.ok(Math.max(...columns) < 99 || Math.min(...columns) > 114)
  assert.ok(columns.some((col) => col === 98 || col === 115))

  tiles.fill(Tile.Lava)
  for (let row = 50; row < 62; row++) tiles.fill(Tile.Rock, idx(100, row), idx(112, row))
  const vents = () => {
    const depth = tileDistances(tiles, (tile) => tile !== Tile.Rock)
    return findCascades(map, depth)
  }
  assert.equal(vents().length, 0)
  for (let row = 50; row < 62; row++) tiles.fill(Tile.Rock, idx(25, row), idx(190, row))
  assert.equal(vents().length, 1)
})

test('volcanic vents and waterfall springs follow actual cliffs and drain into their own liquid', () => {
  const map = generate(46, 4)
  const depth = tileDistances(map.tiles, (tile) => tile !== Tile.Rock)
  const falls = findCascades(map, depth)
  assert.ok(falls.some((fall) => fall.lava && fall.radius > 0))
  assert.ok(falls.some((fall) => !fall.lava))
  assert.deepEqual(falls, findCascades(map, depth))
  for (const fall of falls) {
    assert.equal(map.tiles[idx(fall.x, fall.y)], fall.lava ? Tile.Lava : Tile.Water)
    if (fall.lava) {
      assert.ok(fall.lip < fall.summit)
      assert.ok(depth[idx(fall.x, fall.summit)] >= 3.5)
      assert.equal(fall.channel[0], 0)
      assert.equal(fall.channel.at(-1), 0)
    }
    for (let row = fall.summit; row < Math.floor(fall.y); row++) {
      assert.equal(map.tiles[idx(fall.x, row)], Tile.Rock)
    }
  }
})
