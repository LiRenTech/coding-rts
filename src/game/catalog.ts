export type Layer = 'building' | 'land' | 'air' | 'sea'

type Definition = {
  name: string
  cost: number
  hp: number
  speed: number
  range: number
  damage: number
  cooldown: number // simulation ticks
  seconds: number
  income: number // gold per second
  layer: Layer
  footprint?: number // side length of a square building, in tiles
  repairPerSecond?: number
  target: 'none' | 'all' | 'surface' | 'air' | 'sea'
}

const unarmed = {
  income: 0,
  range: 0,
  damage: 0,
  cooldown: 0,
  target: 'none',
} as const
const structure = { ...unarmed, layer: 'building', speed: 0, footprint: 3 } as const
const tower = { ...structure, footprint: 2 } as const

export const defs = {
  hq: {
    ...structure,
    footprint: 5,
    name: '大本营',
    cost: 800,
    hp: 1550,
    seconds: 15,
    income: 9,
    range: 16,
    damage: 60,
    cooldown: 30,
    target: 'all',
  },
  mine: { ...structure, name: '金矿', cost: 320, hp: 400, seconds: 12, income: 6 },
  factory: { ...structure, name: '陆军工厂', cost: 300, hp: 650, seconds: 6 },
  airfield: { ...structure, name: '空军工厂', cost: 480, hp: 580, seconds: 9 },
  port: { ...structure, name: '海军工厂', cost: 340, hp: 580, seconds: 8 },
  repairTower: {
    ...structure,
    name: '维修塔楼',
    cost: 300,
    hp: 500,
    seconds: 8,
    range: 9,
    repairPerSecond: 20,
  },
  turret: {
    ...tower,
    name: '机枪炮塔',
    cost: 180,
    hp: 420,
    seconds: 4,
    range: 7.5,
    damage: 11,
    cooldown: 4,
    target: 'all',
  },
  cannon: {
    ...tower,
    name: '远程火炮',
    cost: 320,
    hp: 340,
    seconds: 7,
    range: 13.5,
    damage: 44,
    cooldown: 18,
    target: 'surface',
  },
  aa: {
    ...tower,
    name: '防空导弹',
    cost: 220,
    hp: 350,
    seconds: 5,
    range: 12,
    damage: 35,
    cooldown: 10,
    target: 'air',
  },
  builder: {
    ...unarmed,
    name: '建造者',
    cost: 100,
    hp: 100,
    speed: 2.2,
    seconds: 4,
    layer: 'land',
  },
  builderShip: {
    ...unarmed,
    name: '建造船',
    cost: 140,
    hp: 180,
    speed: 2,
    seconds: 5,
    layer: 'sea',
  },
  tank: {
    name: '小坦克',
    cost: 90,
    hp: 120,
    speed: 2.0,
    range: 5.7,
    damage: 15,
    cooldown: 10,
    seconds: 3,
    layer: 'land',
    target: 'surface',
    income: 0,
  },
  heavy: {
    name: '大坦克',
    cost: 175,
    hp: 245,
    speed: 1.5,
    range: 6.9,
    damage: 29,
    cooldown: 13,
    seconds: 5,
    layer: 'land',
    target: 'surface',
    income: 0,
  },
  heli: {
    name: '直升机',
    cost: 175,
    hp: 130,
    speed: 2.8,
    range: 6,
    damage: 16,
    cooldown: 7,
    seconds: 5,
    layer: 'air',
    target: 'all',
    income: 0,
  },
  bomber: {
    name: '导弹机',
    cost: 240,
    hp: 145,
    speed: 3.3,
    range: 8.4,
    damage: 45,
    cooldown: 17,
    seconds: 7,
    layer: 'air',
    target: 'surface',
    income: 0,
  },
  jet: {
    name: '歼击机',
    cost: 160,
    hp: 130,
    speed: 4.5,
    range: 7.5,
    damage: 26,
    cooldown: 8,
    seconds: 4,
    layer: 'air',
    target: 'air',
    income: 0,
  },
  ship: {
    name: '战列舰',
    cost: 210,
    hp: 360,
    speed: 1.7,
    range: 10.5,
    damage: 44,
    cooldown: 15,
    seconds: 6,
    layer: 'sea',
    target: 'all',
    income: 0,
  },
  cruiser: {
    name: '导弹舰',
    cost: 230,
    hp: 210,
    speed: 2.0,
    range: 16.5,
    damage: 38,
    cooldown: 16,
    seconds: 6,
    layer: 'sea',
    target: 'all',
    income: 0,
  },
  sub: {
    name: '潜艇',
    cost: 145,
    hp: 140,
    speed: 2.2,
    range: 9,
    damage: 42,
    cooldown: 9,
    seconds: 4,
    layer: 'sea',
    target: 'sea',
    income: 0,
  },
} as const satisfies Record<string, Definition>

export type Kind = keyof typeof defs
export const building = (kind: Kind) => defs[kind].layer === 'building'
export const isTower = (kind: Kind) => kind === 'turret' || kind === 'cannon' || kind === 'aa'
export const isFactory = (kind: Kind) => kind === 'factory' || kind === 'airfield' || kind === 'port'
export function buildingHalfSize(kind: Kind) {
  const def = defs[kind]
  return def.layer === 'building' ? def.footprint / 2 : 0
}
export function footprintLabel(kind: Kind) {
  const side = 2 * buildingHalfSize(kind)
  return `${side}×${side}`
}
export const isBuilder = (kind: Kind) => kind === 'builder' || kind === 'builderShip'
export const production: Partial<Record<Kind, Kind[]>> = {
  hq: ['builder'],
  factory: ['tank', 'heavy', 'builder'],
  airfield: ['heli', 'bomber', 'jet'],
  port: ['ship', 'cruiser', 'sub', 'builderShip'],
}
export const structures: Kind[] = [
  'mine',
  'factory',
  'airfield',
  'port',
  'turret',
  'cannon',
  'aa',
  'repairTower',
  'hq',
]
