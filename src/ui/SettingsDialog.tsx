import { useState } from 'react'
import { ArrowLeft, ArrowRight, MousePointer2, RotateCcw, Settings, X } from 'lucide-react'
import { portrait } from '../render/art'
import { defaultSelection, type SelectionRules } from '../render/selection'
import { Modal } from './Dialogs'

export function SettingsDialog({
  rules,
  change,
  close,
}: {
  rules: SelectionRules
  change: (rules: SelectionRules) => void
  close: () => void
}) {
  const [tank] = useState(() => portrait('tank', 0).toDataURL())
  return (
    <Modal close={close} label="设置">
      <div className="dialog-title">
        <Settings />
        设置
        <button className="icon" onClick={close} title="关闭">
          <X />
        </button>
      </div>
      <div className="selection-settings">
        <h3>鼠标框选</h3>
        <p>按住左键拖动，选中结果实时更新。按住 Shift 可追加选择。</p>
        <div className="selection-directions">
          {(['right', 'left'] as const).map((direction) => {
            const right = direction === 'right'
            const label = right ? '从左到右' : '从右到左'
            const mode = rules[direction]
            const contain = mode === 'contain'
            return (
              <section key={direction}>
                <h4>
                  {right ? <ArrowRight /> : <ArrowLeft />}
                  {label}
                </h4>
                <svg className="selection-example" viewBox="0 0 240 108" aria-hidden="true">
                  <g transform={right ? undefined : 'translate(240 0) scale(-1 1)'}>
                    {[58, 119, 180].map((x, i) => (
                      <g key={x} transform={`translate(${x} 50)`}>
                        {(!contain || i < 2) && (
                          <circle r="22" fill="#b3f75e22" stroke="#e3ffae" strokeWidth="1.5" />
                        )}
                        <image href={tank} width="46" height="46" x="-23" y="-23" />
                      </g>
                    ))}
                    <rect
                      x="19"
                      y="15"
                      width="156"
                      height="70"
                      fill="#b3f75e18"
                      stroke="#dbffac"
                      strokeWidth="1.6"
                      strokeDasharray={contain ? '7 5' : undefined}
                    />
                    <MousePointer2 x="171" y="81" size={20} fill="#14202a" stroke="#ecf6fa" />
                  </g>
                </svg>
                <div className="mode" role="group" aria-label={label}>
                  {(['intersect', 'contain'] as const).map((value) => (
                    <button
                      key={value}
                      className={mode === value ? 'active' : ''}
                      aria-pressed={mode === value}
                      onClick={() => change({ ...rules, [direction]: value })}
                    >
                      {value === 'intersect' ? '碰撞框选' : '完全覆盖'}
                    </button>
                  ))}
                </div>
                <p>{contain ? '虚线框 · 完全框住才选中' : '实线框 · 碰到就选中'}</p>
              </section>
            )
          })}
        </div>
        <label className="selection-priority">
          <span>
            <strong id="prefer-units-label">优先选中单位</strong>
            <small id="prefer-units-hint">同时框选单位和建筑时，只选中单位。</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-labelledby="prefer-units-label"
            aria-describedby="prefer-units-hint"
            checked={rules.preferUnits}
            onChange={(event) => change({ ...rules, preferUnits: event.target.checked })}
          />
        </label>
      </div>
      <footer className="settings-actions">
        <button className="subtle" onClick={() => change(defaultSelection)}>
          <RotateCcw size={15} />
          恢复默认
        </button>
        <button className="primary" onClick={close}>
          完成
        </button>
      </footer>
    </Modal>
  )
}
