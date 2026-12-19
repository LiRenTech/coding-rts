import { building, buildingHalfSize, canAttack } from '../game/catalog'
import {
  areEnemies,
  distance,
  inside,
  type Config,
  type Entity,
  type Point,
  type Order,
} from '../game/model'

import type { Frame } from '../render/frame'

export function pick(
  entities: Entity[],
  config: Config,
  size: number,
  pos: Point,
  attackers?: Entity[],
) {
  if (!inside(pos.x, pos.y)) return
  let best = Infinity,
    hit: Entity | undefined
  for (const u of entities) {
    const half = buildingHalfSize(u.kind)
    const delta = half ? Math.max(Math.abs(pos.x - u.x), Math.abs(pos.y - u.y)) : distance(pos, u)
    const d = delta / Math.max(half || 1.05, 5 / size)
    if (d >= 1) continue
    const attackable =
      attackers && areEnemies(config, 0, u.p) && attackers.some((unit) => canAttack(unit.kind, u.kind))
    const score = d - (attackable ? 2 : 0) - (u.kind === 'bombPlane' && d < 0.8 ? 1 : 0)
    if (score < best) {
      best = score
      hit = u
    }
  }
  return hit
}

export function commandAt(
  { state, config, selected, builders }: Pick<Frame, 'state' | 'config' | 'selected' | 'builders'>,
  repairTower: Entity | undefined,
  pos: Point,
  advance: boolean,
  size: number,
): Order | undefined {
  if (!inside(pos.x, pos.y) || !selected.length) return
  if (repairTower)
    return {
      type: 'repair',
      id: repairTower.id,
      target: pick(state.entities, config, size, pos)?.id ?? null,
    }
  const selection = new Set(selected)
  const units = state.entities.filter((u) => u.p === 0 && !building(u.kind) && selection.has(u.id))
  if (!units.length) return
  const ids = units.map((u) => u.id)

  const hit = pick(state.entities, config, size, pos, units)
  if (hit && areEnemies(config, 0, hit.p)) return { type: 'attack', ids, target: hit.id }
  if (hit && hit.p === 0 && hit.buildRemaining && builders.length)
    return { type: 'assist', ids: builders.map((u) => u.id), target: hit.id }
  return { type: advance ? 'advance' : 'move', ids, ...pos }
}
