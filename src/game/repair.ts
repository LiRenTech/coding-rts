import { defs } from './catalog'
import { areEnemies, distance, type Config, type Entity, type Order } from './model'
import { TICKS_PER_SECOND } from './rules'
import type { Simulation } from './simulation'
import { buildStep } from './buildQueue'

export function repairError(tower: Entity, target: Entity) {
  if (tower === target) return '维修塔楼不能维修自身'
  if (target.hp <= 0 || (!target.buildRemaining && target.hp >= defs[target.kind].hp))
    return '请选择受损的建筑、部队或工地'
  if (distance(tower, target) > defs.repairTower.range) return '目标超出维修范围'
}

export function autoRepairTarget(
  tower: Entity,
  entities: Entity[],
  config: Config,
  working: Set<Entity>,
) {
  let best: Entity | undefined
  let lowest = 1
  for (const target of entities) {
    if (areEnemies(config, tower.p, target.p) || repairError(tower, target)) continue
    if (target.buildRemaining) {
      if (working.has(target)) return target
      continue
    }
    const health = target.hp / defs[target.kind].hp
    if (health < lowest) {
      best = target
      lowest = health
    }
  }
  return best
}

export function issueRepairOrder(sim: Simulation, p: number, cmd: Extract<Order, { type: 'repair' }>) {
  const st = sim.state
  const ids = new Set('id' in cmd ? [cmd.id] : Array.isArray(cmd.ids) ? cmd.ids : [])
  const target = cmd.target === null ? undefined : sim.byId(cmd.target)
  if (cmd.target !== null && !target) return sim.warn(p, '维修目标不存在')
  for (const tower of st.entities) {
    if (tower.p !== p || tower.kind !== 'repairTower' || tower.hp <= 0 || !ids.has(tower.id)) continue
    if (tower.buildRemaining) {
      sim.warn(p, '维修塔楼尚未完工')
      continue
    }
    const task = sim.tasks.get(tower.id)!
    if (!target) {
      task.repair = undefined
      continue
    }
    const error = repairError(tower, target)
    if (error) sim.warn(p, error)
    else
      task.repair = {
        target,
        manual: true,
        active: task.repair?.target === target && task.repair.active,
      }
  }
}

export function support(sim: Simulation, tower: Entity, working: Set<Entity>) {
  const task = sim.tasks.get(tower.id)!
  const current = task.repair
  if (
    !current ||
    repairError(tower, current.target) ||
    (!current.manual && current.target.buildRemaining && !working.has(current.target))
  ) {
    const target = autoRepairTarget(tower, sim.state.entities, sim.config, working)
    task.repair = target && { target, manual: false, active: true }
  }
  if (!task.repair) return
  const { target } = task.repair
  task.repair.active = !target.buildRemaining || working.has(target)
  if (!task.repair.active) return
  if (target.buildRemaining) buildStep(sim, target)
  else
    target.hp = Math.min(
      defs[target.kind].hp,
      target.hp + defs.repairTower.repairPerSecond / TICKS_PER_SECOND,
    )
}
