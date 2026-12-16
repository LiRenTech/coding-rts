import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EditorView, basicSetup } from 'codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { tags as tag } from '@lezer/highlight'
import { playerName, controllers, type Config, type Controller } from '../game/model'
import { Select } from './Select'
import { scriptFor } from '../ai/presets'
import { sample } from '../ai/sample'
import { ArrowUpRight, BookOpen, CodeXml, Play, Save, RotateCcw, Sparkles, X } from 'lucide-react'
import { PromptDialog } from './PromptDialog'
import { ScriptTest, useScriptTest } from './ScriptTest'

export default function Editor({
  config,
  drafts,
  initialSource,
  playerSelect,
  save,
  close,
  p,
}: {
  config: Config
  drafts: Map<string, string>
  initialSource: Controller
  playerSelect: ReactNode
  save: (v: string) => void
  close: () => void
  p: number
}) {
  const slot = config.slots[p]
  const { trial, setTrial } = useScriptTest(config, p)
  const running = trial && !trial.result
  const [promptOpen, showPrompt] = useState(false)
  const [source, setSource] = useState<Controller | 'sample'>(initialSource)
  const original = source === 'sample' ? sample : scriptFor({ ...slot, controller: source })
  const draftKey = p + ':' + source
  const ref = useRef<HTMLDivElement>(null),
    editor = useRef<EditorView | null>(null)
  useEffect(() => {
    const v = new EditorView({
      parent: ref.current!,
      doc: drafts.get(draftKey) ?? original,
      extensions: [
        basicSetup,
        javascript(),
        EditorView.updateListener.of(({ docChanged }) => {
          if (docChanged) setTrial(undefined)
        }),
        EditorView.clipboardInputFilter.of((text, state) => {
          // Some chat clients copy a fenced block even when asked for plain JS.
          if (state.selection.main.to - state.selection.main.from !== state.doc.length) return text
          const block = /^\s*```(?:javascript|js)?[ \t]*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(text)
          return block && !block[1].includes('```') ? block[1] : text
        }),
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
    return () => {
      drafts.set(draftKey, v.state.doc.toString())
      v.destroy()
    }
  }, [drafts, draftKey, original, setTrial])
  return (
    <>
      <div className="dialog-title">
        <CodeXml />
        <span>{playerName(slot, p)} · AI 脚本</span>
        {playerSelect}
        <button className="icon" title="关闭" onClick={close}>
          <X />
        </button>
      </div>
      <div className="script-source">
        <Select
          label="脚本来源"
          items={[...Object.entries(controllers), ['sample', '入门示例']]}
          value={source}
          change={(v) => {
            setTrial(undefined)
            setSource(v as typeof source)
          }}
        />
        <a
          className="secondary manual-link"
          href="./api.html"
          target="_blank"
          rel="noopener"
          title="在新标签页打开 API 手册"
        >
          <BookOpen /> API 手册 <ArrowUpRight size={14} />
        </a>
        <button className="secondary prompt-open" onClick={() => showPrompt(true)}>
          <Sparkles /> 获取 AI 提示词
        </button>
      </div>
      <div className="editor" ref={ref} />
      {trial?.result && (
        <ScriptTest
          result={trial.result}
          close={() => setTrial(undefined)}
          locate={(number) => {
            const v = editor.current!
            const line = v.state.doc.line(number)
            v.dispatch({ selection: { anchor: line.from, head: line.to }, scrollIntoView: true })
            v.focus()
          }}
        />
      )}
      <footer>
        <button
          className="secondary restore"
          title="恢复原稿"
          aria-label="恢复原稿"
          onClick={() => {
            const v = editor.current!
            v.dispatch({
              changes: { from: 0, to: v.state.doc.length, insert: original },
              selection: { anchor: 0 },
              scrollIntoView: true,
            })
          }}
        >
          <RotateCcw />
          <span>恢复原稿</span>
        </button>
        <span className="save-note">保存将覆盖该玩家的自编脚本，原版预设不变。</span>
        <button
          className="secondary test-run"
          title="按当前地图和分队试跑开局 10 秒，不保存代码"
          disabled={running}
          onClick={() => setTrial({ source: editor.current!.state.doc.toString() })}
        >
          <Play />
          {running ? '测试中…' : '测试运行'}
        </button>
        <button className="primary" onClick={() => save(editor.current!.state.doc.toString())}>
          <Save />
          保存并使用
        </button>
      </footer>
      {promptOpen && (
        <PromptDialog
          close={() => showPrompt(false)}
          replace={() => {
            showPrompt(false)
            const v = editor.current!
            v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } })
            requestAnimationFrame(() => v.focus())
          }}
        />
      )}
    </>
  )
}
