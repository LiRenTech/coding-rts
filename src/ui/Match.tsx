import {
  Coins,
  Focus,
  Crosshair,
  Hand,
  Shield,
  Users,
  MousePointer2,
  Flag,
  ChevronRight,
} from 'lucide-react'
import {
  defs,
  stat,
  production,
  building,
  colors,
  styles,
  teams,
  structures,
  CAP,
  type Config,
  type Entity,
  type State,
  type Kind,
  type Order,
  type Point,
} from '../game/model'
import { Soldier } from './Setup'
import { art } from '../render/art'
const images = new Map<string, string>()
function icon(kind: Kind, p = 0) {
  if (!images.has(kind + p)) images.set(kind + p, art(kind, p).toDataURL())
  return images.get(kind + p)
}
interface Props {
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
export function Match({ config, state, units, select, send, focus, build, place, exit }: Props) {
  const manual = !config.watch && state.players[0].alive
  const mine = state.entities.filter((e) => e.p === 0)
  const army = mine.filter((e) => !building(e.kind))
  const single = units.length === 1 ? units[0] : undefined
  const factory = single?.p === 0 ? production[single.kind] : undefined
  const income = 9 + mine.filter((e) => e.kind === 'mine').length * 10
  const gold = state.players[0].gold
  function row(kind: Kind) {
    const { name, cost, seconds } = stat(kind)
    return (
      <button
        className={'item ' + (build === kind ? 'chosen' : '')}
        key={kind}
        disabled={gold < cost}
        onClick={() => {
          if (building(kind)) place(build === kind ? undefined : kind)
          else if (single) send({ type: 'train', id: single.id, kind })
        }}
      >
        <img src={icon(kind)} alt="" />
        <span>
          {name}
          <small>
            <Coins />
            {cost}
            {seconds ? ' · ' + seconds + 's' : ''}
          </small>
        </span>
      </button>
    )
  }
  return (
    <aside className="sidebar match">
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
              <button
                className="secondary"
                onClick={() => {
                  select(army.map((e) => e.id))
                  place()
                }}
              >
                <Crosshair />
                全选部队
              </button>
              <button
                className="secondary"
                onClick={() => {
                  const h = mine.find((e) => e.kind === 'hq')!
                  focus(h)
                  select([h.id])
                }}
              >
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
            const pl = state.players[p],
              own = state.entities.filter((u) => u.p === p)
            return (
              <div key={p}>
                <button
                  className={'score-row ' + (pl.alive ? '' : 'out')}
                  disabled={!pl.alive}
                  title={(!config.watch && !p ? '你' : styles[slot.style]) + ' · 定位大本营'}
                  onClick={() => {
                    const h = own.find((e) => e.kind === 'hq')!
                    focus(h)
                    select([h.id])
                  }}
                >
                  <span>
                    <Soldier p={p} />
                    <b style={{ color: colors[p] }}>P{p + 1}</b>
                    {teams[slot.team]} 队
                  </span>
                  {pl.alive ? (
                    <>
                      <span>{pl.gold}</span>
                      <span>{own.filter((e) => !building(e.kind)).length}</span>
                    </>
                  ) : (
                    <span className="dead">已淘汰</span>
                  )}
                  <span>{pl.kills}</span>
                </button>
                {pl.error && (
                  <div className="script-error">
                    P{p + 1} 脚本已停止 · {pl.error}
                  </div>
                )}
              </div>
            )
          })}
        </section>
        {single ? (
          <div className="detail">
            <img src={icon(single.kind, single.p)} alt="" />
            <div>
              <h3>
                {stat(single.kind).name} <b style={{ color: colors[single.p] }}>P{single.p + 1}</b>
              </h3>
              <div className="hp">
                <span style={{ width: (100 * single.hp) / defs[single.kind][2] + '%' }} />
              </div>
              <small>
                生命值 {single.hp} / {defs[single.kind][2]}
              </small>
            </div>
          </div>
        ) : units.length > 0 ? (
          <div className="selection">
            <Shield />
            已选中 {units.length} 个单位
          </div>
        ) : null}
        {manual && units.some((e) => e.p === 0 && !building(e.kind)) && (
          <button
            className="secondary stop"
            onClick={() => send({ type: 'stop', ids: units.map((e) => e.id) })}
          >
            <Hand />
            停止移动
          </button>
        )}
        {manual && factory && single ? (
          <section className="items">
            <h3>
              生产部队 <small>队列 {single.queue.length} / 5</small>
            </h3>
            <div>{factory.map(row)}</div>
            {single.queue.length > 0 && (
              <div className="queue">
                {single.queue.map((k, i) => (
                  <span key={i}>
                    {i > 0 && <ChevronRight size={14} />}
                    {stat(k).name}
                    {!i ? ' ' + Math.ceil(stat(k).seconds - single.work / 10) + 's' : ''}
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
            ? '左键选择或框选，右键移动或攻击。点击工厂生产部队。'
            : '点击玩家定位基地，点击单位查看状态。拖动地图平移，滚轮缩放。'}
        </p>
      </div>
      <div className="side-footer">
        <button className="secondary exit" onClick={exit}>
          <Flag />
          返回对局设置
        </button>
      </div>
    </aside>
  )
}
