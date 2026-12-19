import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import {
  Dice5,
  Scan,
  Minus,
  Plus,
  Map as MapIcon,
  Check,
  Mouse,
  Move,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import { gameAudio } from '../audio'
import { MAX_ZOOM } from '../render/camera'
import { World } from '../render/world'
import { defs, footprintLabel } from '../game/catalog'
import type { Point } from '../game/model'

import { bindCameraControls } from './cameraControls'
import { useBattlefieldInput, type InputProps } from './useBattlefieldInput'

export type Camera = { focus: (p: Point) => void; reset: () => void }
type Props = InputProps & {
  ref: Ref<Camera>
  sidebarOpen: boolean
  toggleSidebar: () => void
  seed: (n: number) => void
}
export function Battlefield(props: Props) {
  const host = useRef<HTMLDivElement>(null),
    view = useRef<World | null>(null)

  const { press, handlers } = useBattlefieldInput(props, view)
  const zoomLabel = useRef<HTMLElement>(null),
    minus = useRef<HTMLButtonElement>(null),
    plus = useRef<HTMLButtonElement>(null)
  const [placementError, setPlacementError] = useState('')
  const [editing, setEditing] = useState(false),
    [error, setError] = useState('')

  const { map, live, state, config, build } = props
  const notice = build
    ? placementError ||
      `点击放置${defs[build].name} ${footprintLabel(build)} · 拖动成排 · 圈外自动前往 · 右键取消`
    : state.notice
  const sidebarLabel = props.sidebarOpen ? '折叠侧栏' : '展开侧栏'
  useImperativeHandle(props.ref, () => ({
    focus(p) {
      view.current?.focus(p)
    },
    reset() {
      view.current?.reset()
    },
  }))
  useEffect(() => {
    const el = host.current!,
      v = new World(
        el,
        (view) => {
          const { zoom, min } = view
          gameAudio.setView(view)
          if (zoomLabel.current) zoomLabel.current.textContent = Math.round(zoom * 100) + '%'
          if (minus.current) minus.current.disabled = zoom <= min + 0.0001
          if (plus.current) plus.current.disabled = zoom >= MAX_ZOOM
        },
        setPlacementError,
      )
    view.current = v
    v.init().catch((e) => setError(e.message))

    const unbind = bindCameraControls(el, v, () => {
      press.current = null
    })
    return () => {
      unbind()
      v.destroy()
      view.current = null
    }
  }, [])
  useEffect(() => {
    view.current?.update(props)
  }, [props])
  useEffect(() => {
    setEditing(false)
    view.current?.start(live && !config.watch, map)
  }, [map, live])
  return (
    <main className={'battlefield ' + (build ? 'placing' : '')}>
      <div
        ref={host}
        className="stage"
        aria-label="游戏地图"
        {...handlers}
        onAuxClick={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
      />
      <button
        type="button"
        className="sidebar-toggle glass"
        aria-controls="sidebar"
        aria-expanded={props.sidebarOpen}
        aria-label={sidebarLabel}
        title={sidebarLabel}
        onMouseDown={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.code === 'Space') e.stopPropagation()
        }}
        onClick={props.toggleSidebar}
      >
        <ChevronRight size={19} strokeWidth={2.5} aria-hidden="true" />
      </button>
      {error && <div className="map-error">战场载入失败 · {error}</div>}
      {!live && (
        <div className="seed-bar glass">
          <MapIcon size={18} />
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                props.seed(Number(new FormData(e.currentTarget).get('seed')))
                setEditing(false)
              }}
            >
              <input
                name="seed"
                type="number"
                min={1}
                max={999999999}
                required
                defaultValue={map.seed}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditing(false)
                }}
              />
              <button className="icon" title="应用种子">
                <Check size={17} />
              </button>
            </form>
          ) : (
            <button className="seed" title="输入地图种子" onClick={() => setEditing(true)}>
              <span>地图种子</span> <strong>{map.seed}</strong>
              <ChevronDown size={14} />
            </button>
          )}
          <i />
          <button
            className="dice"
            aria-label="随机生成"
            onClick={() => props.seed(100000 + Math.floor(Math.random() * 900000))}
          >
            <Dice5 size={18} />
            <span>随机生成</span>
          </button>
        </div>
      )}
      <div className="zoom glass">
        <button
          title="缩小"
          ref={minus}
          onClick={() => {
            view.current!.camera(view.current!.zoom / 1.35)
          }}
        >
          <Minus size={17} />
        </button>
        <b ref={zoomLabel} aria-label="当前倍率" />
        <button
          title="放大"
          ref={plus}
          onClick={() => {
            view.current!.camera(view.current!.zoom * 1.35)
          }}
        >
          <Plus size={17} />
        </button>
        <i />
        <button
          title="全图视角 (Home)"
          onClick={() => {
            view.current!.reset()
          }}
        >
          <Scan size={17} />
        </button>
      </div>
      {!live && (
        <div className="hint glass">
          <Mouse size={15} />
          滚轮缩放
          <i />
          <Move size={16} />
          中键或右键拖动平移
        </div>
      )}
      {live && notice && <div className="toast glass">{notice}</div>}
    </main>
  )
}
