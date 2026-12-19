import { defs } from '../../game/catalog'
import { colors, playerName, controllers, teams } from '../../game/model'
import { Soldier } from '../Soldier'

import type { MatchProps } from './types'

export function Scoreboard({
  config,
  state,
  rows,
  focusBase,
}: Pick<MatchProps, 'config' | 'state' | 'rows'> & { focusBase: (p: number) => void }) {
  return (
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
  )
}
