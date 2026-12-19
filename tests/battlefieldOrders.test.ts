import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEntity } from '../src/game/scenario'
import { commandAt, pick } from '../src/ui/battlefieldOrders'
import { gameConfig, TestEngine } from './fixtures'

function setup() {
  const tank = createEntity(1, 0, 'tank', { x: 10, y: 10 })
  const worker = createEntity(2, 0, 'builder', { x: 11, y: 10 })
  const site = createEntity(3, 0, 'mine', { x: 20, y: 20 })
  site.buildRemaining = 5
  const enemy = createEntity(4, 1, 'tank', { x: 30, y: 30 })
  const tower = createEntity(5, 0, 'repairTower', { x: 25, y: 25 })
  const config = { ...gameConfig(2), watch: false }
  const state = new TestEngine(config, [tank, worker, site, enemy, tower]).snapshot()
  const selected = [tank.id, worker.id]
  const frame = { state, config, selected, builders: [worker] }
  return { frame, tank, worker, site, enemy, tower }
}

test('a mixed group assists with builders only and prioritizes attackable enemies over a site', () => {
  const { frame, worker, site, enemy } = setup()
  const pos = { x: site.x, y: site.y }
  assert.deepEqual(commandAt(frame, undefined, pos, false, 16), {
    type: 'assist',
    ids: [worker.id],
    target: site.id,
  })
  Object.assign(enemy, pos)
  assert.equal(pick(frame.state.entities, frame.config, 16, pos), site)
  assert.deepEqual(commandAt(frame, undefined, pos, true, 16), {
    type: 'attack',
    ids: frame.selected,
    target: enemy.id,
  })
})

test('ground commands respect advance mode, the map boundary and an empty selection', () => {
  const { frame } = setup()
  const pos = { x: 60, y: 40 }
  for (const advance of [false, true]) {
    assert.deepEqual(commandAt(frame, undefined, pos, advance, 16), {
      type: advance ? 'advance' : 'move',
      ids: frame.selected,
      ...pos,
    })
  }
  assert.equal(commandAt(frame, undefined, { x: -1, y: 0 }, true, 16), undefined)
  assert.equal(commandAt({ ...frame, selected: [] }, undefined, pos, false, 16), undefined)
})

test('a repair tower can target an enemy and returns to automatic repair on empty ground', () => {
  const { frame, tower, enemy } = setup()
  const selection = { ...frame, selected: [tower.id], builders: [] }
  enemy.hp--
  const order = { type: 'repair', id: tower.id }
  assert.deepEqual(commandAt(selection, tower, enemy, false, 16), { ...order, target: enemy.id })
  assert.deepEqual(commandAt(selection, tower, { x: 24, y: 40 }, false, 16), { ...order, target: null })
})
