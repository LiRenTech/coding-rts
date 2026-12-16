import { useRef, useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import { defaultStrategy, promptFor } from '../ai/prompt'
import { CopyButton } from './CopyButton'
import { Modal } from './Dialogs'

export function PromptDialog({ close, replace }: { close: () => void; replace: () => void }) {
  const [strategy, setStrategy] = useState('')
  const preview = useRef<HTMLTextAreaElement>(null)
  const prompt = promptFor(strategy)
  return (
    <Modal close={close} label="获取 AI 提示词">
      <div className="dialog-title">
        <Sparkles />
        获取 AI 提示词
        <button className="icon" title="关闭提示词" onClick={close}>
          <X />
        </button>
      </div>
      <div className="prompt-body">
        <ol>
          <li>复制提示词，粘贴到 DeepSeek、豆包等 AI 对话中并发送。</li>
          <li>复制 AI 返回的代码，回到这里点「返回并全选代码」。</li>
          <li>粘贴后点「测试运行」。报错可复制给 AI 修改，通过后点「保存并使用」。</li>
        </ol>
        <label htmlFor="strategy">
          战术要求 <small>可选，留空使用下方默认战术</small>
        </label>
        <textarea
          id="strategy"
          rows={2}
          placeholder={defaultStrategy}
          value={strategy}
          onChange={(e) => setStrategy(e.target.value)}
        />
        <label htmlFor="prompt">
          完整提示词 <small>已包含游戏 API，不包含当前脚本</small>
        </label>
        <textarea ref={preview} id="prompt" value={prompt} readOnly />
      </div>
      <footer>
        <button className="secondary" onClick={replace}>
          返回并全选代码
        </button>
        <CopyButton className="primary" label="复制提示词" text={prompt} source={preview} />
      </footer>
    </Modal>
  )
}
