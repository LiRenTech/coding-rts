export const W = 192,
  H = 144
export const colors = [
  '#52acff',
  '#ff6763',
  '#f9be45',
  '#bb8aff',
  '#45e0bd',
  '#f88ac2',
  '#ff8d4d',
  '#95d951',
]
export const teams = 'ABCDEFGH'
export const styles = {
  balanced: '均衡 AI',
  rush: '进攻 AI',
  heavy: '重装 AI',
  air: '空军 AI',
  custom: '自编 AI',
}
export type Style = keyof typeof styles
export type Slot = { team: number; style: Style; code: string }
export type Config = { seed: number; slots: Slot[]; watch: boolean }
export type Point = { x: number; y: number }
export enum Tile {
  Land,
  Water,
  Rock,
  Bridge,
}
export type Terrain = { tiles: Uint8Array; starts: Point[]; seed: number }
export const idx = (x: number, y: number) => Math.floor(y) * W + Math.floor(x)
export const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H
export const cell = (i: number): Point => ({ x: (i % W) + 0.5, y: Math.floor(i / W) + 0.5 })
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(x, b))
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const defs = {
  hq: ['大本营', 0, 1550, 0, 0, 0, 0, 0, 'building', 'all'],
  mine: ['金矿', 320, 400, 0, 0, 0, 0, 0, 'building', 'none'],
  factory: ['陆军工厂', 300, 650, 0, 0, 0, 0, 0, 'building', 'none'],
  airfield: ['空军工厂', 480, 580, 0, 0, 0, 0, 0, 'building', 'none'],
  port: ['海军工厂', 340, 580, 0, 0, 0, 0, 0, 'building', 'none'],
  turret: ['机枪炮塔', 180, 420, 0, 5, 11, 4, 0, 'building', 'all'],
  cannon: ['远程火炮', 320, 340, 0, 9, 44, 18, 0, 'building', 'surface'],
  aa: ['防空导弹', 220, 350, 0, 8, 35, 10, 0, 'building', 'air'],
  tank: ['小坦克', 90, 120, 2.0, 3.8, 15, 10, 3, 'land', 'surface'],
  heavy: ['大坦克', 175, 245, 1.5, 4.6, 29, 13, 5, 'land', 'surface'],
  heli: ['直升机', 175, 130, 2.8, 4, 16, 7, 5, 'air', 'all'],
  bomber: ['导弹机', 240, 145, 3.3, 5.6, 45, 17, 7, 'air', 'surface'],
  jet: ['歼击机', 160, 130, 4.5, 5, 26, 8, 4, 'air', 'air'],
  ship: ['战列舰', 210, 360, 1.7, 7, 44, 15, 6, 'sea', 'all'],
  cruiser: ['导弹舰', 230, 210, 2.0, 11, 38, 16, 6, 'sea', 'all'],
  sub: ['潜艇', 145, 140, 2.2, 6, 42, 9, 4, 'sea', 'sea'],
} as const
export type Kind = keyof typeof defs
export type Layer = (typeof defs)[Kind][8]
export function stat(k: Kind) {
  const [name, cost, hp, speed, range, damage, cooldown, seconds, layer, target] = defs[k]
  return { name, cost, hp, speed, range, damage, cooldown, seconds, layer, target }
}
export const building = (k: Kind) => defs[k][8] === 'building'
export const production: Partial<Record<Kind, Kind[]>> = {
  factory: ['tank', 'heavy'],
  airfield: ['heli', 'bomber', 'jet'],
  port: ['ship', 'cruiser', 'sub'],
}
export const structures: Kind[] = ['mine', 'factory', 'airfield', 'port', 'turret', 'cannon', 'aa']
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
export type Player = { gold: number; alive: boolean; kills: number; error?: string }
export type Effect = Point & { type: 'shot' | 'boom' | 'spawn'; to?: Point; p: number; tick: number }
export type State = {
  tick: number
  players: Player[]
  entities: Entity[]
  fx: Effect[]
  winner: number | null
  notice: string
}
export type Order =
  | { type: 'build'; kind: Kind; x: number; y: number }
  | { type: 'train'; id: number; kind: Kind }
  | { type: 'attack'; ids: number[]; target: number }
  | { type: 'move' | 'advance'; ids: number[]; x: number; y: number }
  | { type: 'stop'; ids: number[] }
export function canEnter(layer: Layer, tile: number) {
  if (layer === 'air') return tile !== Tile.Rock
  if (layer === 'sea') return tile === Tile.Water || tile === Tile.Bridge
  return tile === Tile.Land || tile === Tile.Bridge
}
export const CAP = 65
export function placement(map: Terrain, state: State, p: number, kind: Kind, pos: Point): string {
  if (!structures.includes(kind)) return '无效的建筑'
  if (!inside(pos.x, pos.y)) return '超出地图边界'
  const water = kind === 'port'
  if (map.tiles[idx(pos.x, pos.y)] !== (water ? Tile.Water : Tile.Land))
    return water ? '海军工厂需要建在水面' : '只能在平地建造'
  const home = state.entities.find((e) => e.p === p && e.kind === 'hq')
  if (!home || distance(home, pos) > (water ? 17 : 10)) return '超出大本营建设范围'
  if (state.entities.some((e) => building(e.kind) && distance(e, pos) < (e.kind === 'hq' ? 3.2 : 2.6)))
    return '距离其他建筑太近'
  const count = state.entities.filter((e) => e.p === p && e.kind === kind).length
  if (count >= (kind === 'mine' ? 3 : 5)) return '已达同类建筑上限'
  if (state.players[p].gold < defs[kind][1]) return '金币不足'
  return ''
}
