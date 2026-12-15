import { useEffect, useState } from 'react'
import type { Config, Slot } from '../game/model'
import { sample } from '../ai/sample'

const rotation = ['balanced', 'heavy', 'rush', 'air'] as const
export const newSlot = (p: number): Slot => ({
  team: p,
  style: rotation[p % rotation.length],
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
      return v as Config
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
