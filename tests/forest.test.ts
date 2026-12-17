import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Engine } from '../src/game/engine'
import { cell, idx, Tile } from '../src/game/model'
import { treeSpecies } from '../src/render/biomes'
import { Forest } from '../src/render/forest'
import { S } from '../src/render/ground'
import { treeSize, type Tree } from '../src/render/trees'
import { Viewport } from '../src/render/camera'

test('cold woods mix pine and birch, while warm shores and dry grassland have distinct trees', () => {
  const stand = (heat: number, wet: number, bank: number) =>
    new Set(Array.from({ length: 100 }, (_, i) => treeSpecies(heat, wet, bank, i / 100)))
  assert.deepEqual(stand(0.1, 0.8, 100), new Set(['pine', 'birch']))
  assert.deepEqual(stand(0.5, 0.8, 100), new Set(['birch', 'oak']))
  assert.ok(stand(0.5, 0.8, 20).has('willow'))
  assert.equal(treeSpecies(0.9, 0.8, 20, 0.5), 'palm')
  assert.equal(treeSpecies(0.9, 0.8, 100, 0.5), 'banyan')
  assert.deepEqual(stand(0.9, 0.35, 100), new Set(['acacia']))
})

test('pine saplings and mature trees differ in both height and crown width', () => {
  const sizes = Array.from({ length: 32 }, (_, i) => treeSize('pine', i / 32))
  assert.equal(new Set(sizes.map((s) => s.height)).size, 8)
  assert.ok(sizes.at(-1)!.height > 2 * sizes[0].height)
  assert.ok(sizes.at(-1)!.radius > 2 * sizes[0].radius)
})

function grove() {
  const game = new Engine({
    seed: 37,
    watch: true,
    slots: [0, 1].map((team) => ({ name: '', color: team, team, controller: 'medium', code: '' })),
  })
  // A site straddling two chunk boundaries, away from the starting bases.
  const site = cell(idx(96, 80))
  const tree = (x: number, y: number): Tree => ({
    x: site.x * S + x,
    y: site.y * S + y,
    species: 'pine',
    variant: 0.5,
  })
  const inside = [tree(-23, -19), tree(0, 0), tree(20, 20), tree(25, -10), tree(-15, 37)]
  const outside = [tree(-35, 0), tree(0, -30), tree(0, 46), tree(40, 10)]
  const forest = new Forest()
  forest.reset([...inside, ...outside])
  game.map.tiles[idx(site.x, site.y)] = Tile.Land
  game.state.players[0].gold = 2000
  const worker = game.state.entities.find((u) => u.p === 0 && u.kind === 'builder')!
  Object.assign(worker, { x: site.x, y: site.y - 3 })
  const order = { type: 'build', id: worker.id, kind: 'mine', ...site } as const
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
  assert.deepEqual(state.clearedSites, [{ site: i, kind: 'mine' }])
  assert.deepEqual(new Set(forest.clearing(id)?.trees), new Set(inside))
  assert.equal(forest.reveal(id, 0), 0)
  assert.equal(forest.reveal(id, 3), 1)
  forest.sync(state, true)
  assert.equal(forest.reveal(id, 0), 1)
})

test('a tower clears two tiles around a grid intersection, leaving the extra mine row intact', () => {
  const { game, forest, order } = grove()
  game.map.tiles.fill(Tile.Land)
  const tower = { ...order, kind: 'aa', x: 96, y: 80 } as const
  const pine = (dx: number): Tree => ({
    x: tower.x * S + dx,
    y: tower.y * S,
    species: 'pine',
    variant: 0,
  })
  const left = pine(-S + 1),
    right = pine(S - 1),
    extra = pine(2 * S - 1)
  forest.reset([left, right, extra])
  game.order(0, tower)
  const first = game.state.entities.at(-1)!
  forest.sync(game.state)
  assert.deepEqual(new Set(forest.clearing(first.id)?.trees), new Set([left, right]))
  first.hp = 0
  game.step()
  game.order(0, order)
  forest.sync(game.state)
  assert.deepEqual(forest.clearing(game.state.entities.at(-1)!.id)?.trees, [extra])
})

test('rebuilding a small site as an HQ also clears the outer cells of its footprint', () => {
  const { game, forest, order, outside } = grove()
  game.order(0, order)
  forest.sync(game.state)
  game.state.entities.at(-1)!.hp = 0
  game.step()
  game.order(0, { ...order, kind: 'hq' })
  forest.sync(game.state)
  const hq = game.state.entities.at(-1)!
  assert.equal(hq.kind, 'hq')
  assert.ok(forest.clearing(hq.id)?.trees.includes(outside[0]))
})

