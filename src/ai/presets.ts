import type { Slot } from '../game/model'

// Each entry expands to the complete JavaScript source shown in the editor.
const shared = `
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

const isFactory = u => ['factory', 'airfield', 'port'].includes(u.kind)
const isBuilder = u => u.kind === 'builder' || u.kind === 'builderShip'
const baseOf = units => units.find(u => u.kind === 'hq') || units.find(isFactory) ||
  units.find(isBuilder) || units.find(u => !u.building)

// 大本营失守后，先拆工厂，再追击剩余单位。金矿和防御塔不影响淘汰判定。
function remainingTarget(enemies, home, army, defs) {
  const nearest = (a, b) => distance(a, home) - distance(b, home)
  const factory = enemies.filter(isFactory).sort(nearest)[0]
  if (factory) return factory
  const units = enemies.filter(u => !u.building).sort(nearest)
  return units.find(e => army.some(u => canHit(defs, u, e))) || units[0]
}

// 优先找能立即开工的位置。附近建满后，直接选远处可达的工地。
function findSite(state, kind, home, enemy, builder) {
  const { defs, canBuild, buildRange } = state
  const half = defs[kind].footprint / 2
  const heading = Math.atan2(enemy.y - home.y, enemy.x - home.x)
  const exposed = !enemy.building && distance(home, enemy) <= defs[enemy.kind].range + 6
  const angle = heading + (defs[kind].damage && !exposed ? 0 : Math.PI)
  for (const [center, end] of [[home, buildRange], [builder, buildRange * 2]]) {
    for (let r = 4; r <= end; r++) {
      for (let i = 0; i < 16; i++) {
        const offset = (i % 2 ? 1 : -1) * Math.ceil(i / 2)
        const a = angle + offset * Math.PI / 8
        const x = Math.round(center.x + Math.cos(a) * r - half) + half
        const y = Math.round(center.y + Math.sin(a) * r - half) + half
        if (end === buildRange && distance(builder, { x, y }) > buildRange) continue
        if (canBuild(builder.id, kind, x, y)) return { x, y }
      }
    }
  }
}

// 优先恢复施工能力。每个建造单位只负责一处工地，赶路期间也保留任务。
function construction(state, orders, project, home, enemy, underAttack) {
  const { units, defs, gold, buildRange, time, width, height } = state
  const builders = units.filter(isBuilder)
  const hasIncome = units.some(u => !u.buildRemaining && defs[u.kind].income)
  const pending = units.filter(u => u.buildRemaining)
  const queued = units.some(u => u.queue.some(k => k === 'builder' || k === 'builderShip'))
  // 没有收入时给第一座金矿留钱。连金矿都买不起时，尽量用余款生产战斗单位。
  if (!hasIncome && gold >= defs.mine.cost) project = 'mine'
  if (!builders.length) {
    if (queued) return hasIncome ? gold : 0
    const source = ['hq', 'factory', 'port'].map(k =>
      units.find(u => u.kind === k && !u.buildRemaining && !u.queue.length)).find(Boolean)
    if (!source) return gold
    const kind = source.kind === 'port' ? 'builderShip' : 'builder'
    if (!hasIncome && !pending.length && gold < defs[kind].cost + defs.mine.cost) return gold
    if (gold < defs[kind].cost) return 0
    orders.push({ type: 'train', id: source.id, kind })
    return hasIncome ? gold - defs[kind].cost : 0
  }
  const idle = builders.filter(u => u.buildTarget == null)
  const free = []
  for (const worker of idle) {
    const site = pending.find(s => state.canBuild(worker.id, s.kind, s.x, s.y))
    if (site) orders.push({ type: 'assist', ids: [worker.id], target: site.id })
    else free.push(worker)
  }
  if (!free.length) {
    // 经济稳定后增派一名建造者，让两人共同施工。
    if (!queued && builders.length === 1 && time >= 35 && !underAttack &&
        home.kind === 'hq' && !home.buildRemaining && !home.queue.length && gold >= defs.builder.cost) {
      orders.push({ type: 'train', id: home.id, kind: 'builder' })
      return 0
    }
    return project && !underAttack ? Math.max(0, gold - defs[project].cost) : gold
  }
  if (!project) return gold
  if (gold < defs[project].cost) {
    if (!hasIncome || (underAttack && project !== 'aa' && project !== 'airfield')) return gold
    return 0
  }
  for (const builder of free) {
    const order = findSite(state, project, home, enemy, builder)
    if (order) {
      const ids = free.map(u => u.id)
      orders.push({ type: 'build', ids, kind: project, x: order.x, y: order.y })
      return gold - defs[project].cost
    }
  }
  if (project === 'port') return gold
  const unit = free[0]
  if (!unit.hasDestination) {
    const a = Math.atan2(home.y - enemy.y, home.x - enemy.x) + Math.floor(time / 5) * 2.4
    const x = Math.max(0, Math.min(width - 1, unit.x + buildRange * Math.cos(a)))
    const y = Math.max(0, Math.min(height - 1, unit.y + buildRange * Math.sin(a)))
    orders.push({ type: 'move', ids: [unit.id], x, y })
  }
  // 等待换位时继续生产，收入中断时才保留重建资金。
  return hasIncome ? gold : gold - defs[project].cost
}

function canHit(defs, unit, enemy) {
  return defs[unit.kind].targets.includes(enemy.kind)
}

function strength(units, kind) {
  return units.reduce((sum, unit) => sum + Number(unit.kind === kind) +
    unit.queue.filter(queued => queued === kind).length, 0)
}

function airResponse(state, orders, patrolLimit, proactive = false) {
  let { units, enemies, defs, gold } = state
  const enemyAir = enemies.filter(enemy => defs[enemy.kind].layer === 'air').length
  const subs = enemies.filter(enemy => enemy.kind === 'sub').length
  const reserve = proactive && enemies.some(enemy => enemy.kind === 'airfield') ? 1 : 0
  const patrol = Math.min(patrolLimit, Math.max(reserve, Math.ceil(enemyAir / 2)))
  let jets = patrol - strength(units, 'jet')
  let bombers = Math.min(4, subs) - strength(units, 'bombPlane')
  for (const field of units) {
    if (field.kind !== 'airfield' || field.buildRemaining || field.queue.length) continue
    const kind = jets > 0 ? 'jet' : bombers > 0 ? 'bombPlane' : null
    if (!kind) break
    if (gold < defs[kind].cost) {
      if (units.some(unit => !unit.buildRemaining && defs[unit.kind].income)) gold = 0
      break
    }
    orders.push({ type: 'train', id: field.id, kind })
    gold -= defs[kind].cost
    if (kind === 'jet') jets--
    else bombers--
  }
  return { gold, enemyAir, subs }
}

// 进攻大本营时集结，清理剩余目标或己方失去大本营后立即出动。
function commandArmy(orders, state, army, home, target, threats, radius, wave, reinforce) {
  const { defs, enemies } = state
  const attackers = army.filter(unit => canHit(defs, unit, target))
  const ready = attackers.filter(unit => !unit.hasDestination).length
  const engaged = attackers.some(unit => unit.hasDestination && distance(unit, target) <= defs.hq.range)
  const cleanup = target.kind !== 'hq'
  const launch = cleanup || home.kind !== 'hq' || ready >= wave ||
    (reinforce && (engaged || target.hp <= defs.hq.hp / 4))
  const attacks = new Map()
  const escorts = []
  const aircraft = enemies.filter(enemy => defs[enemy.kind].layer === 'air')
  const ships = enemies.filter(enemy => defs[enemy.kind].layer === 'sea' || enemy.kind === 'port')
  for (const unit of army) {
    const local = distance(home, unit) <= radius + 5 && threats.find(e => canHit(defs, unit, e))
    const specialist = unit.kind === 'jet' || unit.kind === 'destroyer' || unit.kind === 'sub'
    let prey
    if (specialist || unit.kind === 'bombPlane') {
      for (const candidate of unit.kind === 'jet' ? aircraft : ships) {
        if (unit.kind === 'bombPlane' && candidate.kind !== 'sub') continue
        if (!canHit(defs, unit, candidate)) continue
        if (!prey || distance(unit, candidate) < distance(unit, prey)) prey = candidate
      }
    }
    if (!local && !prey && (specialist || !launch || (!cleanup && unit.hasDestination && !reinforce))) continue
    const enemy = local || prey || target
    if (!canHit(defs, unit, enemy)) {
      escorts.push(unit.id)
      continue
    }
    if (!attacks.has(enemy.id)) attacks.set(enemy.id, [])
    attacks.get(enemy.id).push(unit.id)
  }
  for (const [target, ids] of attacks) orders.push({ type: 'attack', ids, target })
  if (escorts.length) orders.push({ type: 'advance', ids: escorts, x: target.x, y: target.y })
}`

