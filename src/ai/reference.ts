import { defs, production, structures, type Kind } from '../game/catalog'
import {
  CAP,
  H,
  HQ_PROTECTION_RADIUS,
  QUEUE_LIMIT,
  TICKS_PER_SECOND,
  W,
  type Order,
} from '../game/model'
import { scriptLimits as limits } from './limits'

type Field = [key: string, type: string, meaning: string]

export const stateFields: Field[] = [
  ['time', 'number', '已过的游戏秒数。开局为 0，下一次调用为 1，依此类推。'],
  ['me', 'number', '自己的玩家编号，从 0 开始。P1 对应 0，P2 对应 1。'],
  ['gold', 'number', '当前可用金币。建造和生产在指令执行时立即扣费。'],
  ['units', 'Entity[]', '自己的全部建筑和部队，不含盟友。'],
  ['enemies', 'Entity[]', '全图所有敌方玩家的建筑和部队，不含盟友。'],
  ['width, height', 'number', `地图宽、高，分别为 ${W}、${H} 格。`],
  ['hqProtectionRadius', 'number', `敌方大本营的禁建半径，当前为 ${HQ_PROTECTION_RADIUS} 格。`],
  ['defs', 'object', '按类型查属性。例如 state.defs.tank.cost 是一辆小坦克的价格。'],
  ['canBuild(kind, x, y)', 'function', '返回布尔值，表示现在能否在该格建造指定建筑。'],
]

export const entityFields: Field[] = [
  ['id', 'number', '本局内唯一的实体编号。用它下达指令，别用数组下标。'],
  ['p', 'number', '所属玩家的编号，与 state.me 使用同一套编号。'],
  ['kind', 'string', '类型名，例如 "hq"、"factory" 或 "tank"。'],
  ['building', 'boolean', '建筑为 true，可移动部队为 false。'],
  ['x, y', 'number', '当前位置，单位为格，可以有小数。'],
  ['hp', 'number', '剩余生命值。实体 u 的最大生命值为 state.defs[u.kind].hp。'],
  ['angle, aim', 'number', '机体朝向和瞄准方向，单位为弧度。'],
  ['queue', 'string[]', '生产队列，首项正在生产。空数组表示没有排产任务。'],
  ['work', 'number', `队首已生产的模拟步数。除以 ${TICKS_PER_SECOND} 得到秒数。`],
  ['hasDestination', 'boolean', '仅己方提供。表示是否还有移动目的地，不能用它判断是否正在交战。'],
]

export const defFields: Field[] = [
  ['name, cost, hp', 'string, number, number', '中文名称、金币价格、最大生命值。'],
  ['layer', 'string', 'building 建筑、land 陆军、air 空军、sea 海军。'],
  ['speed, range', 'number', '移动速度（格/秒）、射程（格）。'],
  [
    'damage, cooldown',
    'number',
    `基础伤害、冷却步数（每秒 ${TICKS_PER_SECOND} 步）。damage 为 0 时不会开火。`,
  ],
  ['target', 'string', 'all 全部、surface 非空中目标（含建筑）、air 空中、sea 海上、none 无。'],
  ['seconds, income', 'number', '生产所需秒数、每秒自动获得的金币。'],
]

export const commands: { title: string; help: string; examples: Order[] }[] = [
  {
    title: '生产部队',
    help: 'id 指定一座己方工厂，或用 ids 让每座匹配的工厂各生产一个。资源不足时优先安排队列较短的工厂。',
    examples: [
      { type: 'train', id: 2, kind: 'tank' },
      { type: 'train', ids: [2, 8], kind: 'heavy' },
    ],
  },
  {
    title: '建造建筑',
    help: '直接给出建筑类型和坐标。先调用 state.canBuild(kind, x, y) 检查位置。',
    examples: [{ type: 'build', kind: 'mine', x: 14, y: 18 }],
  },
  {
    title: '移动',
    help: '赶往指定位置，途中不主动交战。适合撤退或重新集结。',
    examples: [{ type: 'move', ids: [4, 5], x: 32, y: 24 }],
  },
  {
    title: '推进',
    help: '前往指定位置，遇到射程内可攻击的敌人时停下交战，之后继续前进。',
    examples: [{ type: 'advance', ids: [4, 5], x: 32, y: 24 }],
  },
  {
    title: '指定目标',
    help: 'target 是敌方实体的数字 id。部队会接近目标，进入射程后优先攻击它。请先确认兵种能攻击该目标。',
    examples: [{ type: 'attack', ids: [4, 5], target: 7 }],
  },
  {
    title: '停止',
    help: '取消移动和指定目标。部队留在原地，仍会自动攻击射程内的敌人。',
    examples: [{ type: 'stop', ids: [4, 5] }],
  },
]

export const buildingKinds: Kind[] = ['hq', ...structures]
export const factories = Object.keys(production) as Kind[]

export const buildRules = [
  '地图左上角为原点，x 向右、y 向下。坐标满足 0 ≤ x < width、0 ≤ y < height。建造时取所在格的中心。',
  '海军工厂 port 只能建在水面，其他建筑只能建在平地。桥和高山不能建造。建筑数量不限，不能建造大本营 hq。',
  `新建筑中心到每座敌方大本营的距离必须大于 ${HQ_PROTECTION_RADIUS} 格。与已有大本营至少相距 3.2 格，与其他建筑至少相距 2.6 格。`,
  'canBuild 会检查类型、边界、地形、间距、禁建区和金币。它不会预扣金币，也看不到本次准备返回的指令。请自行扣减预算并避免重复选址。',
]

export const productionRules = `每座工厂最多排队 ${QUEUE_LIMIT} 个。每位玩家的部队上限为 ${CAP}，包括所有已出厂部队和排队中的单位，建筑本身不占人口。`
export const runtimeRules = [
  `脚本最多 ${limits.sourceLength} 个字符。初始化和每次调用各有 ${limits.milliseconds} 毫秒的执行预算，运行时内存上限为 ${limits.memoryMiB} MiB，栈上限为 ${limits.stackKiB} KiB。`,
  `每次只处理前 ${limits.orders} 条指令。整个返回数组转成 JSON 后不得超过 ${limits.outputLength} 个字符。`,
  '使用同步 JavaScript。QuickJS 沙箱不提供 DOM、网络、文件、定时器或外部依赖。函数外的变量可在这一局的多次调用间保留。',
]
