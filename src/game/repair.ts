import { defs } from './catalog'
import { areEnemies, distance, type Config, type Entity } from './model'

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
