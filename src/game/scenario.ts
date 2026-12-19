import { STARTING_GOLD, STARTING_TANK_OFFSETS } from './rules'
import { generate } from './map'
import { building, defs, type Kind } from './catalog'
import { W, H, type Entity, type Point, type State } from './model'

export function createEntity(id: number, p: number, kind: Kind, pos: Point): Entity {
  return {
    id,
    p,
    kind,
    x: pos.x,
    y: pos.y,
    hp: defs[kind].hp,
    angle: pos.x < W / 2 ? 0 : Math.PI,
    aim: building(kind) ? -Math.PI / 2 : pos.x < W / 2 ? 0 : Math.PI,
    buildRemaining: 0,
    queue: [],
    work: 0,
  }
}

// The lobby preview and the simulation start from the same deterministic scene.
export function createScenario(seed: number, playerCount: number) {
  const map = generate(seed, playerCount)
  const state: State = {
    tick: 0,
    entities: [],
    clearedSites: [],
    projectiles: [],
    fx: [],
    winner: null,
    notice: '',
    players: map.starts.map(() => ({ gold: STARTING_GOLD, kills: 0, alive: true })),
  }
  const add = (p: number, kind: Kind, pos: Point) => {
    state.entities.push(createEntity(state.entities.length + 1, p, kind, pos))
  }
  map.starts.forEach(({ x, y }, p) => {
    const sign = x < W / 2 ? 1 : -1,
      side = y < H / 2 ? 1 : -1
    add(p, 'hq', { x, y })
    // Starting buildings share tile edges with the HQ, just like new sites.
    add(p, 'factory', { x: x + (sign * (defs.hq.footprint + defs.factory.footprint)) / 2, y })
    add(p, 'mine', { x: x - (sign * (defs.hq.footprint + defs.mine.footprint)) / 2, y: y + side })
    for (const dx of STARTING_TANK_OFFSETS)
      add(p, 'tank', { x: x + dx * sign, y: y + (3.2 - Math.abs(dx) * 0.14) })
    add(p, 'builder', { x, y: y - 4 })
  })
  return { map, state }
}
