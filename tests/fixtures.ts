import { Engine } from '../src/game/engine'
import { createScenario } from '../src/game/scenario'
import type { Config, Entity, Controller } from '../src/game/model'

// Both initial and late additions use the same ID allocator and task registration as live play.
export class TestEngine extends Engine {
  constructor(config: Config, entities?: Entity[]) {
    const scene = createScenario(config.seed, config.slots.length)
    if (entities) scene.state.entities = entities
    super(config, scene)
  }
  include(...entities: Entity[]) {
    for (const entity of entities) {
      if (this.sim.tasks.has(entity.id)) throw new Error('Duplicate fixture ID ' + entity.id)
      this.sim.insert(entity)
    }
  }
  addWorker(x: number, y: number, kind: 'builder' | 'builderShip' = 'builder') {
    return this.sim.add(0, kind, { x, y })
  }
}

export const gameConfig = (n = 4, seed = 427681, teams = n): Config => ({
  seed,
  watch: true,
  slots: Array.from({ length: n }, (_, p) => ({
    controller: (['medium', 'strong', 'easy'] as Controller[])[p % 3],
    name: '',
    color: p,
    team: p % teams,
    code: '',
  })),
})

export const game = (n = 4, seed = 427681, teams = n) => new TestEngine(gameConfig(n, seed, teams))

export const builder = (e: Engine, p = 0) =>
  e.state.entities.find((u) => u.p === p && u.kind === 'builder')!

export function advanceTicks(engine: Engine, ticks: number) {
  for (let tick = 0; tick < ticks; tick++) engine.step()
}
