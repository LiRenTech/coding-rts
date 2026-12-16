import type { Engine } from '../game/engine'
import { building, defs, type Kind } from '../game/catalog'
import {
  W,
  H,
  TICKS_PER_SECOND,
  cell,
  idx,
  inside,
  distance,
  placement,
  type Entity,
} from '../game/model'
import { validTarget } from '../game/projectiles'

// Times are game seconds. Each mine deadline is when saving for the next mine starts.
const levels = {
  easy: { interval: 3, mines: [36], airAt: 100, wave: 7, alert: 7 },
  medium: { interval: 1, mines: [8, 25, 46], airAt: 38, wave: 5, alert: 12 },
  strong: { interval: 1, mines: [0, 6, 12, 18, 25, 34], airAt: 21, wave: 4, alert: 18 },
}

function build(engine: Engine, home: Entity, toward: Entity, kind: Kind) {
  const heading = Math.atan2(toward.y - home.y, toward.x - home.x)
  // Keep production and income behind the base, leaving the front for defenses.
  const angle = heading + (defs[kind].damage ? 0 : Math.PI)
  const diagonal = Math.hypot(W, H)
  for (let radius = 4; radius <= diagonal; radius++) {
    for (let i = 0; i < 16; i++) {
      const a = angle + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 8
      const x = home.x + Math.cos(a) * radius,
        y = home.y + Math.sin(a) * radius
      if (!inside(x, y)) continue
      const pos = cell(idx(x, y))
      if (!placement(engine, home.p, kind, pos)) {
        engine.order(home.p, { type: 'build', kind, ...pos })
        return
      }
    }
  }
}

function chooseTarget(home: Entity, enemies: Entity[], strong: boolean) {
  let best: Entity | undefined
  let score = Infinity
  for (const hq of enemies) {
    if (hq.kind !== 'hq') continue
    let cost = distance(home, hq)
    if (strong) {
      const guards = enemies.filter((e) => e.p === hq.p && defs[e.kind].damage && distance(e, hq) < 14)
      cost += 3 * guards.length + (60 * hq.hp) / defs.hq.hp
    }
    if (cost < score) {
      best = hq
      score = cost
    }
  }
  return best
}

export function runBuiltin(engine: Engine, p: number) {
  const { controller } = engine.config.slots[p]
  const { tick, entities, players } = engine.state
  if (controller === 'custom' || !players[p].alive) return
  const plan = levels[controller]
  const time = tick / TICKS_PER_SECOND
  if (time % plan.interval !== 0) return
  const easy = controller === 'easy',
    strong = controller === 'strong'
  const own = entities.filter((e) => e.p === p)
  const home = own.find((e) => e.kind === 'hq')
  if (!home) return
  const enemies = entities.filter((e) => engine.isEnemy(p, e.p))
  const target = chooseTarget(home, enemies, strong)
  if (!target) return
  const army = own.filter((e) => !building(e.kind))
  const count = (kind: Kind) => own.filter((e) => e.kind === kind).length
  const threats = enemies
    .filter((e) => !building(e.kind) && distance(e, home) <= plan.alert)
    .sort((a, b) => distance(a, home) - distance(b, home))
  const airRaid = threats.some((e) => defs[e.kind].layer === 'air')
  const enemyAir = enemies.filter(
    (e) => defs[e.kind].layer === 'air' && (e.p === target.p || threats.includes(e)),
  ).length

  // Save for one project at a time. A raid takes priority over economic growth.
  const mines = count('mine'),
    fields = count('airfield')
  const baseMines = plan.mines.length + 1
  const baseFields = strong ? 2 : 1
  // A sustained lead can fund three more airfields at roughly three mines each.
  const expandedMines = baseMines + 9
  const leading = army.length >= enemies.filter((e) => !building(e.kind) && e.p === target.p).length + 4
  let project: Kind | undefined
  if (!count('factory') && !fields) project = 'factory'
  else if (!easy && (airRaid || (strong && enemyAir >= 2)) && !count('aa')) project = 'aa'
  else if (threats.length && !count('turret')) project = 'turret'
  else if (!threats.length) {
    if (!mines || (mines <= plan.mines.length && time >= plan.mines[mines - 1])) project = 'mine'
    else if (!fields && time >= plan.airAt) project = 'airfield'
    else if (!count('factory')) project = 'factory'
    else if (strong && fields < baseFields && mines >= baseMines) project = 'airfield'
    else if (!easy && (leading || mines > baseMines) && mines < expandedMines) project = 'mine'
    else if (mines >= expandedMines && fields < baseFields + 3) project = 'airfield'
    else if (!easy && time >= 60 && !count('turret')) project = 'turret'
  }
  const player = players[p]
  if (project && player.gold >= defs[project].cost) {
    build(engine, home, threats[0] ?? target, project)
    project = undefined
  }

  // Reserve funds for the next structure, but keep fighting during an incursion.
  if (!project || (threats.length && project !== 'aa')) {
    const train = (factory: Entity, kind: Kind) => {
      if (player.gold >= defs[kind].cost) engine.order(p, { type: 'train', id: factory.id, kind })
    }
    let jets = count('jet') + own.filter((e) => e.queue.includes('jet')).length
    for (const field of own.filter((e) => e.kind === 'airfield')) {
      if (field.queue.length) continue
      if (strong && jets < Math.min(5, Math.ceil(enemyAir / 2))) {
        train(field, 'jet')
        jets++
      } else if (easy || count('heli') < Math.min(5, enemyAir) || count('heli') <= count('bomber'))
        train(field, 'heli')
      else train(field, 'bomber')
    }
    for (const factory of own.filter((e) => e.kind === 'factory' && !e.queue.length)) {
      const heavy = !easy && (strong || count('heavy') < count('tank'))
      train(factory, heavy && player.gold >= defs.heavy.cost ? 'heavy' : 'tank')
    }
  }

  const ready = army.filter((unit) => !engine.hasDestination(unit.id))
  const launch = easy
    ? army.length >= plan.wave || time >= 25
    : ready.length >= plan.wave || (time > 0 && time % 30 === 0)
  const attackers: number[] = [],
    escorts: number[] = []
  for (const unit of army) {
    const threat = threats.find((e) => validTarget(unit.kind, e))
    if (threat && distance(home, unit) <= plan.alert + 5) {
      engine.order(p, { type: 'attack', ids: [unit.id], target: threat.id })
    } else if (launch && !engine.hasDestination(unit.id)) {
      if (validTarget(unit.kind, target)) attackers.push(unit.id)
      else escorts.push(unit.id)
    }
  }
  if (attackers.length) engine.order(p, { type: 'attack', ids: attackers, target: target.id })
  if (escorts.length) engine.order(p, { type: 'advance', ids: escorts, x: target.x, y: target.y })
}
