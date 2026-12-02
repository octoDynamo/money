import { buildTree } from './lib/categories'

// <option>s for a category <select>: parents with subs become <optgroup>s, the parent itself listed first.
// groupSuffix: ' (general)' when picking where an expense goes; '' + ' and subs' in filters.
export default function CategoryOptions({ categories, groupSuffix = ' (general)' }) {
  return buildTree(categories).map((p) =>
    p.subs.length === 0 ? (
      <option key={p.id} value={p.id}>{p.name}</option>
    ) : (
      <optgroup key={p.id} label={p.name}>
        <option value={p.id}>{p.name}{groupSuffix}</option>
        {p.subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </optgroup>
    ),
  )
}
