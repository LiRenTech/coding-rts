import { defs, production } from '../game/catalog'
import {
  buildingKinds,
  factories,
  stateFields,
  entityFields,
  defFields,
  commands,
  buildRules,
  productionRules,
  runtimeRules,
} from './reference'

export const defaultStrategy = '先建金矿，持续生产部队。基地遇袭时回防，安全时集结进攻，兼顾防空。'

export function promptFor(strategy: string) {
  const fields = (rows: typeof stateFields) =>
    rows.map(([key, type, help]) => `- ${key} (${type}) ${help}`).join('\n')
  const catalog = [...buildingKinds, ...factories.flatMap((k) => production[k]!)].map((kind) => {
    const d = defs[kind]
    return [
      kind,
      d.name,
      d.layer,
      d.cost,
      d.hp,
      d.seconds,
      d.income,
      d.speed,
      d.range,
      d.damage,
      d.cooldown,
      d.target,
    ].join(' ')
  })
  return `请为即时战略游戏 Coding RTS 编写一份完整、可直接粘贴运行的 JavaScript 玩家 AI 脚本。胜利条件是保护己方大本营并摧毁所有敌方大本营。地图和玩家数量会变化，同队玩家各自管理资源。

我的策略要求
${strategy.trim() || defaultStrategy}

脚本入口
在全局定义同步函数 function onTick(state) { ... }。游戏从第 0 秒开始，每个游戏秒自动调用一次。每次返回一个由指令对象组成的数组，无事可做时返回 []。不要自己调用 onTick。state 是当次快照，直接修改它不会改变游戏。不要假设自己是 P1，不要写死实体 ID 或出生坐标。开局有 480 金币、一座大本营、一座金矿、一座陆军工厂和 3 辆小坦克。

state 仅有以下成员
${fields(stateFields)}

Entity 是 units 和 enemies 中的单个对象
${fields(entityFields)}

state.defs[kind] 属性
${fields(defFields)}

只允许以下指令。示例中的数字需替换为当局实际值。移动、推进、指定目标和停止都用 ids 数组，只能指挥自己的非建筑部队。指令按数组顺序执行。
${commands.map((c) => c.examples.map((e) => JSON.stringify(e)).join(' 或 ') + '  ' + c.help).join('\n')}

建造与生产
${buildRules.join('\n')}
${productionRules}
${factories.map((k) => `${k} 只能生产 ${production[k]!.join('、')}`).join('。')}
陆军走平地和桥，海军走水域和桥下，空军可越过水域。高山不可通行。地图可能没有水域。没有地形数组或寻路 API，请限制每轮选址尝试次数。

类型表（每列依次为 kind name layer cost hp seconds income speed range damage cooldown target）
${catalog.join('\n')}

运行要求
${runtimeRules.join('\n')}
请检查工厂或目标不存在、金币和人口不足、无法建造等情况。只输出一份包含 onTick 和全部辅助函数的纯 JavaScript 源码，可在代码内写简短中文注释。不要用 Markdown 代码围栏，不要附解释、示例调用、import、export 或 TypeScript 类型。`
}
