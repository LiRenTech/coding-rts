import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Engine } from '../src/game/engine'
import { createEntity } from '../src/game/scenario'
import { buildingHalfSize } from '../src/game/catalog'
import { constructionLink } from '../src/render/constructionLink'
import { HQ_PROTECTION_RADIUS, idx, Tile, visibleTowerRange } from '../src/game/model'

function match(watch: boolean) {
  return new Engine({
    seed: 427681,
    watch,
    slots: [0, 1, 0].map((team) => ({ name: '', color: team, team, controller: 'medium', code: '' })),
  })
}

test('only selected defenses have a range, restricted to the owner in manual play', () => {
  for (const watch of [false, true]) {
    const e = match(watch)
    for (const base of e.state.entities.filter((u) => u.kind === 'hq')) {
      for (const [kind, radius] of [
        ['hq', HQ_PROTECTION_RADIUS],
        ['turret', 7.5],
        ['cannon', 13.5],
        ['aa', 12],
        ['repairTower', 9],
      ] as const) {
        assert.equal(
          visibleTowerRange(e.config, { ...base, kind }),
          watch || base.p === 0 ? radius : undefined,
        )
      }
      assert.equal(visibleTowerRange(e.config, { ...base, kind: 'mine' }), undefined)
      assert.equal(visibleTowerRange(e.config, { ...base, kind: 'tank' }), undefined)
    }
  }
})

test('manual snapshots expose own goals only, spectators see every player', () => {
  for (const watch of [true, false]) {
    const e = match(watch)
    const { entities } = e.state
    const [mine, enemy, ally] = [0, 1, 2].map((p) =>
      entities.find((u) => u.p === p && u.kind === 'tank')!,
    )
    e.order(0, { type: 'attack', ids: [mine.id], target: enemy.id })
    e.order(1, { type: 'attack', ids: [enemy.id], target: mine.id })
    e.order(2, { type: 'advance', ids: [ally.id], x: ally.x, y: ally.y + 3 })
    const { goals } = e.snapshot()
    assert.deepEqual(goals[mine.id], { type: 'attack', target: enemy.id })
    assert.deepEqual(goals[enemy.id], watch ? { type: 'attack', target: mine.id } : undefined)
    assert.deepEqual(goals[ally.id], watch ? { type: 'move', dest: idx(ally.x, ally.y + 3) } : undefined)
    assert.equal('goals' in e.state, false)
  }
})

test('replacing orders while paused changes goals immediately, stop and arrival clear them', () => {
  const e = match(false)
  const unit = e.state.entities.find((u) => u.p === 0 && u.kind === 'tank')!
  const enemy = e.state.entities.find((u) => u.p === 1 && u.kind === 'tank')!
  const base = e.state.entities.find((u) => u.p === 1 && u.kind === 'hq')!
  const ids = [unit.id]
  for (const target of [enemy, base]) {
    e.order(0, { type: 'attack', ids, target: target.id })
    assert.deepEqual(e.snapshot().goals[unit.id], { type: 'attack', target: target.id })
  }
  const x = unit.x,
    y = unit.y + 4
  e.map.tiles[idx(x, y)] = Tile.Rock
  e.order(0, { type: 'move', ids, x, y })
  const goal = e.snapshot().goals[unit.id]
  assert.ok(goal?.type === 'move')
  assert.notEqual(goal.dest, idx(x, y))
  e.order(0, { type: 'stop', ids })
  assert.equal(e.snapshot().goals[unit.id], undefined)
  e.order(0, { type: 'move', ids, x, y: y - 1 })
  assert.deepEqual(e.snapshot().goals[unit.id], { type: 'move', dest: idx(x, y - 1) })
  for (let i = 0; i < 40; i++) e.step()
  assert.equal(idx(unit.x, unit.y), idx(x, y - 1))
  assert.equal(e.snapshot().goals[unit.id], undefined)
})

test('a manual attack pursues its chosen target and auto-target indicators do not linger', () => {
  const e = match(false)
  const unit = e.state.entities.find((u) => u.p === 0 && u.kind === 'tank')!
  const nearby = e.state.entities.find((u) => u.p === 1 && u.kind === 'tank')!
  const base = e.state.entities.find((u) => u.p === 1 && u.kind === 'hq')!
  const original = { x: nearby.x, y: nearby.y }
  nearby.x = unit.x
  nearby.y = unit.y + 3
  e.step()
  assert.deepEqual(e.snapshot().goals[unit.id], { type: 'attack', target: nearby.id })
  const start = { x: unit.x, y: unit.y }
  e.order(0, { type: 'attack', ids: [unit.id], target: base.id })
  e.step()
  assert.deepEqual(e.snapshot().goals[unit.id], { type: 'attack', target: base.id })
  assert.notDeepEqual({ x: unit.x, y: unit.y }, start)
  e.order(0, { type: 'stop', ids: [unit.id] })
  e.step()
  assert.equal(e.snapshot().goals[unit.id]?.type, 'attack')
  Object.assign(nearby, original)
  e.step()
  assert.equal(e.snapshot().goals[unit.id], undefined)
  e.order(0, { type: 'attack', ids: [unit.id], target: nearby.id })
  nearby.hp = 0
  e.step()
  assert.equal(e.snapshot().goals[unit.id], undefined)
  e.step()
  assert.equal(e.snapshot().goals[unit.id], undefined)
})

test('construction links follow the rotating hammer and jib and terminate inside the work site', () => {
  const worker = { x: 0, y: 0 }
  for (const kind of ['builder', 'builderShip'] as const) {
    const east = constructionLink(worker, kind, 0, createEntity(3, 0, 'mine', { x: 5, y: 0 }))
    const south = constructionLink(worker, kind, Math.PI / 2, createEntity(3, 0, 'mine', { x: 0, y: 5 }))
    assert.ok(east.source.x > 0)
    assert.equal(east.source.y > 0, kind === 'builder')
    assert.ok(Math.abs(south.source.x + east.source.y) < 1e-8)
    assert.ok(Math.abs(south.source.y - east.source.x) < 1e-8)
    for (const building of ['turret', 'mine', 'hq'] as const) {
      const half = buildingHalfSize(building)
      for (const pos of [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: -3, y: 4 },
        { x: 6, y: 0 },
      ]) {
        const site = createEntity(3, 0, building, pos)
        const { source, contact } = constructionLink(worker, kind, Math.atan2(pos.y, pos.x), site)
        assert.ok(Math.abs(contact.x - site.x) < half && Math.abs(contact.y - site.y) < half)
        assert.ok(Math.hypot(contact.x - source.x, contact.y - source.y) > 0)
      }
    }
  }
})
