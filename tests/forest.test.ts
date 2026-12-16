import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Engine } from '../src/game/engine'
import { cell, idx, Tile } from '../src/game/model'
import { Forest } from '../src/render/forest'
import { S } from '../src/render/ground'
import { Viewport } from '../src/render/camera'

function grove() {
  const game = new Engine({
    seed: 37,
    watch: true,
    slots: [0, 1].map((team) => ({ name: '', color: team, team, controller: 'medium', code: '' })),
  })
  // A site straddling two chunk boundaries, away from the starting bases.
  const site = cell(idx(96, 80))
  const tree = (x: number, y: number) => ({ x: site.x * S + x, y: site.y * S + y, variant: 0.5 })
  const inside = [tree(-23, -19), tree(0, 0), tree(20, 20), tree(25, -10), tree(-15, 37)]
  const outside = [tree(-35, 0), tree(0, -30), tree(0, 46), tree(40, 10)]
  const forest = new Forest()
  forest.reset([...inside, ...outside])
  game.map.tiles[idx(site.x, site.y)] = Tile.Land
  game.state.players[0].gold = 1000
  const order = { type: 'build', kind: 'turret', ...site } as const
  return { game, site, forest, inside, outside, order }
}

test('only an accepted order clears the footprint, including crowns crossing chunk boundaries', () => {
  const { game, forest, inside, order, site } = grove()
  const { state } = game
  const i = idx(site.x, site.y)
  game.map.tiles[i] = Tile.Rock
  game.order(0, order)
  forest.sync(state)
  assert.deepEqual(state.clearedSites, [])
  game.map.tiles[i] = Tile.Land
  game.order(0, order)
  game.order(0, order)
  const id = state.entities.at(-1)!.id
  forest.sync(state)
  assert.deepEqual(state.clearedSites, [i])
  assert.deepEqual(new Set(forest.clearing(id)?.trees), new Set(inside))
  assert.equal(forest.reveal(id, 0), 0)
  assert.equal(forest.reveal(id, 3), 1)
  forest.sync(state, true)
  assert.equal(forest.reveal(id, 0), 1)
})

test('cleared ground survives destruction, late snapshots and rebuilding but resets for a fresh match', () => {
  const { game, forest, inside, order } = grove()
  const { state } = game
  const fresh = structuredClone(state)
  game.order(0, order)
  const original = state.entities.at(-1)!
  const first = structuredClone(state)
  original.hp = 0
  for (let i = 0; i < 10; i++) game.step()
  assert.ok(!state.entities.includes(original))
  assert.equal(state.fx.length, 0)
  // The renderer first sees this site after the construction and explosion expired.
  forest.sync(game.snapshot())
  assert.equal(forest.clearing(original.id), undefined)
  game.order(0, order)
  forest.sync(state)
  assert.equal(state.clearedSites.length, 1)
  assert.equal(forest.clearing(state.entities.at(-1)!.id), undefined)
  forest.sync(fresh)
  forest.sync(first)
  assert.equal(forest.clearing(original.id)?.trees.length, inside.length)
})

test('adjacent builds share no falling trees and distant dust skips the canvas', () => {
  const { game, forest, order, site, outside } = grove()
  const { state } = game
  game.order(0, order)
  const first = state.entities.at(-1)!.id
  const x = site.x + 3
  game.map.tiles[idx(x, site.y)] = Tile.Land
  game.order(0, { ...order, x })
  const next = state.entities.at(-1)!.id
  assert.notEqual(first, next)
  forest.sync(state)
  assert.deepEqual(forest.clearing(next)?.trees, [outside[3]])
  const view = new Viewport()
  view.resize(1280, 720)
  view.focus(site, 0.3, true)
  const c = new Proxy({} as CanvasRenderingContext2D, { get: () => assert.fail('unexpected drawing') })
  forest.drawDust(c, view, 1)
  view.focus({ x: 10, y: 5 }, 3, true)
  forest.drawDust(c, view, 3)
  forest.drawDust(c, view, 9)
  assert.equal(forest.clearing(first), undefined)
  assert.equal(forest.clearing(next), undefined)
})

test('open land keeps the regular construction effect', () => {
  const { game, forest, site, order } = grove()
  const x = site.x + 12
  game.map.tiles[idx(x, site.y)] = Tile.Land
  game.order(0, { ...order, x })
  const id = game.state.entities.at(-1)!.id
  forest.sync(game.state)
  assert.equal(game.state.fx[0].type, 'construction')
  assert.equal(forest.clearing(id), undefined)
  assert.equal(forest.reveal(id, 0), 1)
})
