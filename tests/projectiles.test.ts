import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canAttack, defs, type Kind } from '../src/game/catalog'
import { Engine } from '../src/game/engine'
import { HQ_PROTECTION_RADIUS, type Attacker, type Projectile, type State } from '../src/game/model'
import { advance, BOMB_FALL_TICKS, launch, profiles } from '../src/game/projectiles'
import { createEntity } from '../src/game/scenario'
import { CombatView, flightPose, recoilAt } from '../src/render/combat'

const config = {
  seed: 20,
  watch: true,
  slots: [0, 1, 0].map((team) => ({
    name: '',
    color: team,
    team,
    controller: 'medium' as const,
    code: '',
  })),
}
function unit(id: number, kind: Kind, x: number, y = 10, p = 1) {
  return createEntity(id, p, kind, { x, y })
}
function arena(kind: Attacker, targetKind: Kind = 'mine') {
  const engine = new Engine(config)
  const source = unit(4, kind, 10, 10, 0)
  source.aim = 0
  const target = unit(10, targetKind, 15.5)
  // Keep the duel active even when the only combatants are defenses or mines.
  engine.state.entities = [source, target, unit(1, 'factory', 100, 100, 0), unit(8, 'factory', 120, 100)]
  return { engine, source, target }
}
function finish(p: Projectile, st: State) {
  for (let i = 0; i < 30; i++) if (advance(p, st, config)) return
  assert.fail('projectile did not terminate')
}

test('all attacking units launch visible projectiles before damage, even at close range', () => {
  for (const kind of Object.keys(profiles) as Attacker[]) {
    const type = defs[kind].target
    const { engine, source, target } = arena(
      kind,
      type === 'air' ? 'heli' : type === 'sea' ? 'ship' : 'mine',
    )
    target.x = 11
    engine.step()
    assert.equal(target.hp, defs[target.kind].hp, kind)
    const bullet = engine.snapshot().projectiles.find((p) => p.p === source.p)!
    assert.equal(bullet.kind, kind)
    assert.equal(bullet.target, target.id)
    assert.ok(engine.state.fx.some((f) => f.type === 'shot' && f.source === source.id))
    if (kind === 'bombPlane') {
      for (let tick = 1; tick < BOMB_FALL_TICKS; tick++) {
        engine.step()
        assert.equal(target.hp, defs.mine.hp)
      }
    }
    engine.step()
    assert.equal(target.hp, defs[target.kind].hp - bullet.damage, kind)
    assert.ok(!engine.state.projectiles.includes(bullet))
    assert.ok(engine.state.fx.some((f) => f.type === 'impact' && f.projectile.id === bullet.id))
  }
})

test('specialist target lists apply in both directions, including naval factories', () => {
  const kinds = Object.keys(defs) as Kind[]
  const targets = (source: Kind) => kinds.filter((kind) => canAttack(source, kind))
  const attackers = (target: Kind) => kinds.filter((kind) => canAttack(kind, target))
  const air = kinds.filter((kind) => defs[kind].layer === 'air')
  assert.deepEqual(attackers('jet'), ['aa', 'aaTank', 'jet'])
  assert.deepEqual(attackers('sub'), ['bombPlane', 'sub'])
  for (const kind of attackers('jet')) assert.deepEqual(targets(kind), air)
  assert.ok(kinds.every((kind) => kind === 'jet' || defs[kind].speed < defs.jet.speed))
  assert.deepEqual(targets('destroyer'), ['builderShip', 'ship', 'cruiser', 'destroyer'])
  assert.deepEqual(targets('sub'), ['port', ...targets('destroyer'), 'sub'])
  assert.deepEqual(
    targets('bombPlane'),
    kinds.filter(
      (kind) => defs[kind].layer === 'building' || defs[kind].layer === 'land' || kind === 'sub',
    ),
  )
})

