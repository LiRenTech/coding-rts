import { neighbors } from './pathfinding'
import { defs, building, production, type Kind } from './catalog'
import { H, W, idx, cell, distance, canEnter, type Entity, type Order } from './model'
import { CAP, TICKS_PER_SECOND, QUEUE_LIMIT, trainableCount } from './rules'
import type { Simulation } from './simulation'

type TrainOrder = Extract<Order, { type: 'train' }>

// Preview and execution use the same allocation, but each uses its own current balance.
export function planProduction(
  kind: Kind,
  factories: readonly Entity[],
  requested: number,
  gold: number,
  populationLeft: number,
) {
  const assignments: { factory: Entity; count: number }[] = []
  let total = 0,
    warning = ''
  const cost = defs[kind].cost
  const eligible = factories
    .filter((f) => !f.buildRemaining && production[f.kind]?.includes(kind))
    .sort((a, b) => a.queue.length - b.queue.length)
  for (const factory of eligible) {
    const slots = Math.min(requested, QUEUE_LIMIT - factory.queue.length)
    if (slots <= 0) {
      if (!total) warning = '生产队列已满'
      break
    }
    const count = trainableCount(kind, slots, gold, populationLeft)
    if (count <= 0) {
      warning = gold < cost ? '金币不足' : '已达到单位上限'
      break
    }
    assignments.push({ factory, count })
    gold -= cost * count
    total += count
    populationLeft -= count
  }
  return { assignments, total, price: cost * total, warning }
}

export function train(sim: Simulation, p: number, cmd: TrainOrder) {
  const st = sim.state,
    player = st.players[p]
  const requested = 'id' in cmd && cmd.count !== undefined ? cmd.count : 1
  if (!Number.isSafeInteger(requested) || requested <= 0) return
  if (typeof cmd.kind !== 'string' || !Object.hasOwn(defs, cmd.kind)) return
  const ids = new Set('id' in cmd ? [cmd.id] : Array.isArray(cmd.ids) ? cmd.ids : [])

  const factories = st.entities.filter((e) => e.p === p && ids.has(e.id))
  if (!factories.length) return
  const used = st.entities.reduce(
    (n, e) => n + (e.p === p ? (building(e.kind) ? e.queue.length : 1) : 0),
    0,
  )

  const { assignments, price, warning } = planProduction(
    cmd.kind,
    factories,
    requested,
    player.gold,
    CAP - used,
  )
  player.gold -= price
  for (const { factory, count } of assignments)
    for (let i = 0; i < count; i++) factory.queue.push(cmd.kind)
  if (warning) sim.warn(p, warning)
}

export function produce(sim: Simulation, e: Entity) {
  const kind = e.queue[0]
  if (!kind || ++e.work < defs[kind].seconds * TICKS_PER_SECOND) return
  const layer = defs[kind].layer,
    start = idx(e.x, e.y)
  const options = neighbors(start)
    // A ship leaving a port cannot jump a strip of land into a separate pond.
    .filter((i) => layer !== 'sea' || canEnter(layer, sim.map.tiles[i]))
    .flatMap((i) => neighbors(i))
    .filter((i) => canEnter(layer, sim.map.tiles[i]))
  let chosen = cell(start),
    best = -Infinity
  for (const i of options) {
    const pos = cell(i)
    let weight = -distance(pos, { x: W / 2, y: H / 2 }) * 0.05
    for (const u of sim.state.entities) {
      if (distance(u, pos) < (building(u.kind) ? 1.95 : 1.1)) weight -= 2
    }
    if (weight > best) {
      best = weight
      chosen = pos
    }
  }
  sim.effect('ready', sim.add(e.p, kind, chosen))
  e.work = 0
  e.queue.shift()
}
