import { useEffect, useRef } from 'react'
import { EditorView, basicSetup } from 'codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { tags as tag } from '@lezer/highlight'
import { W, H, HQ_PROTECTION_RADIUS } from '../game/model'
import { sample } from '../ai/sample'
import { CodeXml, Save, RotateCcw, X } from 'lucide-react'

export default function Editor({
  value,
  save,
  close,
  name,
}: {
  value: string
  save: (v: string) => void
  close: () => void
  name: string
}) {
  const ref = useRef<HTMLDivElement>(null),
    editor = useRef<EditorView | null>(null)
  useEffect(() => {
    const v = new EditorView({
      parent: ref.current!,
      doc: value,
      extensions: [
        basicSetup,
        javascript(),
        syntaxHighlighting(
          HighlightStyle.define([
            { tag: tag.keyword, color: '#cf9bf6' },
            { tag: tag.string, color: '#baea87' },
            { tag: tag.number, color: '#fdc575' },
            { tag: tag.comment, color: '#89a493' },
            { tag: tag.function(tag.variableName), color: '#7ec6ff' },
            { tag: tag.propertyName, color: '#8bdbe1' },
          ]),
        ),
        EditorView.theme(
          {
            '&': { height: '100%', backgroundColor: '#10161f', color: '#e0e7ed' },
            '.cm-content': { caretColor: '#bcfa6e' },
            '.cm-gutters': { backgroundColor: '#161e29', border: 'none', color: '#78899b' },
            '.cm-scroller': {
              fontFamily: 'Menlo, Consolas, monospace',
              fontSize: '14px',
              lineHeight: '1.7',
            },
            '.cm-activeLine,.cm-activeLineGutter': { backgroundColor: '#263140' },
            '.cm-selectionBackground,&.cm-focused .cm-selectionBackground': {
              backgroundColor: '#344e68!important',
            },
          },
          { dark: true },
        ),
      ],
    })
    editor.current = v
    return () => v.destroy()
  }, [value])
  return (
    <>
      <div className="dialog-title">
        <CodeXml />{name} · AI 脚本
        <button className="icon" title="关闭" onClick={close}>
          <X />
        </button>
      </div>
      <div className="editor" ref={ref} />
      <details className="api">
        <summary>JavaScript 指令参考</summary>
        <p>
          每游戏秒调用一次 onTick，返回最多 64 条指令。units 为己方实体，enemies 为敌方实体。每项含
          id、kind、x、y、hp、angle、aim、queue 和 building。width 和 height 是地图宽高。
        </p>
        <pre>{`{type: "move" | "advance", ids: [4,5], x: 32, y: 24}
{type: "attack", ids: [4], target: 7}
{type: "stop", ids: [4]}
{type: "train", id: 2, kind: "heavy"}
{type: "build", kind: "airfield", x: 14, y: 18}`}</pre>
        <p>
          地图 {W} × {H}，左上角为原点。建筑中心与每座敌方大本营的距离必须大于 hqProtectionRadius（
          {HQ_PROTECTION_RADIUS} 格）。建筑数量不限。海军工厂建在水面，其他建筑建在平地。 建筑有
          hq、mine、factory、airfield、port、turret、cannon、aa。陆军 tank / heavy，空军 heli / bomber /
          jet，海军 ship / cruiser / sub。
        </p>
      </details>
      <footer>
        <button
          className="secondary"
          onClick={() => {
            const v = editor.current!
            v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: sample } })
          }}
        >
          <RotateCcw />
          恢复示例
        </button>
        <button className="primary" onClick={() => save(editor.current!.state.doc.toString())}>
          <Save />
          保存并使用
        </button>
      </footer>
    </>
  )
}
