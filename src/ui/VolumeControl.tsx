import { useEffect, useState } from 'react'
import { Volume1, Volume2, VolumeX } from 'lucide-react'
import { gameAudio } from '../audio'

const storage = 'coding-rts.audio.v1'

function loadVolume() {
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? 'null')
    if (Number.isInteger(saved?.level) && saved.level > 0 && saved.level <= 100)
      return { level: saved.level as number, muted: saved.muted === true }
  } catch {
    // Storage may be disabled.
  }
  return { level: 100, muted: false }
}

export function VolumeControl() {
  const [sound, setSound] = useState(loadVolume)
  const volume = sound.muted ? 0 : sound.level

  useEffect(() => {
    gameAudio.setVolume(volume)
    try {
      localStorage.setItem(storage, JSON.stringify(sound))
    } catch {
      // Keep the setting for this session.
    }
  }, [sound, volume])

  function change(value: number) {
    setSound({ level: value || sound.level, muted: value === 0 })
  }

  return (
    <div
      className="volume"
      onKeyDown={(e) => {
        if (e.code === 'Space') e.stopPropagation()
      }}
    >
      <button
        className="icon"
        title={sound.muted ? '开启音效' : '关闭音效'}
        onClick={() => {
          change(sound.muted ? sound.level : 0)
          if (sound.muted) {
            gameAudio.setVolume(sound.level)
            gameAudio.play('toggle')
          }
        }}
      >
        {sound.muted ? <VolumeX /> : volume < 50 ? <Volume1 /> : <Volume2 />}
      </button>
      <input
        aria-label="游戏音量"
        aria-valuetext={volume + '%'}
        type="range"
        min="0"
        max="100"
        value={volume}
        onChange={(e) => change(e.currentTarget.valueAsNumber)}
        onPointerUp={() => gameAudio.play('toggle')}
      />
      <span aria-hidden="true">{volume}%</span>
    </div>
  )
}
