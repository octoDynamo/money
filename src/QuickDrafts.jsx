// Editable preview of what the parser understood. Each draft can be fixed before saving.
import { toneFor } from './lib/greeting'
import { rootOf } from './lib/categories'
import CategoryOptions from './CategoryOptions'
import { IncomeIcon, TransferIcon } from './icons'

export default function QuickDrafts({ drafts, accounts, categories, onChange, onRemove }) {
  const name = (id) => accounts.find((a) => a.id === id)?.name ?? '?'

  return (
    <ul className="group drafts">
      {drafts.map((d, i) => {
        const uncertain = d.amountText === '' || (d.type === 'expense' && (d.category === '' || (d.source === 'model' && d.confidence < 0.6)))
        const [newParent, newSub] = d.category.startsWith('new:') ? d.category.slice(4).split('/') : []
        const picked = categories.find((c) => c.id === d.category)
        const catName = newSub ?? picked?.name
        const groupName = newParent ?? rootOf(d.category, categories)?.name
        const tone = d.type === 'income' ? 'income' : d.type === 'transfer' || !catName ? 'neutral' : toneFor(groupName)
        const icon = d.type === 'income' ? <IncomeIcon size={18} /> : d.type === 'transfer' ? <TransferIcon size={18} /> : (catName?.[0] ?? '?').toUpperCase()
        const set = (patch) => onChange(i, patch)
        return (
          <li key={i} className={`draft${uncertain ? ' uncertain' : ''}`}>
            <div className="draft-top">
              <span className={`squircle tone-${tone}`} aria-hidden="true">{icon}</span>
              <input className="draft-note" aria-label="Description" value={d.note} placeholder="Description" onChange={(e) => set({ note: e.target.value })} />
              <input className="draft-amount" aria-label="Amount" inputMode="decimal" placeholder="Amount" value={d.amountText} onChange={(e) => set({ amountText: e.target.value })} />
              <button type="button" className="draft-remove" aria-label="Remove item" onClick={() => onRemove(i)}>×</button>
            </div>
            <div className="draft-meta">
              {d.type === 'expense' && (
                <select aria-label="Category" value={d.category} onChange={(e) => set({ category: e.target.value, touched: true })}>
                  <option value="">Choose category</option>
                  {d.suggestion && !categories.some((c) => c.name === d.suggestion.sub) && (
                    <option value={`new:${d.suggestion.parent}/${d.suggestion.sub}`}>New: {d.suggestion.parent} › {d.suggestion.sub}</option>
                  )}
                  <CategoryOptions categories={categories} />
                </select>
              )}
              {d.type === 'expense' && d.source === 'model' && !d.touched && <span className="draft-ai" title="Suggested by the on-device model">✦ Suggested</span>}
              {d.type === 'income' && <span className="draft-tag">Income</span>}
              {d.type === 'transfer' ? (
                <span className="draft-tag">{name(d.accountId)} → {name(d.toAccountId)}</span>
              ) : (
                <select aria-label="Account" value={d.accountId ?? ''} onChange={(e) => set({ accountId: e.target.value })}>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              )}
              <input type="date" aria-label="Date" value={d.date} onChange={(e) => set({ date: e.target.value })} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
