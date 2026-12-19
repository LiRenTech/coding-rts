import { useEffect, useRef, type ReactNode } from 'react'

export function Modal({
  children,
  close,
  large,
  label,
}: {
  children: ReactNode
  close?: () => void
  large?: boolean
  label?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current!.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={large ? 'wide' : ''}
      onCancel={(e) => {
        // Escape belongs to the top dialog, even when it is nested in the editor.
        e.stopPropagation()
        e.preventDefault()
        close?.()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close?.()
      }}
    >
      <div>{children}</div>
    </dialog>
  )
}
