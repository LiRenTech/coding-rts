import { building, buildingHalfSize, defs, type Kind, type Layer } from './catalog'

export const TICKS_PER_SECOND = 10
export const TICK_MS = 1000 / TICKS_PER_SECOND
export const QUEUE_LIMIT = 15
export const CAP = 65
export const HQ_PROTECTION_RADIUS = defs.hq.range
export const BUILD_RANGE = 6
export const W = 224,
  H = 168
export const colors = [
  '#69a9e2',
  '#e67b72',
  '#e3b65c',
  '#b398e4',
  '#62c8ae',
  '#e093b7',
  '#e49260',
  '#97c866',
  '#62cfe2',
  '#e9d77c',
  '#e9eff5',
  '#d47dda',
  // Fixed rows of twelve swatches. Saved settings refer to their positions.
  ...[
    'ffbaba ffd1a8 fff0a6 dcfba5 aff6b8 a1f5da a2f0ff a8d6ff b9baff d4afff f6baff ffafd1',
    'ff8989 ffad72 ffe571 c7f66e 7fee92 71f5c8 74eaff 7ebfff 989dff ba85ff e888ff ff82b0',
    'ff5353 ff8b37 ffd733 b1ed36 50e86a 34e9af 38dfff 429eff 7782ff a861ff e450ff ff5197',
    'f63542 f76b20 f4bf18 8cde18 20cb49 00ce92 00cde7 1886ee 606dfa 953cf4 d92ddf f62d74',
    'ed7465 ef9e64 ebbf64 c2d65e 7fd863 53d5a2 53c9cc 68a6ed 9091ea b375ed e07dd6 e77496',
    'dc5946 dd8043 d49c35 a1b642 57b843 34ae7c 36b1bb 468fdc 797ed7 a259d7 c756bd dc507e',
    'e7a49c e9ba94 e1cb92 c2d594 9ad193 8bd2b6 8dcdd4 96bce2 aaafe1 bca2dd dba3d4 e4a1b9',
    'ffffff e1e9f1 c3cedb a3b4c7 879bb5 f8e8d5 e0c9aa c6ab8a b69376 e4dce8 c9bcd7 a89cb6',
  ].flatMap((row) => row.split(' ').map((hex) => '#' + hex)),
]
export const teams = 'ABCDEFGHIJKL'
export const MAX_PLAYERS = teams.length
export const playerName = (slot: Slot, p: number) => slot.name.trim() || 'P' + (p + 1)
export const controllers = {
  easy: '简单 AI',
  medium: '中等 AI',
  strong: '强力 AI',
  custom: '自编 AI',
}
export type Controller = keyof typeof controllers
export type Slot = { name: string; color: number; team: number; controller: Controller; code: string }
export type Config = { seed: number; slots: Slot[]; watch: boolean }
export type Point = { x: number; y: number }
export enum Tile {
  Land,
  Water,
  Rock,
  Bridge,
  Lava,
}
export type Terrain = {
  tiles: Uint8Array
  starts: Point[]
  seed: number
  seaLane: number
  // Direction of travel (1 or W) for each deck cell, including dry landings.
  bridgeAxis: Map<number, number>
}
export const idx = (x: number, y: number) => Math.floor(y) * W + Math.floor(x)
export const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H
export const cell = (i: number): Point => ({ x: (i % W) + 0.5, y: Math.floor(i / W) + 0.5 })
// Snap the top-left corner to grid lines. Odd widths centre on a tile,
// even widths on an intersection. Snapping a second time is a no-op.
export function buildingCenter(kind: Kind, pos: Point): Point {
  const half = buildingHalfSize(kind)
  return { x: Math.round(pos.x - half) + half, y: Math.round(pos.y - half) + half }
}
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(x, b))
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export type Entity = Point & {
  id: number
  p: number
  kind: Kind
  hp: number
  angle: number
  aim: number
  buildRemaining: number
  queue: Kind[]
  work: number
}
// The production preview and the simulation use the same population and cost limits.
export function trainableCount(kind: Kind, slots: number, gold: number, populationLeft: number) {
  return Math.max(0, Math.min(slots, Math.floor(gold / defs[kind].cost), populationLeft))
}

export function buildProgress(entity: Entity) {
  const total = defs[entity.kind].seconds * TICKS_PER_SECOND
  return entity.buildRemaining ? (total - entity.buildRemaining) / total : 1
}

export const areEnemies = (config: Config, p: number, q: number) =>
  config.slots[p].team !== config.slots[q].team

export const isEnemyHQ = (config: Config, p: number, e: Entity) =>
  e.kind === 'hq' && !e.buildRemaining && e.hp > 0 && areEnemies(config, p, e.p)

export const canSeeIndicators = (config: Config, owner: number) => config.watch || owner === 0

export function visibleTowerRange(config: Config, e: Entity) {
  if (!canSeeIndicators(config, e.p) || !building(e.kind) || e.buildRemaining) return
  const { range } = defs[e.kind]
  if (range > 0) return range
}

export type Player = { gold: number; alive: boolean; kills: number; error?: string }
export type Attacker = {
  [K in Kind]: (typeof defs)[K]['damage'] extends 0 ? never : K
}[Kind]

export type Projectile = Point & {
  id: number
  kind: Attacker
  p: number
  target: number
  air: boolean
  damage: number
  start: Point
  dest: Point
  tick: number
}
export type Hit = { id: number; amount: number }
export type Effect = Point & {
  id: number
  p: number
  tick: number
} & (
    | { type: 'shot'; source: number; kind: Attacker; angle: number; sequence: number }
    | { type: 'impact'; projectile: Projectile; hits: Hit[] }
    | { type: 'boom'; source: number; kind: Kind; aim: number; eliminated: boolean }
    | { type: 'buildStart' | 'construction' | 'ready'; source: number }
  )
export type State = {
  tick: number
  players: Player[]
  entities: Entity[]
  // Keep cleared footprints after destruction, including upgrades to a larger HQ.
  clearedSites: { site: number; kind: Kind }[]
  projectiles: Projectile[]
  fx: Effect[]
  winner: number | null
  notice: string
}
export type RepairGoal = { type: 'repair'; target: number; manual: boolean; active: boolean }
export type Goal =
  { type: 'move'; dest: number } | { type: 'attack' | 'build'; target: number } | RepairGoal
// Planned buildings are visible only to the manual player. They do not exist
// in the simulation until funded. Their IDs stay stable when work starts.
export type Blueprint = Point & { id: number; kind: Kind }
export type Snapshot = State & {
  goals: Partial<Record<number, Goal>>
  plans: Blueprint[]
  buildQueues: Partial<Record<number, number[]>>
}

type Selection = { id: number } | { ids: number[] }
export type Order =
  | (Selection & Point & { type: 'build'; kind: Kind; end?: Point })
  | { type: 'cancelBuild'; ids: number[]; target: number }
  | { type: 'assist'; ids: number[]; target: number }
  | (Selection & { type: 'repair'; target: number | null })
  | ({ type: 'train'; kind: Kind } & ({ id: number; count?: number } | { ids: number[] }))
  | { type: 'attack'; ids: number[]; target: number }
  | { type: 'move' | 'advance'; ids: number[]; x: number; y: number }
  | { type: 'stop'; ids: number[] }
export function canEnter(layer: Layer, tile: number) {
  if (layer === 'air') return tile !== Tile.Rock
  if (layer === 'sea') return tile === Tile.Water || tile === Tile.Bridge
  return tile === Tile.Land || tile === Tile.Bridge
}
