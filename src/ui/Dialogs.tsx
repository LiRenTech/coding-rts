import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react'
import { BookOpen, X, Trophy, RotateCcw } from 'lucide-react'
import { defs } from '../game/catalog'
import {
  teams,
  playerName,
  HQ_PROTECTION_RADIUS,
  TICKS_PER_SECOND,
  QUEUE_LIMIT,
  type Config,
  type Controller,
  type State,
} from '../game/model'
import { Select } from './Select'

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
        <p>摧毁所有其他阵营的大本营。相同阵营互为盟友，资源独立。自己的大本营被摧毁后可以继续观战。</p>
        <h3>指挥部队</h3>
        <p>
          左键可同时框选建筑和部队，点击侧栏中的类型只保留该类选择。Shift 加选。手动参战时你是
          P1。选中己方部队后，右键点击空地移动，右键点击敌方单位或建筑指定攻击目标。Shift +
          右键边走边打。按 Q 全选部队，Esc 取消选择或建造。触屏可先点选再点目的地。
        </p>
        <p>
          绿色虚线指向移动位置，红色虚线指向攻击目标。选中防御塔可查看范围圆。AI
          观战时可以查看所有玩家的目标连线和防御塔范围，手动参战时只能查看自己的。
        </p>
        <h3>弹道与命中</h3>
        <p>
          弹体命中或落地时才会造成伤害。机枪连续射击，前排敌军可以挡住直射弹。远程火炮越过前排，轰击开火时瞄准的位置，离爆点越远伤害越低。防空导弹会追踪空中目标。友军不会挡弹或受到溅射伤害。
        </p>
        <h3>建造与生产</h3>
        <p>
          大本营每秒提供 {defs.hq.income} 金币，每座金矿每秒提供 {defs.mine.income}{' '}
          金币。建筑数量不限。选择建筑后会显示网格，绿色矩形表示可以放置，红色表示当前位置不可用。
          红色阴影是敌方大本营的禁建区，半径 {HQ_PROTECTION_RADIUS} 格。大本营被摧毁后，该区域解除限制。
        </p>
        <p>
          海军工厂建在水面，纯陆地地图无法建造。其他建筑建在平地，建筑之间要留出间距。选中多座同类工厂后，点击一次可让每座未满的工厂各生产一个单位。金币或人口不足时优先分配给队列较短的工厂。每座工厂最多排队
          {QUEUE_LIMIT} 个。桥面通车，桥下通船，高山禁止通行。草地、森林、沙漠和灰色荒野都属于平地。
          在树林里建造会自动清除占地内的树木。即使建筑被摧毁，本局内树木也不会长回来。
        </p>
        <h3>镜头与时间</h3>
        <p>
          滚轮围绕指针缩放，远景自动切换为阵营图标。Home 居中显示全图，还可以继续缩小。 用
          WASD、方向键或按住中键、右键拖动平移，最远可将地图一角移到视野中心。
          空格暂停或继续，暂停后可单步推进 {1 / TICKS_PER_SECOND} 秒。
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
