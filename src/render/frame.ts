import type { Kind } from '../game/catalog'
import type { Terrain, Point, Snapshot, Entity, Config } from '../game/model'

export type Frame = {
  state: Snapshot
  map: Terrain
  config: Config
  live: boolean
  selected: number[]
  builders: Entity[]
  build?: Kind
  speed: number
}

export type Ring = (pt: Point, r: number, color: string, ratio?: number, fill?: string) => void
