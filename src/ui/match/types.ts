import type { Kind } from '../../game/catalog'
import type { Config, Entity, Snapshot, Order, Point } from '../../game/model'
import type { PlayerStats } from '../playerStats'

export interface MatchProps {
  hasWater: boolean
  config: Config
  state: Snapshot
  rows: PlayerStats[]
  units: Entity[]
  send: (o: Order) => void
  select: (ids: number[]) => void
  focus: (p: Point) => void
  build?: Kind
  place: (k?: Kind) => void
  exit: () => void
}
