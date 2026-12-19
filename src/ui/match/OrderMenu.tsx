import { useState } from 'react'
import { Coins, ChevronRight } from 'lucide-react'
import { defs, building, structures, targetLabel, type Kind } from '../../game/catalog'
import { BUILD_RANGE, TICKS_PER_SECOND, QUEUE_LIMIT } from '../../game/rules'
import { planProduction } from '../../game/production'

import type { MatchProps } from './types'
import { icon } from './icon'

type MenuProps = Pick<MatchProps, 'config' | 'units' | 'send' | 'place' | 'build' | 'hasWater'> & {
  factory?: Kind[]
  remaining: number
  gold: number
}

// Keyed by the selected building in Match so a new selection starts in single mode.
export function OrderMenu({
  factory,
  units,
  config,
  send,
  place,
  build,
  hasWater,
  remaining,
  gold,
}: MenuProps) {
  const single = units.length === 1 ? units[0] : undefined
  const finished = factory ? units.filter((unit) => !unit.buildRemaining) : []
  const queued = finished.reduce((sum, unit) => sum + unit.queue.length, 0)
  const available = finished.filter((unit) => unit.queue.length < QUEUE_LIMIT)
  const [maximum, setMaximum] = useState(false)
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
  function row(kind: Kind) {
    const dry = kind === 'port' && !hasWater
    const { name, cost, seconds } = defs[kind]
    const train = !building(kind)
    const batch = train && (!single || maximum)

    const plan = train
      ? planProduction(kind, finished, maximum && single ? QUEUE_LIMIT : 1, gold, remaining)
      : undefined
    const count = plan?.total ?? 1
    const short = train && available.length > 0 && remaining > 0 && gold < cost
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
                {count && plan ? plan.price : cost}
              </>
            )}
            {short ? ' · 差' + (cost - gold) + '金' : ' · ' + duration + 's'}
          </small>
        </span>
      </button>
    )
  }

  return factory ? (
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
  ) : (
    <section className="items">
      <h3>
        建造建筑<small>施工半径 {BUILD_RANGE} 格 · 圈外自动前往</small>
      </h3>
      <p className="batch-hint">单击建一座，拖动建一排。新任务优先，右键工地可协作。</p>
      <div>{structures.map(row)}</div>
    </section>
  )
}