const easy =
  `// 简单 AI · 每 3 秒行动一次，攒够 7 辆车后进攻最近的敌方基地。
const interval = 3
const wave = 7
const radius = 7

function onTick(state) {
  let { units, enemies, time, gold, defs } = state
  if (time % interval !== 0) return []
  const home = baseOf(units)
  if (!home) return []
  const army = units.filter(u => !u.building && !isBuilder(u))
  const nearest = (a, b) => distance(a, home) - distance(b, home)
  const target = enemies.filter(u => u.kind === 'hq').sort(nearest)[0] ||
    remainingTarget(enemies, home, army, defs)
  if (!target) return []
  const threats = enemies.filter(u => !u.building && distance(u, home) <= radius).sort(nearest)
  const count = kind => units.filter(u => u.kind === kind).length
  const orders = []
  const response = airResponse(state, orders, 1)

  // 先保证有工厂，再扩建金矿和空军工厂。
  let project
  if (!count('factory') && !count('airfield')) project = 'factory'
  else if (!count('airfield') && (response.enemyAir || response.subs)) project = 'airfield'
  else if (threats.length && !count('turret')) project = 'turret'
  else if (!threats.length) {
    if (!count('mine') || (time >= 36 && count('mine') < 2)) project = 'mine'
    else if (time >= 100 && !count('airfield')) project = 'airfield'
    else if (!count('factory')) project = 'factory'
  }
  gold = construction({ ...state, gold: response.gold }, orders, project, home, threats[0] || target, threats.length > 0)

  if (gold > 0) {
    for (const [factory, kind] of [['airfield', 'heli'], ['factory', 'tank'], ['port', 'ship']]) {
      const site = units.find(u => u.kind === factory && !u.buildRemaining && !u.queue.length)
      if (site && !orders.some(o => o.id === site.id) && gold >= defs[kind].cost) {
        orders.push({ type: 'train', id: site.id, kind })
        gold -= defs[kind].cost
      }
    }
  }
  commandArmy(orders, state, army, home, target, threats, radius, wave, time >= 25)
  return orders
}
` + shared

