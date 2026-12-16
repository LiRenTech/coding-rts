import { Coins, Focus, Crosshair, Hand, Users, MousePointer2, Flag, ChevronRight } from 'lucide-react'
import { defs, production, building, structures, type Kind } from '../game/catalog'
import {
  colors,
  playerName,
  controllers,
  teams,
  CAP,
  TICKS_PER_SECOND,
  QUEUE_LIMIT,
  visibleTowerRange,
  type Config,
  type Entity,
  type State,
  type Order,
  type Point,
} from '../game/model'
import { Soldier } from './Soldier'
import { portrait } from '../render/art'
const images = new Map<string, string>()
function icon(kind: Kind, p = 0) {
  if (!images.has(kind + p)) images.set(kind + p, portrait(kind, p).toDataURL())
  return images.get(kind + p)
}

function summarizePlayers(state: State) {
  const rows = state.players.map<{ base?: Entity; army: number[]; income: number; pending: number }>(
    () => ({
      army: [],
      income: 0,
      pending: 0,
    }),
  )
  for (const e of state.entities) {
    const row = rows[e.p]
    if (e.kind === 'hq') row.base = e
    if (!building(e.kind)) row.army.push(e.id)
    row.pending += e.queue.length
    row.income += defs[e.kind].income
  }
  return rows
}

interface Props {
  hasWater: boolean
  config: Config
  state: State
  units: Entity[]
  send: (o: Order) => void
  select: (ids: number[]) => void
  focus: (p: Point) => void
  build?: Kind
  place: (k?: Kind) => void
  exit: () => void
}
export function Match({
  hasWater,
  config,
  state,
  units,
  select,
  send,
  focus,
  build,
  place,
  exit,
}: Props) {
  const manual = !config.watch && state.players[0].alive
  const rows = summarizePlayers(state)
  const { army, income, pending } = rows[0]
  const remaining = Math.max(0, CAP - army.length - pending)
  const single = units.length === 1 ? units[0] : undefined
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
  const queued = factory ? units.reduce((sum, e) => sum + e.queue.length, 0) : 0
  const available = factory ? units.filter((e) => e.queue.length < QUEUE_LIMIT) : []
  const gold = state.players[0].gold
  function focusBase(p: number) {
    const base = rows[p].base
    if (!base) return
    focus(base)
    select([base.id])
  }
  function row(kind: Kind) {
    const dry = kind === 'port' && !hasWater
    const { name, cost, seconds } = defs[kind]
    const batch = !building(kind) && !single
    const count = batch ? Math.min(available.length, remaining, Math.floor(gold / cost)) : 1
    return (
      <button
        className={'item ' + (build === kind ? 'chosen' : '')}
        key={kind}
        disabled={dry || gold < cost || (!building(kind) && (!available.length || !remaining))}
        title={dry ? '这张地图没有水域，无法建造海军工厂' : undefined}
        onClick={() => {
          if (building(kind)) place(build === kind ? undefined : kind)
          else if (single) send({ type: 'train', id: single.id, kind })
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
            {seconds ? ' · ' + seconds + 's' : ''}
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
              <button className="secondary" onClick={() => select(army)}>
                <Crosshair />
                全选部队
              </button>
              <button className="secondary" onClick={() => focusBase(0)}>
                <Focus />
                回到基地
              </button>
            </div>
          </>
        ) : (
          <h2>{config.watch ? '战场观测' : '已被淘汰 · 观战中'}</h2>
        )}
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
              <div key={p}>
                <button
                  className={'score-row ' + (pl.alive ? '' : 'out')}
                  disabled={!pl.alive}
                  title={(!config.watch && !p ? '你' : controllers[slot.controller]) + ' · 定位大本营'}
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
                {pl.error && (
                  <div className="script-error">
                    {playerName(slot, p)} 脚本已停止 · {pl.error}
                  </div>
                )}
              </div>
            )
          })}
        </section>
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
              <div className="hp">
                <span style={{ width: (100 * single.hp) / defs[single.kind].hp + '%' }} />
              </div>
              <small>
                生命值 {single.hp} / {defs[single.kind].hp}
                {range && <> · 范围半径 {range} 格</>}
              </small>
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
          <button
            className="secondary stop"
            onClick={() => send({ type: 'stop', ids: armySelection.map((e) => e.id) })}
          >
            <Hand />
            停止移动
          </button>
        )}
        {manual && factory ? (
          <section className="items">
            <h3>
              生产部队{' '}
              <small>
                {single ? '队列' : '总队列'} {queued} / {QUEUE_LIMIT * units.length}
              </small>
            </h3>
            {!single && (
              <p className="batch-hint">
                {!available.length
                  ? '所有工厂队列已满'
                  : !remaining
                    ? '已达到单位上限'
                    : '每座最多加 1 个，按钮显示本次数量和总价'}
              </p>
            )}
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
        ) : manual ? (
          <section className="items">
            <h3>建造建筑</h3>
            <div>{structures.map(row)}</div>
          </section>
        ) : null}
        <p className="help-text">
          <MousePointer2 size={16} />
          {manual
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
