import { useEffect, useRef, useState, type RefObject } from 'react'
import { Check, Copy } from 'lucide-react'

export function CopyButton({
  text,
  label,
  source,
  className,
}: {
  text: string
  label: string
  source: RefObject<HTMLElement | null>
  className: string
}) {
  const [feedback, setFeedback] = useState<{ text: string; copied: boolean }>()
  const request = useRef(0)
  useEffect(() => {
    if (!feedback?.copied) return
    const timer = window.setTimeout(() => setFeedback(undefined), 2500)
    return () => window.clearTimeout(timer)
  }, [feedback])
  async function copy() {
    const id = ++request.current
    let copied = true
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const el = source.current
      if (!el || id !== request.current) return
      if (el instanceof HTMLTextAreaElement) {
        el.focus()
        el.select()
      } else {
        window.getSelection()?.selectAllChildren(el)
      }
      // The Clipboard API may be unavailable on a local HTTP server.
      try {
        copied = document.execCommand('copy')
      } catch {
        copied = false
      }
    }
    if (id === request.current) setFeedback({ text, copied })
  }
  const status = feedback?.text === text ? feedback.copied : undefined
  return (
    <button className={className} onClick={copy} aria-live="polite">
      {status ? <Check size={16} /> : <Copy size={16} />}
      {status === undefined ? label : status ? '已复制' : '已全选，请手动复制'}
    </button>
  )
}
