import { useImperativeHandle, useRef } from 'react'

// Bottom sheet with Cancel / title / primary action. Parent calls ref.current.open() / close().
export default function Sheet({ ref, title, submitLabel = 'Save', submitDisabled, onSubmit, onOpen, children }) {
  const dialog = useRef(null)
  useImperativeHandle(ref, () => ({
    open: (...args) => { onOpen?.(...args); dialog.current.showModal() },
    close: () => dialog.current.close(),
  }))
  return (
    <dialog ref={dialog} className="sheet" onClick={(e) => e.target === dialog.current && dialog.current.close()}>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit() }}>
        <header className="sheet-nav">
          <button type="button" className="nav-btn" onClick={() => dialog.current.close()}>Cancel</button>
          <h2>{title}</h2>
          <button type="submit" className="nav-btn strong" disabled={submitDisabled}>{submitLabel}</button>
        </header>
        {children}
      </form>
    </dialog>
  )
}
