import { X } from 'lucide-react'
import { defs } from '../../game/catalog'

import type { MatchProps } from './types'
import { icon } from './icon'

export function BuildQueues({
  state,
  units,
  config,
  focus,
  send,
}: Pick<MatchProps, 'state' | 'units' | 'config' | 'focus' | 'send'>) {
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
