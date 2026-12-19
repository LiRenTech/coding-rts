import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createEntity } from '../src/game/scenario'
import { building, defs, type Kind } from '../src/game/catalog'
import { TICKS_PER_SECOND } from '../src/game/model'
import { game, builder, advanceTicks } from './fixtures'

test('each mobile unit and each production building independently keeps a player alive', () => {
  for (const kind of Object.keys(defs) as Kind[]) {
    const e = game(2)
    const survivor = createEntity(1, 0, kind, e.map.starts[0])
    e.state.entities = [...e.state.entities.filter((u) => u.p === 1), survivor]
    e.step()
    const keepsPlaying = !building(kind) || ['hq', 'factory', 'airfield', 'port'].includes(kind)
    assert.equal(e.state.players[0].alive, keepsPlaying, kind)
    assert.equal(e.state.winner, keepsPlaying ? null : 1, kind)
  }
})

test('a player can recover from only a builder via an unfinished factory and lose the last unit later', () => {
  const e = game(2)
  const worker = builder(e)
  const { state } = e
  for (const u of state.entities) if (u.p === 0 && u !== worker && u.kind !== 'mine') u.hp = 0
  e.step()
  assert.equal(state.winner, null)
  e.order(0, { type: 'build', id: worker.id, kind: 'factory', x: worker.x, y: worker.y - 3 })
  const factory = state.entities.at(-1)!
  advanceTicks(e, factory.buildRemaining)
  worker.hp = 0
  e.step()
  assert.equal(state.winner, null)
  e.order(0, { type: 'train', id: factory.id, kind: 'tank' })
  advanceTicks(e, defs.tank.seconds * TICKS_PER_SECOND)
  const tank = state.entities.at(-1)!
  assert.equal(tank.kind, 'tank')
  factory.hp = 0
  e.step()
  assert.equal(state.winner, null)
  tank.hp = 0
  e.step()
  assert.equal(state.winner, 1)
  assert.ok(state.entities.every((u) => u.p !== 0))
})

test('teammates stay in play independently and simultaneous last losses draw', () => {
  const e = game(3, 20, 2)
  for (const u of e.state.entities) if (u.p === 0) u.hp = 0
  e.step()
  assert.deepEqual(
    e.state.players.map((p) => p.alive),
    [false, true, true],
  )
  assert.equal(e.state.winner, null)
  for (const u of e.state.entities) if (u.kind !== 'mine') u.hp = 0
  e.step()
  assert.equal(e.state.winner, -1)
  assert.deepEqual(e.state.entities, [])
})