test('protected units cannot be ordered as targets, block rounds or take incidental splash', () => {
  for (const [victim, protectedKind] of [
    ['tank', 'sub'],
    ['heli', 'jet'],
  ] as const) {
    const { engine, source, target } = arena('cruiser', victim)
    const immune = unit(9, protectedKind, target.x - 0.85)
    engine.state.entities.push(immune)
    engine.order(0, { type: 'attack', ids: [source.id], target: immune.id })
    assert.equal(engine.snapshot().goals[source.id], undefined)
    engine.step()
    const shot = engine.state.projectiles.find((projectile) => projectile.p === 0)!
    assert.equal(shot.target, target.id)
    finish(shot, engine.state)
    assert.equal(target.hp, defs[victim].hp - shot.damage)
    assert.equal(immune.hp, defs[protectedKind].hp)
  }
})

test('mobile AA tracks moving aircraft and splashes only nearby enemy air units', () => {
  const { engine, source, target } = arena('aaTank', 'jet')
  const rocket = launch(1, 0, source, target, 0, 0)
  target.y += 3
  const wing = unit(11, 'heli', target.x + 1, target.y)
  const ally = unit(12, 'heli', target.x, target.y, 2)
  const ground = unit(13, 'tank', target.x, target.y)
  engine.state.entities.push(wing, ally, ground)
  finish(rocket, engine.state)
  assert.equal(rocket.dest.y, target.y)
  assert.equal(target.hp, defs.jet.hp - defs.aaTank.damage)
  assert.ok(wing.hp < defs.heli.hp)
  assert.equal(ally.hp, defs.heli.hp)
  assert.equal(ground.hp, defs.tank.hp)
})

test('artillery fires over a screen and trades speed and armor for range and splash', () => {
  const { engine, source, target } = arena('artillery', 'tank')
  target.x = source.x + defs.artillery.range
  const screen = unit(11, 'tank', source.x + 5)
  const neighbor = unit(12, 'heavy', target.x + 1.5)
  engine.state.entities.push(screen, neighbor)
  const shell = launch(1, 0, source, target, 0, 0)
  finish(shell, engine.state)
  assert.equal(screen.hp, defs.tank.hp)
  assert.equal(target.hp, defs.tank.hp - shell.damage)
  assert.ok(neighbor.hp < defs.heavy.hp)
  assert.ok(defs.artillery.range > defs.heavy.range && defs.artillery.speed < defs.heavy.speed)
  assert.ok(defs.artillery.hp < defs.tank.hp)
})

test('HQ locks onto enemy centres exactly within its construction exclusion circle', () => {
  for (const kind of ['tank', 'heli', 'ship', 'mine'] as const) {
    const { engine, source, target } = arena('hq', kind)
    const ally = unit(13, 'mine', source.x + 4, source.y, 2)
    engine.state.entities.push(ally)
    target.x = source.x + HQ_PROTECTION_RADIUS + 0.01
    engine.step()
    assert.equal(engine.snapshot().goals[source.id], undefined, kind)
    assert.equal(engine.state.projectiles.length, 0, kind)
    target.x = source.x + HQ_PROTECTION_RADIUS
    engine.step()
    assert.deepEqual(engine.snapshot().goals[source.id], { type: 'attack', target: target.id })
    assert.equal(engine.state.projectiles.length, 1)
    assert.equal(engine.state.projectiles[0].kind, 'hq')
    engine.step()
    assert.equal(target.hp, defs[kind].hp - defs.hq.damage, kind)
    assert.equal(ally.hp, defs.mine.hp)
  }
})

test('HQ rotates only its top and fires one single-target shot per cooldown', () => {
  const { engine, source, target } = arena('hq')
  const neighbor = unit(9, 'mine', target.x, target.y + 1.4)
  engine.state.entities.push(neighbor)
  source.aim = -Math.PI / 2
  const heading = source.angle
  for (let tick = 0; tick < 10 && !engine.state.projectiles.length; tick++) engine.step()
  assert.equal(engine.state.projectiles.length, 1)
  assert.equal(source.angle, heading)
  assert.ok(Math.abs(source.aim) < 0.12)
  for (let tick = 1; tick < defs.hq.cooldown; tick++) {
    engine.step()
    assert.equal(engine.state.projectiles.length, 0)
  }
  assert.equal(target.hp, defs.mine.hp - defs.hq.damage)
  assert.equal(neighbor.hp, defs.mine.hp)
  engine.step()
  assert.equal(engine.state.projectiles.length, 1)
})

