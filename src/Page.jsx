import { ChevronLeft } from './icons'

// Full-screen pushed page with an iOS-style back button and large title.
export default function Page({ title, onBack, action, children }) {
  return (
    <section className="page">
      <nav className="page-nav">
        <button className="back" onClick={onBack}><ChevronLeft size={22} /> Back</button>
        {action}
      </nav>
      <h1 className="page-title">{title}</h1>
      {children}
    </section>
  )
}
