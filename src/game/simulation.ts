import { type Paths, pathsFor, type Route } from './pathfinding'
import { createEntity, type createScenario } from './scenario'
import type { Kind } from './catalog'
import {
  areEnemies,
  type Blueprint,
  type Point,
  type State,
  type Config,
  type Entity,
  type Terrain,
} from './model'

export type SquadOrder = Point & { routes: Map<number, Route> }
export type Task = {
  site?: Entity
  repair?: { target: Entity; manual: boolean; active: boolean }
  pending?: number[]
  dest?: number
  via?: number
  squad?: SquadOrder
  target?: number
  moving?: boolean
  next?: Point
  station?: { target: number; pos?: Point }
  reload: number
  focus?: number
  sequence?: number
}
export const point = (e: Point) => ({ x: e.x, y: e.y })

// Mutable state shared by the simulation systems. Tasks and path caches stay in the worker.
export class Simulation {
  readonly paths: Paths
  readonly tasks = new Map<number, Task>()
  readonly plans = new Map<number, Blueprint>()
  readonly map: Terrain
  readonly state: State
  private serial = 0
  private effectId = 0
  private noticeUntil = 0

  constructor(
    readonly config: Config,
    scene: ReturnType<typeof createScenario>,
  ) {
    this.map = scene.map
    this.state = scene.state
    this.paths = pathsFor(this.map)
    for (const e of this.state.entities) this.register(e)
  }
  private register(e: Entity) {
    this.serial = Math.max(this.serial, e.id)
    this.tasks.set(e.id, { reload: 0 })
  }
  nextId() {
    return ++this.serial
  }
  nextEffectId() {
    return ++this.effectId
  }
  clearExpiredNotice() {
    if (this.state.tick > this.noticeUntil) this.state.notice = ''
  }
  add(p: number, kind: Kind, pos: Point, id = this.nextId()) {
    return this.insert(createEntity(id, p, kind, pos))
  }
  insert(e: Entity) {
    this.register(e)
    this.state.entities.push(e)
    return e
  }
  effect(type: 'buildStart' | 'construction' | 'boom' | 'ready', e: Entity) {
    this.state.fx.push({
      id: this.nextEffectId(),
      ...(type === 'boom' ? { type, kind: e.kind, aim: e.aim, eliminated: e.hp > 0 } : { type }),
      source: e.id,
      p: e.p,
      tick: this.state.tick,
      ...point(e),
    })
  }
  isEnemy(p: number, q: number) {
    return areEnemies(this.config, p, q)
  }
  byId(id: number) {
    return this.state.entities.find((e) => e.id === id)
  }
  warn(p: number, message: string) {
    if (p === 0 && !this.config.watch) {
      this.state.notice = message
      this.noticeUntil = this.state.tick + 23
    }
  }
}
