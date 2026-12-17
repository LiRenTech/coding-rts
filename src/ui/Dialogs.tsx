import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react'
import { BookOpen, X, Trophy, RotateCcw } from 'lucide-react'
import { defs } from '../game/catalog'
import { combatRules, victoryRules } from '../ai/reference'
import {
  teams,
  playerName,
  HQ_PROTECTION_RADIUS,
  BUILD_RANGE,
  TICKS_PER_SECOND,
  QUEUE_LIMIT,
  type Config,
  type Controller,
  type State,
} from '../game/model'
import { Select } from './Select'
import { HQ_STRENGTH } from './playerStats'

const Editor = lazy(() => import('./Editor'))

export function Modal({
  children,
  close,
  large,
  label,
}: {
  children: ReactNode
  close?: () => void
  large?: boolean
  label?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current!.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={large ? 'wide' : ''}
      onCancel={(e) => {
        // Escape belongs to the top dialog, even when it is nested in the editor.
        e.stopPropagation()
        e.preventDefault()
        close?.()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close?.()
      }}
    >
      <div>{children}</div>
    </dialog>
  )
}
export function Guide({ close }: { close: () => void }) {
  return (
    <Modal close={close}>
      <div className="dialog-title">
        <BookOpen />
        操作指南
        <button className="icon" onClick={close} title="关闭">
          <X />
        </button>
      </div>
      <article>
        <h3>赢得对局</h3>
        <p>{victoryRules}同阵营互为盟友，资源独立。被淘汰后可以继续观战。</p>
        <h3>实力占比</h3>
        <p>
          顶部色条按玩家显示场上实力。部队和防御塔按造价计分，金矿、维修塔楼和工厂按造价的一半计分，大本营计
          {HQ_STRENGTH} 分。每项得分都乘以剩余生命比例。库存金币、在建建筑和生产队列不计分。
        </p>
        <h3>指挥部队</h3>
        <p>
          按住左键拖动可实时框选建筑和部队。默认向右拖出实线框，碰到即选中。向左拖出虚线框，完全框住才选中。可在顶部「设置」中分别修改这两个方向的规则。开启「优先选中单位」后，同时框选单位和建筑时只选中单位。按住
          Shift 追加选择，点击侧栏中的类型可只保留该类选择。
        </p>
        <p>
          手动参战时你是 P1。选中己方部队后，右键点击空地移动，右键点击敌方单位或建筑指定攻击目标。Shift
          + 右键边走边打。按 Q 全选战斗单位，建造单位继续原有任务。Esc
          取消选择或建造。触屏可先点选再点目的地。
        </p>
        <p>
          绿色虚线指向移动位置，红色虚线指向攻击目标。选中建造单位或工地时，黄色虚线标出正在赶往工地的单位。进入施工范围后，每个建造者和建造船都会向工地发出金色光束，取消选中后仍可看到。选中大本营或防御塔可查看射程。AI
          观战时可以查看所有玩家的目标连线和射程，手动参战时只能查看自己的。
        </p>
        <h3>维修塔楼</h3>
        <p>
          维修塔楼占 3×3 格。每座塔一次只服务半径 {defs.repairTower.range}{' '}
          格内的一个目标，绿色光束指向当前目标。
          空闲时优先协助己方和盟友正在施工的工地，相当于多一名建造者；否则每秒为受损建筑或部队恢复{' '}
          {defs.repairTower.repairPerSecond} 点生命。不能维修自身。
        </p>
        <p>
          选中维修塔楼，右键点击目标（触屏直接点按）即可改派，也可以指定敌方。右键空地或点击「恢复自动维修」取消指定。目标修满、完工、离开范围或被摧毁后自动改派。
        </p>
        <h3>弹道与命中</h3>
        <p>
          大本营顶部会自动狙击除拦截机和潜艇外的敌军和建筑。每发伤害 {defs.hq.damage}，冷却{' '}
          {defs.hq.cooldown / TICKS_PER_SECOND}{' '}
          秒，无溅射。射程与禁建区重合，目标中心落在圆周上也能被锁定。
        </p>
        <p>
          弹体命中或落地时才会造成伤害。机枪连续射击，前排敌军可以挡住直射弹。离爆点越远，溅射伤害越低。友军不会挡弹或受到溅射伤害。
        </p>
        <h3>兵种克制</h3>
        {combatRules.map((rule) => (
          <p key={rule}>{rule}</p>
        ))}
        <h3>建造与生产</h3>
        <p>
          开局建筑已完工。大本营每秒提供 {defs.hq.income} 金币，每座已完工的金矿每秒提供{' '}
          {defs.mine.income} 金币。单人建造金矿需 {defs.mine.seconds} 秒，尽量建在安全位置。
        </p>
        <p>
          开局有 1
          名建造者。大本营和陆军工厂可以生产建造者，海军工厂可以生产建造船。两者都不能攻击，均可建造除大本营外的所有建筑。
          选中一个或多个建造单位，从侧栏选择建筑。单击放一座，按住拖动排成一行，松开后按拖动方向依次建造，跳过红色位置。绿色圆圈表示{' '}
          {BUILD_RANGE}{' '}
          格的施工半径。圈外也能下单，建造单位会自动赶到范围内再施工。如果都无法到达，放置失败且不扣费。
        </p>
        <p>
          青色虚线框表示规划中的建筑，数字表示顺序。新下达的一批任务会优先完成，然后从原进度续建。点击虚影选中负责的建造单位，点击队列图标定位，点
          × 移除待办任务。
        </p>
        <p>
          选中建造单位后右键点击己方工地即可续建或协作，触屏可直接点工地。
          两人同时施工速度翻倍，陆地建造者和建造船也可以合作。移动、停止或被摧毁会清空该单位的建造队列，已开工的建筑保留进度。
        </p>
        <p>
          轮到一座建筑时才扣费、清树并生成工地。金币不足会等待，攒够后自动开工。续建和协作免费。黄色进度条表示建造进度。工地只有
          1 点生命，受到伤害就会被摧毁，不退金币。
          完工时恢复全部生命，之后才能产金、排产或攻击。选中工地可查看进度和预计剩余时间。
        </p>
        <p>
          除大本营外，其他建筑数量不限。选择建筑后会显示网格，绿色矩形表示可以放置，红色表示当前位置不可用。
          红色阴影是已完工的敌方大本营的禁建区，半径 {HQ_PROTECTION_RADIUS}{' '}
          格。大本营被摧毁后，该区域解除限制。
        </p>
        <p>
          每座大本营和陆、海、空工厂都能排队 {QUEUE_LIMIT} 个单位，按顺序出厂。
          单选一座生产建筑时，默认每次追加一个。切换到「最大」后，点击兵种即可按可用金币、剩余人口和队列空位一次追加多个。
          双击己方工厂可选中视野内所有己方同类工厂。多选时，点击兵种会让每座已完工且队列未满的工厂各追加一个单位，优先分配给队列较短的工厂。
        </p>
        <p>
          海军工厂建在水面，纯陆地地图无法建造。其他建筑建在平地。三种炮塔各占 2×2
          格，四格都要是平地。建筑可以贴边，占地不能重叠。桥面通车，桥下通船，高山禁止通行。
          岩浆上不能建造，只有空军能飞越。草地、森林、沙漠、灰色荒野和岩浆岸边的焦土都属于平地。
          地面单位会压倒沿途碰到的树木，建造也会清除占地内的树木。本局内这些树木不会长回来。
        </p>
        <h3>音量</h3>
        <p>
          拖动右上角的滑杆即可实时调节游戏音量。点击扬声器静音，再次点击恢复原音量。浏览器会记住你的设置。
        </p>
        <h3>镜头与时间</h3>
        <p>
          滚轮围绕指针缩放，远景自动切换为阵营图标。Home 居中显示全图，还可以继续缩小。 按住 WASD
          或方向键平移，镜头会逐渐加速，松开后短暂滑行。同时按住 W 和 A 可向左上方移动。
          也可以按住中键或右键拖动，最远可将地图一角移到视野中心。 空格暂停或继续，暂停后可单步推进{' '}
          {1 / TICKS_PER_SECOND} 秒。
        </p>
        <h3>自编 AI</h3>
        <p>
          点击难度左侧的代码图标，查看或修改当前 AI 的 JavaScript
          脚本。保存后，该席位会使用修改后的自编脚本，原版预设不变。所有脚本每个游戏秒执行一次，若报错或超时会停止，并在玩家列表显示原因。
        </p>
        <p>
          编辑器里的「获取 AI 提示词」可以帮你请外部 AI 编写脚本。也可以打开
          <a className="manual-link" href="./api.html" target="_blank" rel="noopener">
            API 手册
          </a>
          ，对照示例自己写。
        </p>
      </article>
      <footer>
        <button className="primary" onClick={close}>
          知道了
        </button>
      </footer>
    </Modal>
  )
}