const coordinated =
  `
function onTick(state) {
  let { units, enemies, time, gold, defs } = state
  const home = baseOf(units)
  if (!home) return []
  const army = units.filter(u => !u.building && !isBuilder(u))
  const count = kind => units.filter(u => u.kind === kind).length
  const orders = []

  // 目标评分越低越优先。可根据守军数量和基地剩余生命值调整。
  let target, best = Infinity
  for (const hq of enemies.filter(e => e.kind === 'hq')) {
    let score = distance(home, hq)
    if (plan.assessDefense) {
      const guards = enemies.filter(e =>
        e.p === hq.p && e.id !== hq.id && !e.buildRemaining &&
        defs[e.kind].damage && distance(e, hq) <= defs.hq.range)
      score += 3 * guards.length + 60 * hq.hp / defs.hq.hp
    }
    if (score < best) {
      best = score
      target = hq
    }
  }
  if (!target) target = remainingTarget(enemies, home, army, defs)
  if (!target) return []
  const threats = enemies
    .filter(e => !e.building && distance(e, home) <= plan.radius)
    .sort((a, b) => distance(a, home) - distance(b, home))
  const airborne = e => defs[e.kind].layer === 'air'
  const response = airResponse(state, orders, plan.patrolLimit, plan.proactiveAir)
  const { enemyAir, subs } = response
  const enemyShips = enemies.filter(e => defs[e.kind].layer === 'sea' && e.kind !== 'sub').length

  const mines = count('mine')
  const pendingMines = units.filter(u => u.kind === 'mine' && u.buildRemaining).length
  const fields = count('airfield')
  const baseMines = plan.mineTimes.length + 1
  const payback = defs.mine.seconds + defs.mine.cost / defs.mine.income
  const expandAt = (plan.mineTimes[plan.mineTimes.length - 1] || 0) + payback
  const leading = army.length >= enemies.filter(e => !e.building && !isBuilder(e) && e.p === target.p).length + 4
  const expand = leading || time >= expandAt || mines > baseMines
  const needAA = threats.some(airborne) || (plan.proactiveAir && enemyAir >= 2)
  let project
  if (!count('factory') && !fields) project = 'factory'
  else if (needAA && !count('aa')) project = 'aa'
  else if (!fields && (enemyAir || subs)) project = 'airfield'
  else if (threats.length && !count('turret')) project = 'turret'
  else if (!threats.length) {
    if (!mines || (mines < baseMines && time >= plan.mineTimes[mines - 1])) project = 'mine'
    else if (!fields && time >= plan.airAt) project = 'airfield'
    else if (!count('factory')) project = 'factory'
    else if (plan.preferHeavy && mines >= baseMines && count('factory') < 2) project = 'factory'
    else if (!count('port') && (enemyShips || subs) && time % 15 === 0 && response.gold >= defs.port.cost) project = 'port'
    else if (fields < plan.fields && mines >= baseMines) project = 'airfield'
    else if (expand && mines < plan.maxMines && pendingMines < 3) project = 'mine'
    else if (mines >= plan.maxMines && fields < plan.fields + 1) project = 'airfield'
    else if (time >= 60 && !count('turret')) project = 'turret'
  }
  gold = construction({ ...state, gold: response.gold }, orders, project, home, threats[0] || target, threats.length > 0)

  // 在本轮预算里扣除已下单的费用，避免多个工厂重复使用同一笔金币。
  function train(factory, kind) {
    if (gold < defs[kind].cost) return
    orders.push({ type: 'train', id: factory.id, kind })
    gold -= defs[kind].cost
  }
  if (gold > 0) {
    const idle = units.filter(u => u.building && !u.buildRemaining && !u.queue.length &&
      !orders.some(o => o.id === u.id))
    for (const port of idle.filter(u => u.kind === 'port')) {
      if (subs > strength(units, 'sub')) train(port, 'sub')
      else train(port, enemyShips > strength(units, 'destroyer') ? 'destroyer' : 'ship')
    }
    for (const field of idle.filter(u => u.kind === 'airfield')) {
      if (count('bombPlane') < Math.floor((count('heli') + count('bomber')) / 3)) train(field, 'bombPlane')
      else train(field, count('heli') <= count('bomber') ? 'heli' : 'bomber')
    }
    for (const factory of idle.filter(u => u.kind === 'factory')) {
      const heavy = plan.preferHeavy || count('heavy') < count('tank')
      if (count('aa') && strength(units, 'aaTank') < Math.min(3, Math.ceil(enemyAir / 4))) train(factory, 'aaTank')
      else if (strength(units, 'artillery') < Math.floor((count('tank') + count('heavy')) / 4) &&
          gold >= defs.artillery.cost) train(factory, 'artillery')
      else train(factory, heavy && gold >= defs.heavy.cost ? 'heavy' : 'tank')
    }
  }

  // 集结到指定数量再出发，每 30 秒检查前线是否需要增援。
  const reinforce = time > 0 && time % 30 === 0
  commandArmy(orders, state, army, home, target, threats, plan.radius, plan.wave, reinforce)
  return orders
}
` + shared