test('three distinct rounds share one turret cooldown and its catalog damage', () => {
  const { engine, target } = arena('turret')
  target.x = 17
  const bullets = Array.from({ length: 3 }, () => {
    engine.step()
    return engine.state.projectiles.at(-1)!
  })
  assert.deepEqual(
    bullets.map((p) => p.tick),
    [1, 2, 3],
  )
  assert.equal(new Set(bullets.map((p) => p.id)).size, 3)
  assert.equal(
    bullets.reduce((sum, p) => sum + p.damage, 0),
    defs.turret.damage,
  )
  engine.step()
  assert.equal(engine.state.fx.filter((fx) => fx.type === 'shot').length, 3)
  engine.step()
  assert.equal(target.hp, defs.mine.hp - defs.turret.damage)
})

test('successive heavy tank shells leave the same centered barrel', () => {
  const source = unit(4, 'heavy', 10, 10, 0)
  const target = unit(10, 'mine', 15)
  for (const sequence of [0, 1]) {
    const { start } = launch(sequence + 1, 0, source, target, sequence, 0)
    assert.deepEqual(start, { x: source.x + profiles.heavy.muzzle, y: source.y })
  }
})

test('all three compact towers launch from distinct muzzle ports inside their two-tile footprint', () => {
  for (const [kind, count] of [
    ['turret', 3],
    ['cannon', 1],
    ['aa', 6],
  ] as const) {
    const { source, target } = arena(kind, kind === 'aa' ? 'heli' : 'mine')
    for (const angle of [0, Math.PI / 4, Math.PI / 2, Math.PI]) {
      target.x = source.x + 6 * Math.cos(angle)
      target.y = source.y + 6 * Math.sin(angle)
      const ports = new Set<string>()
      for (let i = 0; i < count; i++) {
        const { start } = launch(1, 0, source, target, i, 0)
        const dx = start.x - source.x,
          dy = start.y - source.y
        assert.ok(Math.hypot(dx, dy) <= 1)
        assert.ok(dx * Math.cos(angle) + dy * Math.sin(angle) > 0.6)
        ports.add(JSON.stringify(start))
      }
      assert.equal(ports.size, count)
    }
  }
})

test('a direct round stops at the first enemy along its segment, ignoring allies and other layers', () => {
  const { engine, source, target } = arena('turret')
  const ally = unit(20, 'tank', 12.4, 10, 2),
    air = unit(21, 'heli', 12.45)
  const first = unit(22, 'tank', 12.95),
    last = unit(23, 'tank', 13.96)
  const p = launch(1, 0, source, target, 0, 0)
  engine.state.entities.push(last, air, ally, first)
  assert.ok(advance(p, engine.state, config))
  assert.ok(p.x < first.x)
  assert.equal(first.hp, defs.tank.hp - p.damage)
  for (const u of [last, ally, air, target]) assert.equal(u.hp, defs[u.kind].hp)
})

test('a target can evade a straight round and a missile follows a moving aircraft', () => {
  for (const kind of ['tank', 'aa'] as const) {
    const { engine, source, target } = arena(kind, kind === 'aa' ? 'heli' : 'tank')
    const p = launch(1, 0, source, target, 0, 0)
    target.y += 3
    finish(p, engine.state)
    assert.equal(target.hp, defs[target.kind].hp - (kind === 'aa' ? p.damage : 0))
    assert.equal(p.dest.y, kind === 'aa' ? target.y : 10)
  }
})

test('an arcing shot clears the front line and splashes only eligible enemies at its original landing', () => {
  const { engine, source, target } = arena('cannon', 'tank')
  target.x = 21
  const p = launch(1, 0, source, target, 0, 0)
  target.y += 4
  const front = unit(20, 'tank', 15),
    center = unit(21, 'tank', 21)
  const near = unit(22, 'tank', 22),
    far = unit(23, 'tank', 23)
  const outside = unit(24, 'tank', 23.5),
    ally = unit(25, 'tank', 21, 10, 2),
    air = unit(26, 'heli', 21)
  engine.state.entities.push(front, center, near, far, outside, ally, air)
  assert.equal(advance(p, engine.state, config), false)
  assert.equal(center.hp, defs.tank.hp)
  finish(p, engine.state)
  assert.equal(center.hp, defs.tank.hp - defs.cannon.damage)
  assert.ok(center.hp < near.hp && near.hp < far.hp && far.hp < defs.tank.hp)
  for (const u of [front, target, outside, ally, air]) assert.equal(u.hp, defs[u.kind].hp)
})