type ScriptSelection = { p: number; source: Controller }

export function ScriptDialog({
  config,
  change,
  editor,
  edit,
}: {
  config: Config
  change: (updated: Config) => void
  editor: ScriptSelection
  edit: (selection?: ScriptSelection) => void
}) {
  const closeEditor = () => edit(undefined)
  const { p, source } = editor
  const drafts = useRef(new Map<string, string>())
  const items: [string, string][] = []
  config.slots.forEach(({ team }, i) => {
    if (config.watch || i !== 0)
      items.push([String(i), playerName(config.slots[i], i) + ' · ' + teams[team] + ' 队'])
  })
  return (
    <Modal close={closeEditor} large>
      <Suspense fallback={<article>正在加载编辑器…</article>}>
        <Editor
          key={p}
          p={p}
          initialSource={source}
          playerSelect={
            <div className="edit-slot">
              <Select
                label="脚本玩家"
                items={items}
                value={p}
                change={(s) => {
                  const next = Number(s)
                  edit({ p: next, source: config.slots[next].controller })
                }}
              />
            </div>
          }
          drafts={drafts.current}
          config={config}
          close={closeEditor}
          save={(code) => {
            change({
              ...config,
              slots: config.slots.map((s, i) => (i === p ? { ...s, controller: 'custom', code } : s)),
            })
            closeEditor()
          }}
        />
      </Suspense>
    </Modal>
  )
}

