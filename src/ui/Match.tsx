import { useLayoutEffect, useState } from 'react'
import {
  Coins,
  Focus,
  Crosshair,
  Hand,
  Users,
  MousePointer2,
  Flag,
  ChevronRight,
  Hammer,
  Wrench,
  X,
} from 'lucide-react'
import {
  defs,
  production,
  building,
  isBuilder,
  structures,
  targetLabel,
  type Kind,
} from '../game/catalog'
import {
  colors,
  playerName,
  controllers,
  teams,
  CAP,
  BUILD_RANGE,
  TICKS_PER_SECOND,
  QUEUE_LIMIT,
  trainableCount,
  buildProgress,
  visibleTowerRange,
  type Config,
  type Entity,
  distance,
  canSeeIndicators,
  type Snapshot,
  type Order,
  type Point,
} from '../game/model'
import { Soldier } from './Soldier'
import type { PlayerStats } from './playerStats'
import { portrait } from '../render/art'
const images = new Map<string, string>()
function icon(kind: Kind, p = 0) {
  if (!images.has(kind + p)) images.set(kind + p, portrait(kind, p).toDataURL())
  return images.get(kind + p)
}

interface Props {
  hasWater: boolean
  config: Config
  state: Snapshot
  rows: PlayerStats[]
  units: Entity[]
  send: (o: Order) => void
  select: (ids: number[]) => void
  focus: (p: Point) => void
  build?: Kind
  place: (k?: Kind) => void
  exit: () => void
}
function BuildQueues({
  state,
  units,
  config,
  focus,
  send,
}: Pick<Props, 'state' | 'units' | 'config' | 'focus' | 'send'>) {
  // Show a shared queue once, even when the selection includes a whole crew.
  const groups = new Map<string, { ids: number[]; queue: number[] }>()
  for (const unit of units) {
    const queue = state.buildQueues[unit.id]
    if (!queue?.length) continue
    const key = queue.join(',')
    const group = groups.get(key)
    if (group) group.ids.push(unit.id)
    else groups.set(key, { ids: [unit.id], queue })
  }
  if (!groups.size) return null
  const sites = new Map([...state.entities, ...state.plans].map((site) => [site.id, site]))
  return (
    <div className="build-queues">
      {Array.from(groups.values(), ({ ids, queue }) => {
        const first = sites.get(queue[0])!
        const waiting = !('buildRemaining' in first)
        return (
          <section key={ids[0]}>
            <h3>
              建造队列 · {queue.length}
              <small>
                {waiting
                  ? `等待开工 · 还差 ${defs[first.kind].cost - state.players[0].gold} 金`
                  : ids.length > 1
                    ? `${ids.length} 人协作`
                    : '点击定位 · × 移除'}
              </small>
            </h3>
            <div className="blueprints">
              {queue.map((id, i) => {
                const site = sites.get(id)!
                const active = !i && !waiting
                const label = `第 ${i + 1} 座${defs[site.kind].name}`
                const status = 'buildRemaining' in site ? (active ? '施工中' : '待续建') : '规划中'
                return (
                  <div key={id} className={active ? 'active' : ''}>
                    <button title={`定位${label} · ${status}`} onClick={() => focus(site)}>
                      <b>{i + 1}</b>
                      <img src={icon(site.kind, config.slots[0].color)} alt="" />
                    </button>
                    {!active && (
                      <button
                        title={`移除${label}`}
                        onClick={() => send({ type: 'cancelBuild', ids, target: id })}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export function Match({
  hasWater,
  config,
  state,
  rows,
  units,
  select,
  send,
  focus,
  build,
  place,
  exit,
}: Props) {
  const manual = !config.watch && state.players[0].alive
  const { army, combat, builders, income, pending } = rows[0]
  const preferredBuilder = builders.find((u) => !state.buildQueues[u.id]?.length) ?? builders[0]
  const remaining = Math.max(0, CAP - army.length - pending)
  const single = units.length === 1 ? units[0] : undefined
  const percent = single ? Math.floor(buildProgress(single) * 100) : 0
  const goal = single && state.goals[single.id]
  const job = goal?.type === 'build' && state.entities.find((e) => e.id === goal.target)
  const repair = goal?.type === 'repair' ? goal : undefined
  const recipient = repair && state.entities.find((unit) => unit.id === repair.target)
  const crew = single?.buildRemaining
    ? state.entities.filter((e) => {
        const task = state.goals[e.id]
        return task?.type === 'build' && task.target === single.id
      })
    : []
  const helpers = single?.buildRemaining
    ? Object.values(state.goals).filter(
        (task) => task?.type === 'repair' && task.active && task.target === single.id,
      ).length
    : 0
  const working = single ? crew.filter((e) => distance(e, single) <= BUILD_RANGE).length + helpers : 0
  const range = single && visibleTowerRange(config, single)
  const groups = new Map<Kind, Entity[]>()
  for (const unit of units) {
    const group = groups.get(unit.kind)
    if (group) group.push(unit)
    else groups.set(unit.kind, [unit])
  }
  const armySelection = units.filter((e) => e.p === 0 && !building(e.kind))
  const factory =
    groups.size === 1 && units.every((e) => e.p === 0) ? production[units[0].kind] : undefined
  const finished = factory ? units.filter((unit) => !unit.buildRemaining) : []
  const queued = finished.reduce((sum, unit) => sum + unit.queue.length, 0)
  const available = finished.filter((unit) => unit.queue.length < QUEUE_LIMIT)
  const gold = state.players[0].gold
  const [maximum, setMaximum] = useState(false)
  // A new selection defaults to a single order to avoid spending the whole budget by accident.
  useLayoutEffect(() => setMaximum(false), [single?.id])
  const slots = single && maximum && available.length ? QUEUE_LIMIT - queued : available.length
  function queueHint() {
    if (finished.length < units.length)
      return (
        units.length -
        finished.length +
        ' 座' +
        (units[0].kind === 'hq' ? '大本营' : '工厂') +
        '建造中，完工后才能排产'
      )
    if (!available.length) return '生产队列已满'
    if (!remaining) return '已达到单位上限，排队中的单位也占人口'
    if (!single) return '每座最多加 1 个，按钮显示本次数量和总价'
    if (maximum) return '根据金币、人口和队列空位，显示可追加数量和总价'
  }
  const hint = factory && queueHint()
  function focusBase(p: number) {
    const base =
      rows[p].base ?? rows[p].builders[0] ?? state.entities.find((e) => e.id === rows[p].army[0])
    if (!base) return
    focus(base)
    select([base.id])
  }
  function row(kind: Kind) {
    const dry = kind === 'port' && !hasWater
    const { name, cost, seconds } = defs[kind]
    const train = !building(kind)
    const batch = train && (!single || maximum)
    const count = train ? trainableCount(kind, slots, gold, remaining) : 1
    const short = train && slots > 0 && remaining > 0 && gold < cost
    const duration = single && count > 1 ? seconds * count : seconds
    return (
      <button
        className={'item ' + (build === kind ? 'chosen' : '')}
        key={kind}
        disabled={dry || !count}
        title={
          dry
            ? '这张地图没有水域，无法建造海军工厂'
            : !train && gold < cost
              ? '可先规划，金币足够时自动开工'
              : kind === 'repairTower'
                ? `半径 ${defs.repairTower.range} 格 · 每秒维修 ${defs.repairTower.repairPerSecond} 生命或协助一处施工`
                : defs[kind].damage > 0
                  ? `可攻击：${targetLabel(kind)} · 射程 ${defs[kind].range} 格`
                  : undefined
        }
        onClick={() => {
          if (building(kind)) place(build === kind ? undefined : kind)
          else if (single) send({ type: 'train', id: single.id, kind, count })
          else send({ type: 'train', ids: available.map((e) => e.id), kind })
        }}
      >
        <img src={icon(kind, config.slots[0].color)} alt="" />
        <span>
          {name}
          {batch && count > 0 && ` ×${count}`}
          <small>
            {dry ? (
              '无水域'
            ) : (
              <>
                <Coins />
                {count ? cost * count : cost}
              </>
            )}
            {short ? ' · 差' + (cost - gold) + '金' : ' · ' + duration + 's'}
          </small>
        </span>
      </button>
    )
  }
  return (
    <>
      <div className="side-body">
        {manual ? (
          <>
            <div className="funds">
              <Coins size={20} />
              <b>{gold}</b>
              <small>+{income}/秒</small>
              <Users size={17} />
              {army.length} / {CAP}
            </div>
            <div className="quick">
              <button className="secondary" disabled={!combat.length} onClick={() => select(combat)}>
                <Crosshair />
                全选战斗单位
              </button>
              <button className="secondary" onClick={() => focusBase(0)}>
                <Focus />
                {rows[0].base ? '回到基地' : '定位部队'}
              </button>
            </div>
          </>
        ) : (
          <h2>{config.watch ? '战场观测' : '已被淘汰 · 观战中'}</h2>
        )}
        {config.watch && (
          <section className="scoreboard">
            <div className="score-row labels">
              <span>玩家 / 阵营</span>
              <span>金币</span>
              <span>部队</span>
              <span>击毁</span>
            </div>
            {config.slots.map((slot, p) => {
              const pl = state.players[p]
              return (
                <button
                  key={p}
                  className={'score-row ' + (pl.alive ? '' : 'out')}
                  disabled={!pl.alive}
                  title={
                    controllers[slot.controller] +
                    ' · 定位' +
                    (rows[p].base ? defs[rows[p].base.kind].name : '部队')
                  }
                  onClick={() => focusBase(p)}
                >
                  <span>
                    <Soldier p={slot.color} />
                    <b style={{ color: colors[slot.color] }}>{playerName(slot, p)}</b>
                    {teams[slot.team]} 队
                  </span>
                  {pl.alive ? (
                    <>
                      <span>{pl.gold}</span>
                      <span>{rows[p].army.length}</span>
                    </>
                  ) : (
                    <span className="dead">已淘汰</span>
                  )}
                  <span>{pl.kills}</span>
                </button>
              )
            })}
          </section>
        )}
        {state.players.map((player, index) =>
          player.error ? (
            <div className="script-error" key={index}>
              {playerName(config.slots[index], index)} 脚本已停止 · {player.error}
            </div>
          ) : null,
        )}
        {single ? (
          <div className="detail">
            <img src={icon(single.kind, config.slots[single.p].color)} alt="" />
            <div>
              <h3>
                {defs[single.kind].name}{' '}
                <b style={{ color: colors[config.slots[single.p].color] }}>
                  {playerName(config.slots[single.p], single.p)}
                </b>
              </h3>
              {single.buildRemaining > 0 ? (
                <>
                  <div
                    className="hp building-progress"
                    role="progressbar"
                    aria-label="建造进度"
                    aria-valuenow={percent}
                  >
                    <span style={{ width: percent + '%' }} />
                  </div>
                  <small>
                    {working || !canSeeIndicators(config, single.p)
                      ? '建造中'
                      : crew.length
                        ? '赶往工地'
                        : Object.values(state.buildQueues).some((queue) => queue?.includes(single.id))
                          ? '排队续建'
                          : '施工暂停'}{' '}
                    {percent}%
                    {working > 0 && (
                      <>
                        {' '}
                        · {working} 倍速 · 剩余{' '}
                        {Math.ceil(single.buildRemaining / (working * TICKS_PER_SECOND))} 秒
                      </>
                    )}{' '}
                    · 生命值 {single.hp}
                  </small>
                </>
              ) : (
                <>
                  <div className="hp">
                    <span style={{ width: (100 * single.hp) / defs[single.kind].hp + '%' }} />
                  </div>
                  <small>
                    生命值 {single.hp} / {defs[single.kind].hp}
                    {job && (
                      <>
                        {' '}
                        · {distance(single, job) <= BUILD_RANGE ? '正在建造' : '正在前往'}
                        {defs[job.kind].name}
                      </>
                    )}
                    {range && <> · 范围半径 {range} 格</>}
                    {defs[single.kind].income > 0 && <> · +{defs[single.kind].income} 金/秒</>}
                  </small>
                </>
              )}
            </div>
          </div>
        ) : units.length > 0 ? (
          <div className="selection">
            <h3>
              已选中 {units.length} 个{groups.size > 1 && <small>点击类型筛选</small>}
            </h3>
            <div>
              {Array.from(groups, ([kind, members]) => (
                <button
                  key={kind}
                  disabled={groups.size === 1}
                  onClick={() => select(members.map((e) => e.id))}
                >
                  <img src={icon(kind, config.slots[members[0].p].color)} alt="" />
                  {defs[kind].name}
                  <b>×{members.length}</b>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {manual && armySelection.length > 0 && (
          <BuildQueues state={state} units={armySelection} config={config} focus={focus} send={send} />
        )}
        {single?.kind === 'repairTower' &&
        !single.buildRemaining &&
        canSeeIndicators(config, single.p) ? (
          <section className="items">
            <h3>
              {repair?.manual ? '指定目标' : '自动维修'}
              <small>每秒 +{defs.repairTower.repairPerSecond} 生命 · 施工 +1 人</small>
            </h3>
            <p className="batch-hint">
              {recipient ? (
                <>
                  {recipient.buildRemaining ? (repair.active ? '协助施工' : '等待施工') : '维修'} ·{' '}
                  {playerName(config.slots[recipient.p], recipient.p)} {defs[recipient.kind].name} ·{' '}
                  {recipient.buildRemaining
                    ? `${Math.floor(buildProgress(recipient) * 100)}%`
                    : `${recipient.hp} / ${defs[recipient.kind].hp}`}
                </>
              ) : (
                '等待范围内的工地或受损目标'
              )}
            </p>
            {manual && repair?.manual && (
              <button
                className="secondary stop"
                onClick={() => send({ type: 'repair', id: single.id, target: null })}
              >
                <Wrench />
                恢复自动维修
              </button>
            )}
          </section>
        ) : manual && factory ? (
          <section className="items">
            <h3>
              生产部队
              {single && !single.buildRemaining && (
                <span className="mode queue-mode" role="group" aria-label="排产数量">
                  <button
                    aria-pressed={!maximum}
                    className={!maximum ? 'active' : ''}
                    onClick={() => setMaximum(false)}
                  >
                    单个
                  </button>
                  <button
                    aria-pressed={maximum}
                    className={maximum ? 'active' : ''}
                    onClick={() => setMaximum(true)}
                  >
                    最大
                  </button>
                </span>
              )}
              {finished.length > 0 && (
                <small>
                  {single ? '队列' : '总队列'} {queued} / {QUEUE_LIMIT * finished.length}
                </small>
              )}
            </h3>
            {hint && <p className="batch-hint">{hint}</p>}
            <div>{factory.map(row)}</div>
            {single && single.queue.length > 0 && (
              <div className="queue">
                {single.queue.map((k, i) => (
                  <span key={i}>
                    {i > 0 && <ChevronRight size={14} />}
                    {defs[k].name}
                    {!i ? ' ' + Math.ceil(defs[k].seconds - single.work / TICKS_PER_SECOND) + 's' : ''}
                  </span>
                ))}
              </div>
            )}
          </section>
        ) : manual && armySelection.some((unit) => isBuilder(unit.kind)) ? (
          <section className="items">
            <h3>
              建造建筑<small>施工半径 {BUILD_RANGE} 格 · 圈外自动前往</small>
            </h3>
            <p className="batch-hint">单击建一座，拖动建一排。新任务优先，右键工地可协作。</p>
            <div>{structures.map(row)}</div>
          </section>
        ) : manual && preferredBuilder && !units.length ? (
          <button
            className="secondary stop"
            onClick={() => {
              select([preferredBuilder.id])
              focus(preferredBuilder)
            }}
          >
            <Hammer />
            定位{defs[preferredBuilder.kind].name}
          </button>
        ) : manual && !builders.length ? (
          <p className="help-text">请在大本营或陆军工厂生产建造者，也可以在海军工厂生产建造船。</p>
        ) : null}
        {manual && armySelection.length > 0 && (
          <button
            className="secondary stop"
            title={
              armySelection.some((e) => state.buildQueues[e.id])
                ? '停止施工并清空所选单位的队列，保留工地进度'
                : undefined
            }
            onClick={() => send({ type: 'stop', ids: armySelection.map((e) => e.id) })}
          >
            <Hand />
            {armySelection.some((e) => state.goals[e.id]?.type === 'build')
              ? '停止施工'
              : armySelection.some((e) => state.buildQueues[e.id])
                ? '清空规划'
                : '停止移动'}
          </button>
        )}
        <p className="help-text">
          <MousePointer2 size={16} />
          {manual && single?.p === 0 && single.kind === 'repairTower' && !single.buildRemaining
            ? '右键指定工地或受损目标，触屏直接点按。可以指定敌方目标。右键空地恢复自动维修。'
            : manual
              ? '左键框选，右键点击移动或攻击。中键或右键拖动平移。'
              : '左键选择或框选建筑和部队，中键或右键拖动平移。滚轮缩放。'}
        </p>
      </div>
      <div className="side-footer">
        <button className="secondary exit" onClick={exit}>
          <Flag />
          返回对局设置
        </button>
      </div>
    </>
  )
}
