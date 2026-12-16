import { ChartNoAxesColumn } from 'lucide-react'
import { colors, playerName, type Slot } from '../game/model'
import type { PlayerStats } from './playerStats'

interface Props {
  slots: Slot[]
  rows: PlayerStats[]
  animate: boolean
}

export function StrengthBar({ slots, rows, animate }: Props) {
  return (
    <div className="strength" role="group" aria-label="实力占比">
      <div className="strength-title">
        <ChartNoAxesColumn size={18} strokeWidth={3} />
        <span>实力占比</span>
      </div>
      <div className="strength-track" data-animate={animate}>
        {slots.map((slot, index) => {
          const name = playerName(slot, index)
          const { share } = rows[index]
          return (
            <div
              className="strength-segment"
              key={index}
              style={{ flexGrow: share, backgroundColor: colors[slot.color] }}
              role="meter"
              aria-label={name}
              aria-valuenow={share}
              aria-valuemax={100}
              aria-hidden={!share}
              title={name}
            >
              <span>{name}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
