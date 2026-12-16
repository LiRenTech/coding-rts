import { building, defs, isBuilder, production } from '../game/catalog'
import type { Entity, State } from '../game/model'

export const HQ_STRENGTH = 400

export interface PlayerStats {
  base?: Entity
  army: number[]
  combat: number[]
  builders: Entity[]
  income: number
  pending: number
  strength: number
  share: number
}

export function summarizePlayers(state: State) {
  const rows = state.players.map<PlayerStats>(() => ({
    army: [],
    combat: [],
    builders: [],
    income: 0,
    pending: 0,
    strength: 0,
    share: 0,
  }))
  for (const unit of state.entities) {
    if (!state.players[unit.p].alive || unit.hp <= 0) continue
    const row = rows[unit.p]
    if (production[unit.kind] && (!row.base || (unit.kind === 'hq' && row.base.kind !== 'hq')))
      row.base = unit
    if (!building(unit.kind)) {
      row.army.push(unit.id)
      if (isBuilder(unit.kind)) row.builders.push(unit)
      else row.combat.push(unit.id)
    }
    row.pending += unit.queue.length
    if (unit.buildRemaining) continue

    const def = defs[unit.kind]
    row.income += def.income
    const value =
      unit.kind === 'hq' ? HQ_STRENGTH : def.damage || !building(unit.kind) ? def.cost : def.cost / 2
    row.strength += value * (unit.hp / def.hp)
  }
  const total = rows.reduce((sum, row) => sum + row.strength, 0)
  if (total) {
    for (const row of rows) row.share = (row.strength / total) * 100
  }
  return rows
}
