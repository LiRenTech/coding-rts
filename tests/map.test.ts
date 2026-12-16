import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../src/game/map'
import { W, H, Tile, cell, distance, idx } from '../src/game/model'
import { Paths } from '../src/game/pathfinding'
import { climate, soil } from '../src/render/biomes'

test('seeds span open plains, mountain mazes, inland water and archipelagos', () => {
  const samples = Array.from({ length: 40 }, (_, seed) => {
    const map = generate(seed, 4)
    const share = (t: Tile) => map.tiles.filter((v) => v === t).length / map.tiles.length
    return {
      land: share(Tile.Land),
      water: share(Tile.Water),
      rock: share(Tile.Rock),
      lane: map.seaLane,
    }
  })
  assert.ok(samples.some((s) => s.land === 1))
  assert.ok(samples.some((s) => s.water === 0 && s.rock > 0.3))
  assert.ok(samples.some((s) => !s.lane && s.water > 0.05 && s.water < 0.25))
  assert.ok(samples.some((s) => s.water > 0.67))
})

test('starts have building space, land routes and, on ocean maps, access to the open sea', () => {
  for (let count = 2; count <= 12; count++)
    for (const seed of [0, 2, 6, 8, 12, 15, 20, 25, 26, 38, 137, 358, 427681]) {
      const m = generate(seed, count)
      assert.deepEqual(m, generate(seed, count))
      assert.equal(m.starts.length, count)
      const paths = new Paths(m)
      const land = paths.field('land', idx(m.starts[0].x, m.starts[0].y))
      const sea = m.seaLane ? paths.field('sea', 0) : null
      if (sea) {
        assert.ok(m.seaLane >= 10)
        assert.ok(
          m.tiles.every((tile, i) => {
            const x = i % W,
              y = Math.floor(i / W)
            return (
              Math.min(x, y, W - 1 - x, H - 1 - y) >= m.seaLane || (tile === Tile.Water && sea[i] >= 0)
            )
          }),
        )
      }
      for (const p of m.starts) {
        assert.ok(land[idx(p.x, p.y)] >= 0)
        assert.ok(m.starts.every((other) => other === p || distance(other, p) >= 34))
        for (let dx = -10; dx <= 10; dx++)
          for (let dy = -10; dy <= 10; dy++)
            if (dx * dx + dy * dy <= 100) assert.equal(m.tiles[idx(p.x + dx, p.y + dy)], Tile.Land)
        if (sea)
          assert.ok(
            m.tiles.some((tile, i) => tile === Tile.Water && sea[i] >= 0 && distance(cell(i), p) <= 17),
          )
      }
    }
})

test('mountain passes reach the valleys beyond the starting areas', () => {
  const map = generate(26, 4)
  const home = map.starts[0]
  const land = new Paths(map).field('land', idx(home.x, home.y))
  assert.ok(map.tiles.filter((t) => t === Tile.Rock).length > W * H * 0.25)
  assert.ok(land.filter((d) => d >= 0).length > map.tiles.filter((t) => t === Tile.Land).length * 0.9)
})

test('moisture increases at the shore and changing climate blends soil colours gradually', () => {
  const { moisture } = climate(20)
  assert.ok(moisture(10, 20, 0) > moisture(10, 20, 100))
  for (const heat of [0, 0.5, 1]) {
    const ramp = Array.from({ length: 64 }, (_, i) => soil(i / 63, heat, 4))
    assert.ok(new Set(ramp).size > 50)
    for (let i = 1; i < ramp.length; i++)
      for (const shift of [0, 8, 16])
        assert.ok(Math.abs(((ramp[i] >> shift) & 255) - ((ramp[i - 1] >> shift) & 255)) < 8)
  }
  assert.notEqual(soil(0, 0, 4), soil(0, 1, 4))
})
