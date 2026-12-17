import { BOMB_SEARCH_RANGE, building, defs, production, type Kind } from '../game/catalog'
import {
  CAP,
  BUILD_RANGE,
  H,
  HQ_PROTECTION_RADIUS,
  QUEUE_LIMIT,
  TICKS_PER_SECOND,
  W,
  type Order,
} from '../game/model'
import { scriptLimits as limits } from './limits'

type Field = [key: string, type: string, meaning: string]

export const victoryRules =
  '每位玩家开局只有一座大本营，不能增建，被摧毁后也不能重建。玩家失去大本营、所有陆海空工厂和全部可移动单位后才会被淘汰。在建工厂、建造者和建造船也算。只剩金矿、防御塔或维修塔楼时会被淘汰。最后存活的阵营获胜，所有阵营同时出局则为平局。'

export const stateFields: Field[] = [
  ['time', 'number', '已过的游戏秒数。开局为 0，下一次调用为 1，依此类推。'],
  ['me', 'number', '自己的玩家编号，从 0 开始。P1 对应 0，P2 对应 1。'],
  ['gold', 'number', '当前可用金币。建造和生产在指令执行时立即扣费。'],
  ['units', 'Entity[]', '自己的全部建筑和部队，不含盟友。'],
  ['allies', 'Entity[]', '盟友的全部建筑和部队，不含自己。可作为维修目标，不能直接指挥。'],
  ['enemies', 'Entity[]', '全图所有敌方玩家的建筑和部队，不含盟友。'],
  ['width, height', 'number', `地图宽、高，分别为 ${W}、${H} 格。`],
  [
    'hqProtectionRadius',
    'number',
    `敌方大本营的禁建半径，等于 state.defs.hq.range（${HQ_PROTECTION_RADIUS} 格）。`,
  ],
  ['defs', 'object', '按类型查属性。例如 state.defs.tank.cost 是一辆小坦克的价格。'],
  ['buildRange', 'number', `建造者和建造船的建造半径，均为 ${BUILD_RANGE} 格。`],
  ['canBuild(id, kind, x, y)', 'function', '指定单位能否前往该格施工或加入同类型的己方工地。'],
]

export const entityFields: Field[] = [
  ['id', 'number', '本局内唯一的实体编号。用它下达指令，别用数组下标。'],
  ['p', 'number', '所属玩家的编号，与 state.me 使用同一套编号。'],
  ['kind', 'string', '类型名，例如 "hq"、"factory" 或 "tank"。'],
  ['building', 'boolean', '建筑为 true，可移动部队为 false。'],
  [
    'buildRemaining',
    'number',
    `剩余工作量。每个在施工范围内执行任务的建造单位每秒完成 ${TICKS_PER_SECOND} 步。已完工建筑和部队为 0。`,
  ],
  ['x, y', 'number', '当前位置，单位为格，可以有小数。'],
  ['hp', 'number', '剩余生命值。工地只有 1 点生命，完工时恢复到 state.defs[u.kind].hp。'],
  ['angle, aim', 'number', '机体朝向和瞄准方向，单位为弧度。'],
  ['queue', 'string[]', '生产队列，首项正在生产。空数组表示没有排产任务。'],
  ['work', 'number', `队首已生产的模拟步数。除以 ${TICKS_PER_SECOND} 得到秒数。`],
  [
    'buildTarget',
    'number | null',
    '仅己方提供。赶路或施工时为目标工地的 id，空闲或没有建造任务时为 null。',
  ],
  ['hasDestination', 'boolean', '仅己方提供。表示是否还有移动目的地，不能用它判断是否正在交战。'],
  ['repairTarget', 'number | null', '仅己方维修塔楼提供。当前目标的 id，空闲时为 null。'],
  ['repairManual', 'boolean', '仅己方维修塔楼提供。目标由 repair 指令指定时为 true。'],
  ['repairActive', 'boolean', '仅己方维修塔楼提供。实际维修或加速施工时为 true，等待开工时为 false。'],
]

