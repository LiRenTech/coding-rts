import { defs, type Kind } from './catalog'

export const STARTING_GOLD = 480
export const STARTING_TANK_OFFSETS = [-1.5, 0.5, 2.5] as const
export const TICKS_PER_SECOND = 10
export const TICK_MS = 1000 / TICKS_PER_SECOND
export const QUEUE_LIMIT = 15
export const CAP = 65
export const HQ_PROTECTION_RADIUS = defs.hq.range
export const BUILD_RANGE = 6

// The production preview and the simulation use the same population and cost limits.
export function trainableCount(kind: Kind, slots: number, gold: number, populationLeft: number) {
  return Math.max(0, Math.min(slots, Math.floor(gold / defs[kind].cost), populationLeft))
}
