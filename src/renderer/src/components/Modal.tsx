import type { ReactNode } from 'react'

interface ModalProps {
  title: string
  description: string
  children: ReactNode
}

export function Modal({ title, description, children }: ModalProps) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div className="modal-card">
        <h2 id="modal-title" className="modal-title">
          {title}
        </h2>
        <p className="modal-desc">{description}</p>
        <div className="modal-actions">{children}</div>
      </div>
    </div>
  )
}
