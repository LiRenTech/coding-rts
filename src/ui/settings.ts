import { useEffect, useState } from 'react'
import { colors, MAX_PLAYERS, controllers, type Config, type Slot } from '../game/model'
import { sample } from '../ai/sample'
import { defaultSelection, type SelectionRules } from '../render/selection'

export const newSlot = (p: number): Slot => ({
  name: '',
  color: p,
  team: p,
  controller: 'medium',
  code: sample,
})
export const defaults = (): Config => ({ watch: false, seed: 427681, slots: [0, 1, 2, 3].map(newSlot) })

const storage = 'coding-rts.settings.v1'
const savedScript = (p: number) => {
  try {
    return localStorage.getItem(storage + '.script.' + p)
  } catch {
    return null
  }
}
function load(): Config {
  try {
    const v = JSON.parse(localStorage.getItem(storage) ?? 'null')
    if (
      Array.isArray(v?.slots) &&
      v.slots.length >= 2 &&
      v.slots.length <= MAX_PLAYERS &&
      Number.isInteger(v.seed)
    )
      return {
        ...v,
        // Preserve custom scripts when loading settings from the former style selector.
        slots: v.slots.map(
          ({ controller, style, team, code, name, color }: Slot & { style?: string }, p: number) => {
            const selected = controller ?? style
            return {
              name: typeof name === 'string' ? name.slice(0, 12) : '',
              color: Number.isInteger(color) && colors[color] ? color : p,
              team: Number.isInteger(team) && team >= 0 && team < v.slots.length ? team : p,
              code,
              controller: Object.hasOwn(controllers, selected) ? selected : 'medium',
            }
          },
        ),
      }
  } catch {
    /* private mode */
  }
  return defaults()
}

export function useSettings() {
  const [config, setConfig] = useState<Config>(load)
  function change(updated: Config) {
    const slots = updated.slots.map((slot, p) => {
      if (p < config.slots.length) return slot
      return { ...slot, code: savedScript(p) ?? slot.code }
    })
    setConfig({ ...updated, slots })
  }
  useEffect(() => {
    try {
      localStorage.setItem(storage, JSON.stringify(config))
      config.slots.forEach((slot, p) => localStorage.setItem(storage + '.script.' + p, slot.code))
    } catch {
      /* session only */
    }
  }, [config])
  return { config, change }
}

// Control preferences are independent of map seeds, saved scripts and match resets.
const selectionKey = storage + '.selection'
function loadSelection(): SelectionRules {
  try {
    const saved = JSON.parse(localStorage.getItem(selectionKey) ?? 'null')
    const mode = (direction: 'right' | 'left') => {
      const value = saved?.[direction]
      return value === 'contain' || value === 'intersect' ? value : defaultSelection[direction]
    }
    return { right: mode('right'), left: mode('left'), preferUnits: saved?.preferUnits === true }
  } catch {
    return defaultSelection
  }
}

export function useSelectionRules() {
  const [rules, setRules] = useState(loadSelection)
  useEffect(() => {
    try {
      localStorage.setItem(selectionKey, JSON.stringify(rules))
    } catch {
      /* session only */
    }
  }, [rules])
  return [rules, setRules] as const
}