export const presets = {
  easy,
  medium:
    `// 中等 AI · 按计划扩张，陆空混编，遇袭回防。
const plan = {
  mineTimes: [8, 25, 46], // 开始为每座新金矿攒钱的时间（秒）
  airAt: 38, fields: 1,   // 建造空军工厂的时间和初期数量
  wave: 6, radius: 12,    // 集结数量和回防半径
  assessDefense: false,   // 评估目标防御
  proactiveAir: false, patrolLimit: 2, maxMines: 9,
  preferHeavy: false      // 有钱优先生产大坦克
}
` + coordinated,
  strong:
    `// 强力 AI · 提前扩张，评估目标防御，主动拦截空军。
const plan = {
  mineTimes: [0, 6, 12, 18, 25, 34], // 开始为每座新金矿攒钱的时间（秒）
  airAt: 21, fields: 2,   // 建造空军工厂的时间和初期数量
  wave: 4, radius: 18,    // 集结数量和回防半径
  assessDefense: true,    // 评估目标防御
  proactiveAir: true, patrolLimit: 5, maxMines: 20,
  preferHeavy: true       // 有钱优先生产大坦克
}
` + coordinated,
}

export function scriptFor(slot: Slot) {
  return slot.controller === 'custom' ? slot.code : presets[slot.controller]
}