test('a tall pine and a broad oak overhang the site while nearby saplings stay standing', () => {
  const { game, site, order, forest } = grove()
  const x = site.x * S,
    y = site.y * S
  const pine: Tree = { x, y: y + 49, species: 'pine', variant: 0.95 }
  const oak: Tree = { x: x - 33, y, species: 'oak', variant: 0.95 }
  forest.reset([pine, oak, { ...pine, x: x + 10, variant: 0 }, { ...oak, y: y + 10, variant: 0 }])
  game.order(0, order)
  forest.sync(game.state)
  const id = game.state.entities.at(-1)!.id
  assert.deepEqual(new Set(forest.clearing(id)?.trees), new Set([oak, pine]))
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

test('open land gets a placement event without tree clearing', () => {
  const { game, forest, site, order } = grove()
  const x = site.x + 12
  game.state.entities.find((u) => u.id === order.id)!.x = x
  game.map.tiles[idx(x, site.y)] = Tile.Land
  game.order(0, { ...order, x })
  const id = game.state.entities.at(-1)!.id
  forest.sync(game.state)
  assert.equal(game.state.fx[0].type, 'buildStart')
  assert.equal(forest.clearing(id), undefined)
  assert.equal(forest.reveal(id, 0), 1)
})

test('a tank clears trunks along its entire path across chunks, but not overhanging crowns', () => {
  const { game, forest, site, inside, order } = grove()
  const tank = game.state.entities.find((unit) => unit.kind === 'tank')!
  const center = inside[1]
  const across = { ...center, x: center.x - 14, y: center.y - 14 }
  const beside = { ...center, x: center.x - 14, y: center.y + 2 }
  const canopy = { ...center, y: center.y + 18 }
  forest.reset([across, center, beside, canopy])
  tank.x = site.x - 2
  tank.y = site.y - 2
  forest.sync(game.state)
  tank.x = site.x + 2
  tank.y = site.y + 2
  game.state.tick += 30
  forest.sync(game.state)
  assert.deepEqual(game.state.clearedSites, [])
  assert.equal(forest.clearing(tank.id), undefined)
  game.order(0, order)
  forest.sync(game.state, true)
  const building = game.state.entities.at(-1)!
  assert.deepEqual(new Set(forest.clearing(building.id)?.trees), new Set([beside, canopy]))
})

test('only moving land units clear trees, with a wider path for heavy tanks', () => {
  for (const kind of ['tank', 'heavy', 'heli', 'ship'] as const) {
    const { game, forest, site, inside, order } = grove()
    const unit = game.state.entities.find((entity) => entity.p === 1 && entity.kind === 'tank')!
    const center = inside[1]
    const edge = { ...center, y: center.y + 10 }
    const outside = { ...center, y: center.y + 14 }
    forest.reset([center, edge, outside])
    unit.kind = kind
    unit.x = site.x - 1
    unit.y = site.y
    forest.sync(game.state)
    unit.x = site.x + 1
    game.state.tick += 12
    forest.sync(game.state)
    game.order(0, order)
    forest.sync(game.state)
    const remaining = forest.clearing(game.state.entities.at(-1)!.id)?.trees
    const expected =
      kind === 'tank' ? [edge, outside] : kind === 'heavy' ? [outside] : [center, edge, outside]
    assert.deepEqual(remaining, expected, kind)
  }
})

test('a fresh match restores trees even when the previous match had no construction', () => {
  const { game, forest, site, inside, order } = grove()
  const tank = game.state.entities.find((unit) => unit.kind === 'tank')!
  const center = inside[1]
  forest.reset([center])
  tank.x = site.x - 1
  tank.y = site.y
  const fresh = structuredClone(game.state)
  forest.sync(fresh)
  game.map.tiles.fill(Tile.Land)
  game.order(0, { type: 'move', ids: [tank.id], x: site.x + 2, y: site.y })
  for (let step = 1; step <= 20; step++) {
    game.step()
    if (step % 4 === 0) forest.sync(game.snapshot())
  }
  assert.ok(tank.x > site.x + 1)
  forest.sync(fresh)
  Object.assign(game.state, fresh)
  game.order(0, order)
  forest.sync(game.state, true)
  assert.deepEqual(forest.clearing(game.state.entities.at(-1)!.id)?.trees, [center])
})
