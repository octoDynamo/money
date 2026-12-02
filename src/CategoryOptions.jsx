import { buildTree } from './lib/categories'

// <option>s for a category <select>: parents with subs become <optgroup>s, the parent itself listed first.
export default function CategoryOptions({ categories }) {
  return buildTree(categories).map((p) =>
    p.subs.length === 0 ? (
      <option key={p.id} value={p.id}>{p.name}</option>
    ) : (
      <optgroup key={p.id} label={p.name}>
        <option value={p.id}>{p.name} (general)</option>
        {p.subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </optgroup>
    ),
  )
}
