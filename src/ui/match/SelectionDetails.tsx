import { defs, type Kind } from '../../game/catalog'
import {
  colors,
  playerName,
  buildProgress,
  visibleTowerRange,
  type Entity,
  distance,
  canSeeIndicators,
} from '../../game/model'
import { BUILD_RANGE, TICKS_PER_SECOND } from '../../game/rules'

import type { MatchProps } from './types'
import { icon } from './icon'

export function SelectionDetails({
  state,
  config,
  select,
  groups,
  units,
}: Pick<MatchProps, 'state' | 'config' | 'select' | 'units'> & { groups: Map<Kind, Entity[]> }) {
  const single = units.length === 1 ? units[0] : undefined
  const percent = single ? Math.floor(buildProgress(single) * 100) : 0
  const goal = single && state.goals[single.id]
  const job = goal?.type === 'build' && state.entities.find((e) => e.id === goal.target)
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
  return single ? (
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
  ) : null
}
