import { building, buildingHalfSize, defs, isBuilder, structures } from './catalog'
import {
  BUILD_RANGE,
  CAP,
  H,
  W,
  clamp,
  type Blueprint,
  Tile,
  HQ_PROTECTION_RADIUS,
  buildingCenter,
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
export function planBuild(
  { map, state, config }: BuildContext,
  p: number,
  cmd: ConstructionOrder,
  planning = false,
) {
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
    pos = buildingCenter(cmd.kind, cmd)
    const half = buildingHalfSize(cmd.kind)
    existing = state.entities.find(
      (e) =>
        e.p === p &&
        e.kind === cmd.kind &&
        e.hp > 0 &&
        e.buildRemaining > 0 &&
        e.x === pos.x &&
        e.y === pos.y,
    )
    if (!existing) {
      if (
        state.entities.some((e) => isEnemyHQ(config, p, e) && distance(e, pos) <= HQ_PROTECTION_RADIUS)
      )
        return '敌方大本营保护区内禁止建造'
      const water = cmd.kind === 'port'
      // Odd buildings have one central tile. A tower straddles four.
      for (let y = Math.ceil(pos.y) - 1; y <= Math.floor(pos.y); y++)
        for (let x = Math.ceil(pos.x) - 1; x <= Math.floor(pos.x); x++) {
          if (!inside(x, y)) return '超出地图边界'
          if (map.tiles[idx(x, y)] !== (water ? Tile.Water : Tile.Land))
            return water ? '海军工厂需要建在水面' : '只能在平地建造'
        }
      for (const e of state.entities) {
        if (!building(e.kind)) continue
        const gap = half + buildingHalfSize(e.kind)
        if (Math.abs(e.x - pos.x) < gap && Math.abs(e.y - pos.y) < gap) return '距离其他建筑太近'
      }
      if (!planning && state.players[p].gold < defs[cmd.kind].cost) return '金币不足'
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

export type BuildOrder = Extract<Order, { type: 'build' }>
export type Placement = { pos: Point } & (
  { error: string } | { plan: Exclude<ReturnType<typeof planBuild>, string>; reserved?: Blueprint }
)

// Step a full footprint on the dominant axis, so even a one-event drag
// produces a gapless, non-overlapping row in the direction of the gesture.
export function buildingRow(cmd: BuildOrder): Point[] {
  if (!structures.includes(cmd.kind) || !inside(cmd.x, cmd.y)) return []
  const start = buildingCenter(cmd.kind, cmd)
  if (!cmd.end) return [start]
  if (!Number.isFinite(cmd.end.x) || !Number.isFinite(cmd.end.y)) return []
  const end = buildingCenter(cmd.kind, {
    x: clamp(cmd.end.x, 0, W - 0.01),
    y: clamp(cmd.end.y, 0, H - 0.01),
  })
  const dx = end.x - start.x,
    dy = end.y - start.y
  const span = Math.max(Math.abs(dx), Math.abs(dy))
  const side = 2 * buildingHalfSize(cmd.kind)
  const points = [start]
  for (let d = side; d <= span; d += side) {
    points.push({
      x: start.x + Math.round((dx * d) / span),
      y: start.y + Math.round((dy * d) / span),
    })
  }
  return points
}

// Share the exact same validation for the hover preview, release and worker.
// A blueprint reserves space against other plans, never against enemy builds.
export function planRow(context: BuildContext, cmd: BuildOrder, reserved: Blueprint[]): Placement[] {
  return buildingRow(cmd).map((pos) => {
    const half = buildingHalfSize(cmd.kind)
    const plan = planBuild(context, 0, { ...cmd, ...pos }, true)
    if (typeof plan === 'string') return { pos, error: plan }
    if (plan.existing) return { pos, plan }
    const overlap = reserved.find((site) => {
      const gap = half + buildingHalfSize(site.kind)
      return Math.abs(site.x - pos.x) < gap && Math.abs(site.y - pos.y) < gap
    })
    if (overlap && (overlap.kind !== cmd.kind || overlap.x !== pos.x || overlap.y !== pos.y))
      return { pos, error: '与已规划的建筑重叠' }
    return { pos, plan, reserved: overlap }
  })
}