test('destroying the source does not erase its shot and overkill counts only once', () => {
  const { engine, source, target } = arena('tank')
  target.hp = 1
  engine.step()
  engine.state.projectiles.push({ ...engine.state.projectiles[0], id: 1000 })
  source.hp = 0
  engine.step()
  assert.ok(!engine.state.entities.includes(source))
  assert.ok(engine.state.entities.includes(target))
  for (let tick = 0; tick < 6; tick++) engine.step()
  assert.equal(engine.state.players[0].kills, 1)
  assert.equal(engine.state.projectiles.length, 0)
  assert.deepEqual(
    engine.state.entities.map((e) => e.kind),
    ['factory', 'factory'],
  )
})

test('lost targets leave a final destination and sea mines ignore non-naval entities', () => {
  const { engine, source, target } = arena('sub', 'ship')
  target.x = 19
  const p = launch(1, 0, source, target, 0, 0)
  target.y = 11
  const mine = unit(27, 'mine', 14)
  engine.state.entities.push(mine)
  assert.ok(!advance(p, engine.state, config))
  target.hp = 0
  target.y = 16
  finish(p, engine.state)
  assert.equal(p.y, 11)
  assert.equal(p.x, 19)
  assert.equal(mine.hp, defs.mine.hp)
})

test('bomber recoil follows the firing wing, including in batched snapshots', () => {
  const { engine, source } = arena('bomber')
  const view = new CombatView()
  for (const right of [false, true]) {
    const initial = structuredClone(engine.state)
    engine.step()
    const missile = engine.state.projectiles.find((p) => p.p === source.p)!
    assert.equal(missile.start.y > source.y, right)
    for (let i = 0; i < 4; i++) engine.step()
    view.update(initial, engine.state)
    view.prepare(engine.state, 0)
    assert.equal(view.kicks.has(source.id), false)
    view.prepare(engine.state, 0.28)
    assert.equal(view.rightWing.has(source.id), right)
    const peak = view.kicks.get(source.id)!
    assert.ok(peak > 3)
    view.prepare(engine.state, 0.5)
    assert.ok(view.kicks.get(source.id)! < peak)
    view.prepare(engine.state, 1)
    assert.equal(view.kicks.has(source.id), false)
    assert.equal(view.rightWing.has(source.id), false)
    for (let i = 5; i < defs.bomber.cooldown; i++) engine.step()
  }
})

test('recoil, shell elevation and short flights interpolate on the simulation clock', () => {
  const { engine, source, target } = arena('cannon')
  target.x = source.x + 4.5 // Three flight ticks from the compact cannon's muzzle.
  const p = launch(1, 0, source, target, 0, 0)
  Object.assign(p, p.dest)
  assert.equal(flightPose(p, undefined, 0).lift, 0)
  assert.ok(flightPose(p, undefined, 0.5).lift > 0)
  assert.equal(flightPose(p, undefined, 1).lift, 0)
  const rotating = ['hq', 'turret', 'cannon', 'aa', 'tank', 'heavy', 'ship', 'cruiser', 'heli'] as const
  for (const kind of rotating) {
    assert.ok(recoilAt(kind, 0.15) > 0)
    assert.equal(recoilAt(kind, -1), 0)
    assert.equal(recoilAt(kind, 5), 0)
  }
  const view = new CombatView()
  const initial = structuredClone(engine.state)
  for (let i = 0; i < 4; i++) engine.step()
  view.update(initial, engine.state)
  assert.equal(view.prepare(engine.state, 0.5), 2)
  assert.ok(view.kicks.get(source.id)! > 0)
  const peak = view.kicks.get(source.id)!
  view.prepare(engine.state, 0.5)
  assert.equal(view.kicks.get(source.id), peak)
  assert.equal(view.pendingDamage.get(target.id), defs.cannon.damage)
  view.prepare(engine.state, 1)
  assert.equal(view.pendingDamage.size, 0)
  assert.equal(engine.state.projectiles.length, 0)
  assert.ok(engine.state.fx.some((f) => f.type === 'impact' && f.projectile.tick === 1))
})
