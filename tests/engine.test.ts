import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate, Paths } from '../src/game/map'
import { Engine } from '../src/game/engine'
import { W, H, distance, cell, idx, Tile, canEnter, defs, type Style } from '../src/game/model'

const game = (n = 4, seed = 427681, teams = n) =>
  new Engine({
    seed,
    watch: true,
    slots: Array.from({ length: n }, (_, p) => ({
      style: (['balanced', 'heavy', 'rush', 'air'] as Style[])[p % 4],
      team: p % teams,
      code: '',
    })),
  })
test('seeds are reproducible, all starts joined by land', () => {
  for (let i = 2; i <= 8; i++)
    for (let seed = 0; seed < 18; seed++) {
      const m = generate(seed, i),
        paths = new Paths(m)
      const start = m.starts[0],
        f = paths.field('land', idx(start.x, start.y))
      assert.deepEqual(m, generate(seed, i))
      assert.ok(m.tiles.filter((t) => t === Tile.Land).length > W * H * 0.78)

      for (const p of m.starts) {
        assert.equal(m.tiles[idx(p.x, p.y)], Tile.Land)
        assert.ok(f[idx(p.x, p.y)] >= 0)
        assert.ok(m.tiles.some((tile, i) => tile === Tile.Water && distance(cell(i), p) <= 17))
      }
    }
})
test('ownership, gold, friendly targets, production and bounds', () => {
  const e = game(4, 151, 2),
    st = e.state
  const fac = st.entities[1]
  for (const p of [1, 2]) e.order(p, { type: 'train', id: fac.id, kind: 'tank' })
  e.order(0, { type: 'train', id: fac.id, kind: 'jet' })
  e.order(0, { type: 'build', x: NaN, y: 1, kind: 'mine' })
  assert.equal(st.players[0].gold, 480)
  e.order(0, { type: 'train', id: fac.id, kind: 'tank' })
  assert.equal(st.players[0].gold, 390)
  const u = st.entities[3],
    x = u.x
  e.order(0, { type: 'attack', ids: [u.id], target: st.entities[12].id })
  for (let i = 0; i < 30; i++) e.step()
  assert.equal(st.entities.length, 25)
  assert.equal(u.x, x)
})
for (const [players, teams] of [
  [2, 2],
  [4, 4],
  [4, 2],
  [8, 3],
])
  test('AI match ' + players + ' players / ' + teams + ' teams', () => {
    const e = game(players, 427681, teams)
    for (let i = 0; i < 6000 && e.state.winner === null; i++) {
      if (i % 10 === 0) e.config.slots.forEach((_, p) => e.bot(p))
      e.step()
      if (i % 10 === 0)
        for (const u of e.state.entities)
          assert.ok(canEnter(defs[u.kind][8], e.map.tiles[idx(u.x, u.y)]))
    }
    console.log('ticks', e.state.tick, 'winner', e.state.winner, 'units left', e.state.entities.length)
    assert.notEqual(e.state.winner, null)
  })

test('airfields and shipyards produce every unit type on valid terrain', () => {
  const e = game(2),
    own = e.state.players[0],
    home = e.map.starts[0]
  const portCell = e.map.tiles.findIndex(
    (tile, i) =>
      tile === Tile.Water && Math.hypot((i % W) + 0.5 - home.x, Math.floor(i / W) + 0.5 - home.y) < 16,
  )
  assert.ok(portCell >= 0)
  own.gold = 8000
  e.order(0, { type: 'build', kind: 'airfield', x: home.x, y: home.y - 4 })
  e.order(0, { type: 'build', kind: 'port', x: portCell % W, y: Math.floor(portCell / W) })
  const port = e.state.entities.find((u) => u.kind === 'port')!
  const air = e.state.entities.find((u) => u.kind === 'airfield')!
  const factory = e.state.entities.find((u) => u.kind === 'factory')!
  for (const kind of ['ship', 'cruiser', 'sub'] as const)
    e.order(0, { type: 'train', id: port.id, kind })
  for (const kind of ['heli', 'bomber', 'jet'] as const) e.order(0, { type: 'train', id: air.id, kind })
  e.order(0, { type: 'train', id: factory.id, kind: 'heavy' })
  for (let i = 0; i < 180; i++) e.step()
  for (const kind of ['tank', 'heavy', 'heli', 'bomber', 'jet', 'ship', 'cruiser', 'sub'] as const) {
    const unit = e.state.entities.find((u) => u.kind === kind)!
    assert.ok(unit)
    assert.ok(canEnter(defs[unit.kind][8], e.map.tiles[idx(unit.x, unit.y)]))
  }
})
test('commands move a squad between bases while respecting terrain', () => {
  const e = game(2)
  const u = e.state.entities[3],
    goal = e.map.starts[1]
  e.order(0, { type: 'move', ids: [u.id], ...goal })
  for (let i = 0; i < 1800; i++) {
    e.step()
    assert.ok(canEnter('land', e.map.tiles[idx(u.x, u.y)]))
    if (Math.hypot(u.x - goal.x, u.y - goal.y) < 1) return
  }
  assert.fail('Unit failed to reach its destination')
})