export const defFields: Field[] = [
  ['name, cost, hp', 'string, number, number', '中文名称、金币价格、最大生命值。'],
  ['layer', 'string', 'building 建筑、land 陆军、air 空军、sea 海军。'],
  ['footprint', 'number', '建筑占地的边长，单位为格。仅建筑提供。'],
  ['speed, range', 'number', '移动速度（格/秒）、射程或维修半径（格）。'],
  ['repairPerSecond', 'number', '仅 repairTower 提供。每秒恢复的生命值。'],
  [
    'damage, cooldown',
    'number',
    `基础伤害、冷却步数（每秒 ${TICKS_PER_SECOND} 步）。damage 为 0 时不会开火。`,
  ],
  ['target', 'string', '粗分类：all 综合、surface 非空中、ground 对地、air 对空、sea 对海、none 无。'],
  [
    'targets',
    'string[]',
    '可攻击的敌方 kind 列表，含特殊克制规则。用 state.defs[u.kind].targets.includes(enemy.kind) 判断。',
  ],
  ['seconds, income', 'number', '单人施工或生产部队所需的游戏秒数、完工后每秒获得的金币。'],
]

export const commands: { title: string; help: string; examples: Order[] }[] = [
  {
    title: '生产部队',
    help: '用 id 指定一座已完工的己方大本营或工厂，count 可选，须为正整数，默认追加 1 个。实际数量受队列空位、金币和人口限制，只按实际入队数量扣费。用 ids 批量排产时每座最多追加 1 个，优先安排队列较短的建筑。',
    examples: [
      { type: 'train', id: 2, kind: 'tank' },
      { type: 'train', id: 6, kind: 'ship', count: QUEUE_LIMIT },
      { type: 'train', ids: [2, 8], kind: 'heavy' },
    ],
  },
  {
    title: '建造建筑',
    help: '用 id 指定一名己方建造者或建造船，或用 ids 指定多个。先用 state.canBuild(id, kind, x, y) 检查。可达的单位会自动前往，无法到达的保留原任务。重复指定同一格同类型的己方工地可免费加入。',
    examples: [
      { type: 'build', id: 7, kind: 'mine', x: 14, y: 18 },
      { type: 'build', ids: [7, 9], kind: 'mine', x: 14, y: 18 },
    ],
  },
  {
    title: '协助施工',
    help: 'target 是己方未完工建筑的 id。指定的建造单位自动前往该工地继续或协助施工，不再扣费。',
    examples: [{ type: 'assist', ids: [9], target: 12 }],
  },
  {
    title: '指定维修或施工目标',
    help: '用 id 指定一座已完工的己方维修塔楼，或用 ids 指定多座。target 是范围内受损建筑、部队或工地的 id，允许指定敌方，不能指定自身。传 null 恢复自动。无效目标不会打断现有任务。',
    examples: [
      { type: 'repair', id: 13, target: 12 },
      { type: 'repair', id: 13, target: null },
    ],
  },
  {
    title: '移动',
    help: '赶往指定位置，途中不主动交战。适合撤退或重新集结。',
    examples: [{ type: 'move', ids: [4, 5], x: 32, y: 24 }],
  },
  {
    title: '推进',
    help: '前往指定位置，沿途遇敌时优先交战，之后继续前进。直升机和导弹机攻击建筑时会在射程内展开。',
    examples: [{ type: 'advance', ids: [4, 5], x: 32, y: 24 }],
  },
  {
    title: '指定目标',
    help: 'target 是敌方实体的数字 id。部队会接近目标，进入射程后优先攻击它。请先确认兵种能攻击该目标。',
    examples: [{ type: 'attack', ids: [4, 5], target: 8 }],
  },
  {
    title: '停止',
    help: '取消移动、施工和指定目标。部队留在原地，仍会自动攻击射程内的敌人。',
    examples: [{ type: 'stop', ids: [4, 5] }],
  },
]

export const buildingKinds = (Object.keys(defs) as Kind[]).filter(building)
export const factories = Object.keys(production) as Kind[]

export const combatRules = [
  '防空坦克 aaTank 和防空导弹塔 aa 只打空军，发射带溅射的跟踪导弹。拦截机 jet 体型小、速度最快，只对空，火力强、射速快。只有这三种武器能命中拦截机。',
  `远程火炮 artillery 是射程 ${defs.artillery.range} 格的陆军，能越过前排轰击开火时瞄准的位置，造成范围伤害。它移动慢、生命低，要防小坦克绕后。固定的远程炮塔是 cannon。`,
  `轰炸机 bombPlane 以中等速度飞到目标上方，悬停并反复投下范围炸弹。只轰炸陆军、建筑和潜艇，不打水面舰船。手动参战时，摧毁目标后会在 ${BOMB_SEARCH_RANGE} 格内寻找下一个目标。脚本应主动改派。导弹机 bomber 仍在远处发射导弹。`,
  '潜艇 sub 发射跟踪水雷，能攻击全部海军和海军工厂 port。只有潜艇和轰炸机能攻击潜艇。驱逐舰 destroyer 快速追击水面舰船，包括建造船，不攻击潜艇或建筑。',
  '这些限制也适用于挡弹和溅射。大本营、机枪炮塔等综合火力都打不到拦截机或潜艇。',
]

