import type { Slot } from '../game/model'

// Each entry expands to the complete JavaScript source shown in the editor.
const shared = `
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

// 从基地附近向外搜索。生产建筑优先放在后方，防御建筑优先朝向敌人。
function findSite(state, kind, home, enemy) {
  const { width, height, defs, canBuild } = state
  const heading = Math.atan2(enemy.y - home.y, enemy.x - home.x)
  const angle = heading + (defs[kind].damage ? 0 : Math.PI)
  for (let r = 4; r <= Math.hypot(width, height); r++) {
    for (let i = 0; i < 16; i++) {
      const offset = (i % 2 ? 1 : -1) * Math.ceil(i / 2)
      const a = angle + offset * Math.PI / 8
      const x = Math.floor(home.x + Math.cos(a) * r) + 0.5
      const y = Math.floor(home.y + Math.sin(a) * r) + 0.5
      if (canBuild(kind, x, y)) return { type: 'build', kind, x, y }
    }
  }
}

// 集结进攻，附近能应战的部队优先回防。歼击机沿途护航。
function commandArmy(orders, defs, army, home, target, threats, radius, launch) {
  const attacks = new Map()
  const escorts = []
  for (const unit of army) {
    const type = defs[unit.kind].target
    const canHit = enemy => {
      const layer = defs[enemy.kind].layer
      return type === 'all' || type === layer || (type === 'surface' && layer !== 'air')
    }
    const local = distance(home, unit) <= radius + 5 && threats.find(canHit)
    if (!local && (!launch || unit.hasDestination)) continue
    const enemy = local || target
    if (!canHit(enemy)) {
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
  const home = units.find(u => u.kind === 'hq')
  if (!home) return []
  const nearest = (a, b) => distance(a, home) - distance(b, home)
  const target = enemies.filter(u => u.kind === 'hq').sort(nearest)[0]
  if (!target) return []
  const threats = enemies.filter(u => !u.building && distance(u, home) <= radius).sort(nearest)
  const army = units.filter(u => !u.building)
  const count = kind => units.filter(u => u.kind === kind).length
  const orders = []

  // 先保证有工厂，再扩建金矿和空军工厂。
  let project
  if (!count('factory') && !count('airfield')) project = 'factory'
  else if (threats.length && !count('turret')) project = 'turret'
  else if (!threats.length) {
    if (!count('mine') || (time >= 36 && count('mine') < 2)) project = 'mine'
    else if (time >= 100 && !count('airfield')) project = 'airfield'
    else if (!count('factory')) project = 'factory'
  }
  if (project && gold >= defs[project].cost) {
    const order = findSite(state, project, home, threats[0] || target)
    if (order) {
      orders.push(order)
      gold -= defs[project].cost
    }
    project = null
  }

  if (!project || threats.length) {
    for (const [factory, kind] of [['airfield', 'heli'], ['factory', 'tank']]) {
      const site = units.find(u => u.kind === factory && !u.queue.length)
      if (site && gold >= defs[kind].cost) {
        orders.push({ type: 'train', id: site.id, kind })
        gold -= defs[kind].cost
      }
    }
  }
  const launch = army.length >= wave || time >= 25
  commandArmy(orders, defs, army, home, target, threats, radius, launch)
  return orders
}
` + shared

const coordinated =
  `
function onTick(state) {
  let { units, enemies, time, gold, defs } = state
  const home = units.find(u => u.kind === 'hq')
  if (!home) return []
  const army = units.filter(u => !u.building)
  const count = kind => units.filter(u => u.kind === kind).length
  const orders = []

  // 目标评分越低越优先。可根据守军数量和基地剩余生命值调整。
  let target, best = Infinity
  for (const hq of enemies.filter(e => e.kind === 'hq')) {
    let score = distance(home, hq)
    if (plan.assessDefense) {
      const guards = enemies.filter(e =>
        e.p === hq.p && defs[e.kind].damage && distance(e, hq) < 14)
      score += 3 * guards.length + 60 * hq.hp / defs.hq.hp
    }
    if (score < best) {
      best = score
      target = hq
    }
  }
  if (!target) return []
  const threats = enemies
    .filter(e => !e.building && distance(e, home) <= plan.radius)
    .sort((a, b) => distance(a, home) - distance(b, home))
  const airborne = e => defs[e.kind].layer === 'air'
  const enemyAir = enemies.filter(e =>
    airborne(e) && (e.p === target.p || threats.includes(e))).length

  // 遇袭先补防御。己方比目标多 4 支部队时，启动下一轮扩张。
  const mines = count('mine')
  const fields = count('airfield')
  const baseMines = plan.mineTimes.length + 1
  const leading = army.length >= enemies.filter(e => !e.building && e.p === target.p).length + 4
  const needAA = threats.some(airborne) || (plan.intercept && enemyAir >= 2)
  let project
  if (!count('factory') && !fields) project = 'factory'
  else if (needAA && !count('aa')) project = 'aa'
  else if (threats.length && !count('turret')) project = 'turret'
  else if (!threats.length) {
    if (!mines || (mines < baseMines && time >= plan.mineTimes[mines - 1])) project = 'mine'
    else if (!fields && time >= plan.airAt) project = 'airfield'
    else if (!count('factory')) project = 'factory'
    else if (fields < plan.fields && mines >= baseMines) project = 'airfield'
    else if ((leading || mines > baseMines) && mines < baseMines + 9) project = 'mine'
    else if (mines >= baseMines + 9 && fields < plan.fields + 3) project = 'airfield'
    else if (time >= 60 && !count('turret')) project = 'turret'
  }
  if (project && gold >= defs[project].cost) {
    const order = findSite(state, project, home, threats[0] || target)
    if (order) {
      orders.push(order)
      gold -= defs[project].cost
    }
    project = null
  }

  // 在本轮预算里扣除已下单的费用，避免多个工厂重复使用同一笔金币。
  function train(factory, kind) {
    if (gold < defs[kind].cost) return
    orders.push({ type: 'train', id: factory.id, kind })
    gold -= defs[kind].cost
  }
  if (!project || (threats.length && project !== 'aa')) {
    let jets = count('jet') + units.filter(u => u.queue.includes('jet')).length
    for (const field of units.filter(u => u.kind === 'airfield' && !u.queue.length)) {
      if (plan.intercept && jets < Math.min(5, Math.ceil(enemyAir / 2))) {
        train(field, 'jet')
        jets++
      } else if (count('heli') < Math.min(5, enemyAir) || count('heli') <= count('bomber')) {
        train(field, 'heli')
      } else train(field, 'bomber')
    }
    for (const factory of units.filter(u => u.kind === 'factory' && !u.queue.length)) {
      const heavy = plan.preferHeavy || count('heavy') < count('tank')
      train(factory, heavy && gold >= defs.heavy.cost ? 'heavy' : 'tank')
    }
  }

  // 集结到指定数量再出发，每 30 秒派出剩余增援。
  const ready = army.filter(u => !u.hasDestination)
  const launch = ready.length >= plan.wave || (time > 0 && time % 30 === 0)
  commandArmy(orders, defs, army, home, target, threats, plan.radius, launch)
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
  wave: 5, radius: 12,    // 集结数量和回防半径
  assessDefense: false,   // 评估目标防御
  intercept: false,       // 主动防空并生产歼击机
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
  intercept: true,        // 主动防空并生产歼击机
  preferHeavy: true       // 有钱优先生产大坦克
}
` + coordinated,
}

export function scriptFor(slot: Slot) {
  return slot.controller === 'custom' ? slot.code : presets[slot.controller]
}