export function LeaveDialog({ close, back }: { close: () => void; back: () => void }) {
  return (
    <Modal close={close}>
      <article>
        <h2>结束当前对局？</h2>
        <p>阵营、地图种子和 AI 脚本会保留，当前战斗进度将丢失。</p>
      </article>
      <footer>
        <button className="secondary" onClick={close}>
          继续对局
        </button>
        <button className="primary" onClick={back}>
          返回设置
        </button>
      </footer>
    </Modal>
  )
}

export function ResultDialog({
  state,
  elapsed,
  start,
  back,
}: {
  state: State
  elapsed: string
  start: () => void
  back: () => void
}) {
  return (
    <Modal>
      <div className="result">
        <Trophy size={44} />
        <h2>{state.winner === -1 ? '平局' : teams[state.winner!] + ' 队获胜'}</h2>
        <p>
          战斗用时 {elapsed} · 共击毁 {state.players.reduce((t, p) => t + p.kills, 0)} 个目标
        </p>
      </div>
      <footer>
        <button className="secondary" onClick={back}>
          返回设置
        </button>
        <button className="primary" onClick={start}>
          <RotateCcw />
          再来一局
        </button>
      </footer>
    </Modal>
  )
}

export function FailureDialog({ failure, back }: { failure: string; back: () => void }) {
  return (
    <Modal>
      <article>
        <h2>游戏未能运行</h2>
        <p>{failure}</p>
      </article>
      <footer>
        <button className="primary" onClick={back}>
          返回设置
        </button>
      </footer>
    </Modal>
  )
}
