import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Engine } from '../src/game/engine'
import { Viewport } from '../src/render/camera'
import { Destructions, destructionTick, DESTRUCTION_TICKS } from '../src/render/destruction'
import { CELL, fracture, fragmentPose } from '../src/render/fragments'

test('fragments reconstruct the original paint exactly and exclude the ground shadow', () => {
  for (const side of [64, 84]) {
    const image = new Uint8ClampedArray(side * side * 4)
    for (let i = 0; i < side * side; i++) image.set([i % side, Math.floor(i / side), 52, 255], i * 4)
    image[3] = 128
    const { pieces, atlas, width } = fracture(image, side, 1234)
    assert.ok(pieces.length > 10)
    assert.deepEqual(pieces, fracture(image, side, 1234).pieces)
    assert.notDeepEqual(pieces, fracture(image, side, 2345).pieces)
    const rebuilt = new Uint8ClampedArray(image.length)
    for (const p of pieces) {
      for (let x = 0; x < CELL; x++)
        for (let y = 0; y < CELL; y++) {
          const start = ((p.sy + y) * width + p.sx + x) * 4
          if (!atlas[start + 3]) continue
          const dx = p.x + x + (side - CELL) / 2
          const dy = p.y + y + (side - CELL) / 2
          rebuilt.set(atlas.subarray(start, start + 4), (dy * side + dx) * 4)
        }
    }
    image.fill(0, 0, 4)
    assert.deepEqual(rebuilt, image)
  }
})

test('shards tumble, bounce lower and settle independently of how often they are drawn', () => {
  const { pieces } = fracture(new Uint8ClampedArray(64 * 64 * 4).fill(255), 64, 19)
  for (const piece of pieces) {
    const t = piece.flight
    const start = fragmentPose(piece, 0)
    assert.deepEqual([start.x, start.y, start.height], [piece.x, piece.y, 0])
    const top = fragmentPose(piece, t / 2)
    assert.ok(top.height > 0 && top.rotation !== 0)
    assert.equal(fragmentPose(piece, t).height, 0)
    const bounce = fragmentPose(piece, t * 1.14)
    assert.ok(bounce.height > 0 && bounce.height < top.height)
    const rest = fragmentPose(piece, 2)
    assert.equal(rest.height, 0)
    assert.deepEqual(fragmentPose(piece, 20), rest)
    assert.deepEqual(fragmentPose(piece, t / 2), top)
  }
})

test('the last qualifying losses end play while remaining mines fall in a visual cascade', () => {
  const game = new Engine({
    seed: 20,
    watch: true,
    slots: [0, 1].map((team) => ({ name: '', color: team, team, controller: 'medium', code: '' })),
  })
  const hq = game.state.entities.find((e) => e.kind === 'hq' && e.p === 1)!
  for (const unit of game.state.entities) {
    if (unit.p === 1 && unit.kind !== 'mine') unit.hp = 0
  }
  game.step()
  assert.equal(game.state.winner, 0)
  assert.ok(game.state.entities.every((e) => e.p !== 1))
  const fx = game.state.fx.filter((f) => f.type === 'boom')
  const hit = fx.find((f) => f.kind === 'hq')!
  const mine = fx.find((f) => f.kind === 'mine')!
  assert.equal(hit.source, hq.id)
  assert.equal(destructionTick(hit), game.state.tick)
  assert.ok(destructionTick(mine) > hit.tick)
  const view = new Destructions()
  view.update(0, fx)
  assert.ok(view.destroyed(hq.id, hit.tick))
  assert.ok(!view.destroyed(fx.find((f) => f.kind === 'tank')!.source, hit.tick))
  view.update(hit.tick + 8, [])
  assert.ok(view.destroyed(hq.id, hit.tick))
  view.update(hit.tick + DESTRUCTION_TICKS, [])
  assert.ok(!view.destroyed(hq.id, hit.tick))
  view.update(undefined, fx)
  view.update(undefined, [])
  assert.ok(!view.destroyed(hq.id, hit.tick))
})

test('distant, off-screen and not-yet-started blasts skip all canvas work', () => {
  const blasts = new Destructions()
  const fx = {
    type: 'boom',
    kind: 'turret',
    p: 0,
    source: 2,
    aim: 1,
    id: 4,
    x: 20,
    y: 20,
    eliminated: false,
    tick: 8,
  } as const
  blasts.update(6, [fx])
  const view = new Viewport()
  view.resize(960, 640)
  const untouched = new Proxy({} as CanvasRenderingContext2D, {
    get: () => assert.fail('unexpected canvas access'),
  })
  view.focus(fx, 0.3, true)
  blasts.draw(untouched, view, 9)
  view.focus({ x: 120, y: 130 }, 2, true)
  blasts.draw(untouched, view, 9)
  view.focus(fx, 2, true)
  blasts.draw(untouched, view, 7)
  blasts.draw(untouched, view, 8 + DESTRUCTION_TICKS)
})
