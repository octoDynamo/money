import { ChartIcon, HomeIcon, PlusIcon } from './icons'

const TABS = [
  ['home', 'Home', HomeIcon],
  ['insights', 'Insights', ChartIcon],
]

export default function TabBar({ tab, onTab, onAdd }) {
  const [home, insights] = TABS.map(([id, label, Glyph]) => (
    <button key={id} className="tab" aria-current={tab === id ? 'page' : undefined} onClick={() => onTab(id)}>
      <Glyph />
      <span>{label}</span>
    </button>
  ))

  return (
    <nav className="tabbar" aria-label="Main">
      {home}
      <button className="tab-add" aria-label="Add transaction" onClick={onAdd}><PlusIcon /></button>
      {insights}
    </nav>
  )
}
