import { useEffect, useState } from 'react'
import { controllers, type Config, type Slot } from '../game/model'
import { sample } from '../ai/sample'

export const newSlot = (p: number): Slot => ({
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
      v.slots.length <= 8 &&
      Number.isInteger(v.seed)
    )
      return {
        ...v,
        // Preserve custom scripts when loading settings from the former style selector.
        slots: v.slots.map(({ controller, style, team, code }: Slot & { style?: string }) => {
          const selected = controller ?? style
          return { team, code, controller: Object.hasOwn(controllers, selected) ? selected : 'medium' }
        }),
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