export const buildRules = [
  '地图左上角为原点，x 向右、y 向下。坐标满足 0 ≤ x < width、0 ≤ y < height。炮塔占 2×2 格，中心取最近的网格交点。大本营占 5×5 格，金矿、维修塔楼和工厂占 3×3 格，中心取所在格的中心。',
  `开局有 1 名建造者 builder。大本营和陆军工厂可生产 builder，海军工厂可生产建造船 builderShip。两者都不能攻击，均可建造除大本营 hq 以外的所有建筑。允许在施工范围外放置工地，建造单位自动赶到距建筑中心 ${BUILD_RANGE} 格内才开始施工。所有指定单位都无法到达施工范围时，指令无效且不扣费。`,
  '每个建造单位同时只能负责一处工地。多人协作时速度相加，两人同时施工用时减半。移动、停止、改派或被摧毁会中断该单位的施工，没人施工时保留进度。用 buildTarget 判断任务，避免中途改派。',
  `维修塔楼 repairTower 的作用半径为 ${defs.repairTower.range} 格（按中心计算，含边界）。每次只服务一个目标，每秒恢复 ${defs.repairTower.repairPerSecond} 点生命，或为有人施工的工地增加一名建造者的速度。多塔可叠加。指定暂停的工地时会等待复工。`,
  '维修塔楼空闲时自动选择己方和盟友的施工中工地，其次选择剩余生命比例最低的受损目标。敌方只能通过 repair 指令指定。目标修满、完工、被摧毁或离开范围后恢复自动。',
  '海军工厂 port 的中心格必须是水面。金矿、维修塔楼和其他工厂的中心格必须是平地。三种炮塔的四格都必须是平地。这些建筑的建造数量不限。',
  '开局建筑已完工。新工地立即扣费并占地。建造中只有 1 点生命，受到伤害即被摧毁，不退金币。工地不产金、不攻击，也不能接收生产指令。',
  '统计已有建筑时要计入工地，避免重复建造。计算收入、可用工厂和防御能力时只统计 buildRemaining === 0 的建筑。',
  `大本营每秒产 ${defs.hq.income} 金币。单人施工时，金矿建造耗时 ${defs.mine.seconds} 秒，从完工后的下一次整秒结算起，每座每秒产 ${defs.mine.income} 金币。`,
  `新建筑中心到每座已完工的敌方大本营的距离必须大于 ${HQ_PROTECTION_RADIUS} 格。建筑可以贴边，占地不能重叠。`,
  `大本营顶部会自动狙击除拦截机和潜艇外的敌军和建筑，单发伤害 ${defs.hq.damage}，冷却 ${defs.hq.cooldown / TICKS_PER_SECOND} 秒，无溅射。有效目标中心进入禁建区或落在圆周上即可被锁定，不能手动指定目标。`,
  'canBuild 对已有同类己方工地只检查建造单位和可达性。新工地还会检查建筑类型、边界、地形、占地冲突、禁建区和金币。它不会预扣金币，也看不到本次准备返回的指令。请自行扣减预算并避免重复选址。',
]

export const productionRules = `每座大本营或工厂最多排队 ${QUEUE_LIMIT} 个。每位玩家的部队上限为 ${CAP}，包括所有已出厂部队和排队中的单位，建筑本身不占人口。`
export const runtimeRules = [
  `脚本最多 ${limits.sourceLength} 个字符。初始化和每次调用各有 ${limits.milliseconds} 毫秒的执行预算，运行时内存上限为 ${limits.memoryMiB} MiB，栈上限为 ${limits.stackKiB} KiB。`,
  `每次只处理前 ${limits.orders} 条指令。整个返回数组转成 JSON 后不得超过 ${limits.outputLength} 个字符。`,
  '使用同步 JavaScript。QuickJS 沙箱不提供 DOM、网络、文件、定时器或外部依赖。函数外的变量可在这一局的多次调用间保留。',
]
