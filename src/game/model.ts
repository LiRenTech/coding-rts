import { building, defs, structures, type Kind, type Layer } from './catalog'

export const TICKS_PER_SECOND = 10
export const TICK_MS = 1000 / TICKS_PER_SECOND
export const QUEUE_LIMIT = 15
export const CAP = 65
export const HQ_PROTECTION_RADIUS = 16
export const W = 224,
  H = 168
export const colors = [
  '#52acff',
  '#ff6763',
  '#f9be45',
  '#bb8aff',
  '#45e0bd',
  '#f88ac2',
  '#ff8d4d',
  '#95d951',
  '#44e6ff',
  '#ffe76a',
  '#eff4ff',
  '#e760ee',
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
}
export type Terrain = { tiles: Uint8Array; starts: Point[]; seed: number; seaLane: number }
export const idx = (x: number, y: number) => Math.floor(y) * W + Math.floor(x)
export const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H
export const cell = (i: number): Point => ({ x: (i % W) + 0.5, y: Math.floor(i / W) + 0.5 })
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(x, b))
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export type Entity = Point & {
  id: number
  p: number
  kind: Kind
  hp: number
  angle: number
  aim: number
  queue: Kind[]
  work: number
}
export const areEnemies = (config: Config, p: number, q: number) =>
  config.slots[p].team !== config.slots[q].team

export const isEnemyHQ = (config: Config, p: number, e: Entity) =>
  e.kind === 'hq' && e.hp > 0 && areEnemies(config, p, e.p)

export const canSeeIndicators = (config: Config, owner: number) => config.watch || owner === 0

export function visibleTowerRange(config: Config, e: Entity) {
  if (!canSeeIndicators(config, e.p) || !building(e.kind)) return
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
    | { type: 'shot'; source: number; kind: Attacker; angle: number }
    | { type: 'impact'; projectile: Projectile; hits: Hit[] }
    | { type: 'boom'; source: number; kind: Kind; aim: number; eliminated: boolean }
    | { type: 'construction' | 'ready'; source: number }
  )
export type State = {
  tick: number
  players: Player[]
  entities: Entity[]
  // Unique construction centres, retained even after a building is destroyed.
  clearedSites: number[]
  projectiles: Projectile[]
  fx: Effect[]
  winner: number | null
  notice: string
}
// Only the UI receives these goals. Scripts keep the original entity data.
export type Goal = { type: 'move'; dest: number } | { type: 'attack'; target: number }
export type Snapshot = State & { goals: Partial<Record<number, Goal>> }

export type Order =
  | { type: 'build'; kind: Kind; x: number; y: number }
  | { type: 'train'; id: number; kind: Kind }
  | { type: 'train'; ids: number[]; kind: Kind }
  | { type: 'attack'; ids: number[]; target: number }
  | { type: 'move' | 'advance'; ids: number[]; x: number; y: number }
  | { type: 'stop'; ids: number[] }
export function canEnter(layer: Layer, tile: number) {
  if (layer === 'air') return tile !== Tile.Rock
  if (layer === 'sea') return tile === Tile.Water || tile === Tile.Bridge
  return tile === Tile.Land || tile === Tile.Bridge
}

type BuildContext = { map: Terrain; state: State; config: Config }

export function placement(
  { map, state, config }: BuildContext,
  p: number,
  kind: Kind,
  pos: Point,
): string {
  if (!structures.includes(kind)) return '无效的建筑'
  if (!inside(pos.x, pos.y)) return '超出地图边界'
  if (state.entities.some((e) => isEnemyHQ(config, p, e) && distance(e, pos) <= HQ_PROTECTION_RADIUS))
    return '敌方大本营保护区内禁止建造'
  const water = kind === 'port'
  if (map.tiles[idx(pos.x, pos.y)] !== (water ? Tile.Water : Tile.Land))
    return water ? '海军工厂需要建在水面' : '只能在平地建造'
  if (state.entities.some((e) => building(e.kind) && distance(e, pos) < (e.kind === 'hq' ? 3.2 : 2.6)))
    return '距离其他建筑太近'
  if (state.players[p].gold < defs[kind].cost) return '金币不足'
  return ''
}
