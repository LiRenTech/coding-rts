import { building, defs, isBuilder, structures } from './catalog'
import {
  BUILD_RANGE,
  CAP,
  Tile,
  HQ_PROTECTION_RADIUS,
  cell,
  distance,
  idx,
  inside,
  isEnemyHQ,
  type Config,
  type Entity,
  type Order,
  type Point,
  type State,
  type Terrain,
} from './model'
import { pathsFor } from './pathfinding'

type BuildContext = { map: Terrain; state: State; config: Config }
type ConstructionOrder = Extract<Order, { type: 'build' | 'assist' }>

// All callers (including the map preview and QuickJS) check the same snapped site.
// A repeated order on an existing site only assigns labor, even at zero gold.
export function planBuild({ map, state, config }: BuildContext, p: number, cmd: ConstructionOrder) {
  let pos: Point
  let existing: Entity | undefined
  if (cmd.type === 'assist') {
    existing = state.entities.find(
      (e) => e.id === cmd.target && e.p === p && e.hp > 0 && e.buildRemaining > 0,
    )
    if (!existing) return '请选择己方未完工的建筑'
    pos = existing
  } else {
    if (!structures.includes(cmd.kind)) return '无效的建筑'
    if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y) || !inside(cmd.x, cmd.y))
      return '超出地图边界'
    const centre = idx(cmd.x, cmd.y)
    pos = cell(centre)
    existing = state.entities.find(
      (e) =>
        e.p === p && e.kind === cmd.kind && e.hp > 0 && e.buildRemaining > 0 && idx(e.x, e.y) === centre,
    )
    if (!existing) {
      if (
        state.entities.some((e) => isEnemyHQ(config, p, e) && distance(e, pos) <= HQ_PROTECTION_RADIUS)
      )
        return '敌方大本营保护区内禁止建造'
      const water = cmd.kind === 'port'
      if (map.tiles[centre] !== (water ? Tile.Water : Tile.Land))
        return water ? '海军工厂需要建在水面' : '只能在平地建造'
      if (
        state.entities.some(
          (e) =>
            building(e.kind) && distance(e, pos) < (e.kind === 'hq' || cmd.kind === 'hq' ? 3.2 : 2.6),
        )
      )
        return '距离其他建筑太近'
      if (state.players[p].gold < defs[cmd.kind].cost) return '金币不足'
    }
  }
  const ids = new Set('id' in cmd ? [cmd.id] : Array.isArray(cmd.ids) ? cmd.ids.slice(0, CAP) : [])
  const builders = state.entities.filter(
    (e) => ids.has(e.id) && e.p === p && e.hp > 0 && isBuilder(e.kind),
  )
  if (!builders.length) return '请先选中己方建造者或建造船'
  const paths = pathsFor(map)
  const assignments = builders.flatMap((worker) => {
    const dest = paths.withinRange(defs[worker.kind].layer, worker, pos, BUILD_RANGE)
    return dest === null ? [] : [{ worker, dest }]
  })
  if (!assignments.length) return '建造单位无法到达施工范围'
  return { pos, existing, assignments }
}
