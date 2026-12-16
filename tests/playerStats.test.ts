import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defs } from '../src/game/catalog'
import { createEntity, createScenario } from '../src/game/scenario'
import { HQ_STRENGTH, summarizePlayers } from '../src/ui/playerStats'

test('equal starts split strength evenly, regardless of gold, queues and unfinished buildings', () => {
  const { state, map } = createScenario(427681, 4)
  state.players[0].gold = 9999
  state.entities.find((unit) => unit.kind === 'factory')!.queue.push('heavy')
  const mine = createEntity(100, 0, 'mine', map.starts[0])
  mine.buildRemaining = 1
  mine.hp = 1
  state.entities.push(mine)
  const rows = summarizePlayers(state)
  assert.deepEqual(
    rows.map((row) => row.share),
    [25, 25, 25, 25],
  )
  assert.equal(rows[0].income, defs.hq.income + defs.mine.income)
  assert.equal(rows[0].pending, 1)
  mine.buildRemaining = 0
  mine.hp = defs.mine.hp
  const completed = summarizePlayers(state)
  assert.equal(completed[0].strength, rows[0].strength + defs.mine.cost / 2)
  assert.ok(completed[0].share > 25)
})

test('strength weights deployed assets by their remaining health', () => {
  const { state, map } = createScenario(427681, 2)
  const tower = createEntity(100, 1, 'turret', map.starts[1])
  state.entities.push(tower)
  for (const unit of state.entities) {
    if (unit.p === 0) unit.hp /= 2
  }
  const [first, second] = summarizePlayers(state)
  const start =
    HQ_STRENGTH + defs.builder.cost + 3 * defs.tank.cost + (defs.factory.cost + defs.mine.cost) / 2
  assert.equal(first.strength, start / 2)
  assert.equal(second.strength, start + defs.turret.cost)
  assert.ok(first.share < 100 / 3)
  assert.equal(first.share + second.share, 100)
})

test('eliminated seats shrink to zero while each surviving teammate keeps their own share', () => {
  const { state } = createScenario(427681, 3)
  const shares = () => summarizePlayers(state).map((row) => row.share)
  state.winner = 1
  state.players[0].alive = false
  assert.deepEqual(shares(), [0, 50, 50])
  state.players[2].alive = false
  assert.deepEqual(shares(), [0, 100, 0])
  state.players[1].alive = false
  state.winner = -1
  assert.deepEqual(shares(), [0, 0, 0])
})
