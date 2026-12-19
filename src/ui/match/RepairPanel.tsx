import { Wrench } from 'lucide-react'
import { defs } from '../../game/catalog'
import { playerName, buildProgress, type Entity } from '../../game/model'

import type { MatchProps } from './types'

export function RepairPanel({
  single,
  state,
  config,
  send,
  manual,
}: Pick<MatchProps, 'state' | 'config' | 'send'> & { single: Entity; manual: boolean }) {
  const goal = single && state.goals[single.id]
  const repair = goal?.type === 'repair' ? goal : undefined
  const recipient = repair && state.entities.find((unit) => unit.id === repair.target)
  return (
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
  )
}
