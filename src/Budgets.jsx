import { budgetStatus } from './lib/planning'
import { formatDhShort } from './lib/money'

// Progress bars for categories that have a monthly budget, worst first.
export default function Budgets({ categories, expenses, onEdit }) {
  const list = budgetStatus(categories, expenses)
  return (
    <section className="group-section">
      <div className="group-head">
        <h2 className="group-title">Budgets</h2>
        <button className="link-btn" onClick={onEdit}>{list.length ? 'Edit' : 'Set Up'}</button>
      </div>
      {list.length === 0 ? (
        <p className="group-footer">Give categories a monthly budget to see how much is left this cycle.</p>
      ) : (
        <ul className="group">
          {list.map((b) => {
            const level = b.ratio >= 1 ? 'over' : b.ratio >= 0.8 ? 'near' : 'ok'
            return (
              <li key={b.id} className="cell budget">
                <span className="cell-text">{b.name}
                  <small className={level}>{b.left >= 0 ? `${formatDhShort(b.left)} left` : `${formatDhShort(-b.left)} over`} · {formatDhShort(b.spent)} of {formatDhShort(b.budget)}</small>
                </span>
                <span className="cell-value">{Math.round(b.ratio * 100)} %</span>
                <span className="meter"><span className={`budget-fill ${level}`} style={{ '--share': Math.min(b.ratio, 1) }} /></span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
