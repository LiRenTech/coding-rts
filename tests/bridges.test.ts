import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generate } from '../src/game/map'
import { H, Tile, W, idx, type Terrain } from '../src/game/model'
import { bridgeRuns } from '../src/render/bridges'

test('both lanes share planks and outer rails across uneven banks on the default map', () => {
  const map = generate(427681, 4)
  const { boards, rails, landings } = bridgeRuns(map)
  for (const [start, step, length] of [
    [idx(23, 22), 1, 6],
    [idx(111, 76), W, 9],
  ]) {
    const across = step === 1 ? W : 1
    for (let k = 0; k < length; k++) {
      const i = start + k * step
      assert.equal(map.bridgeAxis.get(i), step)
      assert.equal(map.bridgeAxis.get(i + across), step)
      assert.ok(boards.some((b) => b.start === i && b.step === across && b.length === 2))
    }
    for (const side of [-1, 1]) {
      const rail = start + (side === 1 ? across : 0)
      const sill = start + (side === 1 ? (length - 1) * step : 0)
      assert.ok(
        rails.some((r) => r.start === rail && r.step === step && r.side === side && r.length === length),
      )
      assert.ok(
        landings.some((r) => r.start === sill && r.step === across && r.side === side && r.length === 2),
      )
    }
  }
  // The dry halves of the landings must remain land to the simulation.
  for (const i of [idx(23, 23), idx(28, 23), idx(111, 84)]) assert.equal(map.tiles[i], Tile.Land)
})

test('railings never divide a deck, including around a bend', () => {
  const map = generate(23, 4)
  const { rails, landings, boards } = bridgeRuns(map)
  assert.ok(boards.every((b) => b.length === 2))
  assert.equal(map.bridgeAxis.get(idx(161, 55)), W)
  assert.equal(map.bridgeAxis.get(idx(161, 56)), 1)
  for (const run of [...rails, ...landings]) {
    const outward = run.side * (run.step === 1 ? W : 1)
    for (let n = 0; n < run.length; n++) {
      const i = run.start + n * run.step
      assert.ok(map.bridgeAxis.has(i))
      assert.ok(!map.bridgeAxis.has(i + outward))
    }
  }
})

test('one-cell streams on opposite map edges keep separate banks', () => {
  const map: Terrain = {
    tiles: new Uint8Array(W * H),
    starts: [],
    seed: 0,
    seaLane: 0,
    bridgeAxis: new Map(),
  }
  for (const start of [idx(W - 2, 3), idx(0, 4)]) {
    for (const i of [start, start + 1]) {
      map.tiles[i] = Tile.Bridge
      map.bridgeAxis.set(i, W)
    }
  }
  const { boards, rails, landings } = bridgeRuns(map)
  assert.deepEqual(
    boards.map((b) => b.length),
    [2, 2],
  )
  assert.equal(rails.length, 4)
  assert.equal(landings.length, 4)
})
