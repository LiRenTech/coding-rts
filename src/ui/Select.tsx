import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'

type Props = {
  label: string
  value: string | number
  items: [string, string][]
  change: (value: string) => void
  children?: ReactNode
}

export function Select({ label, value, items, change, children }: Props) {
  const id = useId()
  const field = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const selected = Math.max(
    0,
    items.findIndex(([key]) => key === String(value)),
  )
  const [active, highlight] = useState<number | null>(null)
  const open = active !== null

  useLayoutEffect(() => {
    if (!open) return
    const anchor = field.current!,
      menu = list.current!
    // Stay inside the editor dialog's top layer, but escape the scrolling sidebar.
    const rect = anchor.getBoundingClientRect()
    const gap = 5,
      margin = 8
    const below = window.innerHeight - rect.bottom - margin - gap
    const above = rect.top - margin - gap
    const width = Math.max(rect.width, menu.offsetWidth)
    const up = below < menu.offsetHeight && above > below
    menu.style.width = width + 'px'
    menu.style.left =
      Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin)) + 'px'
    menu.style.maxHeight = Math.max(0, up ? above : below) + 'px'
    menu.dataset.side = up ? 'above' : 'below'
    if (up) menu.style.bottom = window.innerHeight - rect.top + gap + 'px'
    else menu.style.top = rect.bottom + gap + 'px'

    function dismiss() {
      highlight(null)
    }
    function outside(e: Event) {
      if (e.target instanceof Node && !anchor.contains(e.target)) dismiss()
    }
    function onScroll() {
      // Focusing a field can queue a scroll event before its menu opens.
      const current = anchor.getBoundingClientRect()
      if (current.top !== rect.top || current.left !== rect.left) dismiss()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('blur', dismiss)
    }
  }, [open])

  useLayoutEffect(() => {
    if (active === null) return
    const menu = list.current!
    const item = menu.children[active] as HTMLElement
    // Scroll only the menu, never the battlefield or its sidebar.
    const top = item.offsetTop,
      bottom = top + item.offsetHeight
    if (top < menu.scrollTop) menu.scrollTop = top
    if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight
  }, [active])

  function choose(index: number) {
    highlight(null)
    trigger.current?.focus({ preventScroll: true })
    const key = items[index][0]
    if (key !== String(value)) change(key)
  }

  function keyDown(e: KeyboardEvent<HTMLButtonElement>) {
    // Do not let the same keys move the map while navigating a field.
    e.stopPropagation()
    if (e.key === 'Tab') {
      highlight(null)
      return
    }
    if (e.altKey || e.metaKey || e.ctrlKey) return
    switch (e.key) {
      case 'Enter':
      case ' ':
        if (active === null) highlight(selected)
        else choose(active)
        break
      case 'ArrowDown':
      case 'ArrowUp':
        highlight(
          active === null
            ? selected
            : Math.max(0, Math.min(items.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))),
        )
        break
      case 'Home':
        highlight(0)
        break
      case 'End':
        highlight(items.length - 1)
        break
      case 'Escape':
        if (!open) return
        highlight(null)
        break
      default: {
        if (e.key.length !== 1) return
        const index = items.findIndex(([, name]) => name.toLowerCase().startsWith(e.key.toLowerCase()))
        if (index < 0) return
        if (open) highlight(index)
        else choose(index)
      }
    }
    e.preventDefault()
  }

  return (
    <div className="select" ref={field}>
      {children}
      <button
        type="button"
        ref={trigger}
        className="select-trigger"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? id + '-' + active : undefined}
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true })
          highlight(open ? null : selected)
        }}
        onKeyDown={keyDown}
      >
        <span>{items[selected]?.[1]}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div ref={list} className="select-menu" role="listbox" aria-label={label} id={id}>
          {items.map(([key, name], i) => (
            <div
              role="option"
              key={key}
              id={id + '-' + i}
              aria-selected={i === selected}
              className={i === active ? 'highlighted' : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse') highlight(i)
              }}
              onClick={() => choose(i)}
            >
              {name}
              {i === selected && <Check size={15} strokeWidth={2.5} aria-hidden="true" />}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
