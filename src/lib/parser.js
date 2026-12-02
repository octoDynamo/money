// Rule-based parser: "taxi 35 cash, café 12 et courses 240 CIH hier" -> transaction drafts.
// Pure function (no network, no React) so it can be tested and later swapped for a model.
import { toISODate } from './dates.js'

export const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ')

const SEPARATORS = /\s*(?:(?<!\d),|,(?!\d)|[;\n+]|\bet\b|\band\b|\bpuis\b|\bthen\b|\bw\b)\s*/i
const CURRENCY = new Set(['dh', 'dhs', 'dirham', 'dirhams', 'mad', 'drh', 'derham', 'درهم'])
const STOP = new Set(('j ai je jai i ve paye payer paid achete acheter bought pris took ' +
  'pour for de du des d le la les l un une a au aux avec with en on in the of my mon ma mes ' +
  'chri chrit khlst khlast b f dyal').split(' '))

const CASH_WORDS = ['cash', 'liquide', 'espece', 'especes', 'flouss']
const CARD_WORDS = ['carte', 'cb', 'visa', 'card', 'mastercard']
const INCOME_WORDS = ['salaire', 'salary', 'paie', 'recu', 'received', 'remboursement', 'refund', 'prime', 'bonus']
const WITHDRAW_WORDS = ['retrait', 'withdrawal', 'withdraw', 'atm', 'guichet']
const DEPOSIT_WORDS = ['versement', 'depot', 'deposit']

const WEEKDAYS = [
  ['dimanche', 'sunday', 'l7ad', 'lhad'], ['lundi', 'monday', 'tnin'], ['mardi', 'tuesday', 'tlat'],
  ['mercredi', 'wednesday', 'larb3', 'larba'], ['jeudi', 'thursday', 'lkhmis'], ['vendredi', 'friday', 'jm3a', 'jemaa'],
  ['samedi', 'saturday', 'sebt'],
]
const RELATIVE = { aujourd: 0, auj: 0, today: 0, lyoum: 0, hier: -1, yesterday: -1, lbare7: -1, lbareh: -1, lbarah: -1 }

// Common words -> a default Parent › Sub. Used to pick one of your categories, or suggest creating it.
export const BUILTIN = {
  Food: {
    Breakfast: ['ftour', 'petit dejeuner', 'breakfast', 'msemen', 'baghrir', 'harcha', 'croissant', 'beghrir'],
    Lunch: ['dejeuner', 'lunch', 'ghda', 'lghda'],
    Dinner: ['diner', 'dinner', 'acha', 'l3cha'],
    Groceries: ['courses', 'marjane', 'carrefour', 'bim', 'aswak', 'hanout', 'epicerie', 'groceries', 'supermarche', 'lait', 'pain', 'khobz', 'khodra', 'fruits'],
    Café: ['cafe', 'coffee', 'qahwa', 'kahwa', 'atay', 'starbucks', 'nos nos'],
    Restaurants: ['restaurant', 'resto', 'pizza', 'burger', 'tacos', 'sandwich', 'glovo', 'mcdo', 'kfc', 'sushi'],
  },
  Transport: {
    Taxi: ['taxi', 'petit taxi', 'grand taxi', 'uber', 'careem', 'indrive', 'heetch', 'yango'],
    Fuel: ['essence', 'gasoil', 'carburant', 'fuel', 'benzine'],
    'Public transport': ['tram', 'tramway', 'bus', 'train', 'oncf', 'busway', 'ctm'],
    Parking: ['parking', 'peage', 'gardien'],
  },
  Fun: {
    Sport: ['sport', 'salle', 'gym', 'foot', 'padel', 'piscine', 'fitness'],
    Billiard: ['billard', 'billiard', 'billiardo', 'snooker'],
    Cinema: ['cinema', 'film', 'megarama'],
    Outings: ['sortie', 'soiree', 'bar', 'chicha', 'concert'],
    Streaming: ['netflix', 'spotify', 'youtube', 'shahid', 'disney'],
  },
  Home: {
    Rent: ['loyer', 'rent', 'kra'],
    Bills: ['facture', 'electricite', 'eau', 'lydec', 'redal', 'amendis', 'onee'],
    Internet: ['internet', 'wifi', 'fibre', 'adsl'],
    Phone: ['recharge', 'iam', 'inwi', 'orange', 'forfait'],
  },
  Health: {
    Pharmacy: ['pharmacie', 'dwa', 'medicament'],
    Doctor: ['medecin', 'doctor', 'clinique', 'dentiste', 'analyse'],
  },
  Shopping: {
    Clothes: ['vetements', 'habits', 'chaussures', 'zara', 'hm', 'lc waikiki', 'defacto'],
    Online: ['amazon', 'jumia', 'aliexpress', 'temu', 'shein'],
  },
}

// Amount tokens: 35, 35dh, 12,50, 12.50, 1.200, 1 200 (already merged), 1,200.
const AMOUNT = /^(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,](\d{1,2}))?(dhs?|mad|dirhams?)?$/

function amountOf(token) {
  const m = token.match(AMOUNT)
  if (!m) return null
  const whole = Number(m[1].replace(/[.,]/g, ''))
  return whole * 100 + Number((m[2] ?? '').padEnd(2, '0'))
}

function tokenize(segment) {
  // Join "1 200" into "1200" before splitting on spaces.
  const s = segment.replace(/(\d)\s(?=\d{3}\b)/g, '$1')
  return s.split(/\s+/).filter(Boolean).map((raw) => ({ raw, n: norm(raw).replace(/[^\p{L}\p{N}.,/-]/gu, '') }))
}

function dateOf(n, today) {
  if (n in RELATIVE) return shift(today, RELATIVE[n])
  if (n === 'avant-hier' || n === 'avanthier') return shift(today, -2)
  const wd = WEEKDAYS.findIndex((names) => names.includes(n))
  if (wd >= 0) return shift(today, -((today.getDay() - wd + 7) % 7))
  const m = n.match(/^(\d{1,2})[/-](\d{1,2})$/)
  if (m) {
    const d = new Date(today.getFullYear(), Number(m[2]) - 1, Number(m[1]))
    if (d > today) d.setFullYear(d.getFullYear() - 1)
    return toISODate(d)
  }
  return null
}
const shift = (d, days) => toISODate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days))

function accountOf(n, accounts) {
  const byName = accounts.find((a) => norm(a.name) === n)
  if (byName) return byName.id
  if (CASH_WORDS.includes(n)) return accounts.find((a) => a.type === 'cash')?.id ?? null
  if (CARD_WORDS.includes(n)) return accounts.find((a) => a.type === 'bank')?.id ?? null
  return null
}

// Splits "taxi 35 cash cafe 12" into one chunk per amount; modifiers right after an amount stay with it.
function chunk(tokens, isModifier) {
  const amounts = tokens.filter((t) => amountOf(t.n) !== null).length
  if (amounts <= 1) return [tokens]
  const out = []
  let cur = []
  let seen = false
  for (const t of tokens) {
    const isAmount = amountOf(t.n) !== null
    if (seen && !isAmount && !isModifier(t) && !CURRENCY.has(t.n)) {
      out.push(cur)
      cur = []
      seen = false
    }
    cur.push(t)
    if (isAmount) seen = true
  }
  out.push(cur)
  return out
}

function categoryFor(words, { rules, categories }) {
  const phrase = words.join(' ')
  const candidates = [phrase, ...words]
  const named = (name) => categories.find((k) => norm(k.name) === norm(name))
  for (const c of candidates) if (rules.has(c)) return { categoryId: rules.get(c), source: 'rule', keyword: c }
  for (const c of candidates) {
    const cat = categories.find((k) => norm(k.name) === c)
    if (cat) return { categoryId: cat.id, source: 'name', keyword: c }
  }
  for (const c of candidates) {
    for (const [parent, subs] of Object.entries(BUILTIN)) {
      for (const [sub, keys] of Object.entries(subs)) {
        if (!keys.includes(c)) continue
        const existing = named(sub)
        if (existing) return { categoryId: existing.id, source: 'builtin', keyword: c }
        // You have the parent (e.g. Transport) but not the sub (Taxi): use the parent, offer the sub.
        const top = named(parent)
        return { categoryId: top?.id ?? null, suggestion: { parent, sub }, source: top ? 'builtin' : 'suggestion', keyword: c }
      }
    }
  }
  return { categoryId: null, source: 'none', keyword: phrase || null }
}

export function parse(text, { accounts = [], rules = new Map(), categories = [], today = new Date(), defaultAccountId = null } = {}) {
  const ctx = { rules, categories }
  const isModifier = (t) => accountOf(t.n, accounts) !== null || dateOf(t.n, today) !== null
  const items = []
  let account = defaultAccountId ?? accounts[0]?.id ?? null
  let date = toISODate(today)

  for (const segment of text.split(SEPARATORS)) {
    for (const tokens of chunk(tokenize(segment), isModifier)) {
      let amount = null
      let type = 'expense'
      const words = []
      const display = []
      for (const t of tokens) {
        const a = amountOf(t.n)
        if (a !== null && amount === null) { amount = a; continue }
        if (CURRENCY.has(t.n)) continue
        const acc = accountOf(t.n, accounts)
        if (acc) { account = acc; continue }
        const d = dateOf(t.n, today)
        if (d) { date = d; continue }
        if (INCOME_WORDS.includes(t.n)) type = 'income'
        if (WITHDRAW_WORDS.includes(t.n)) type = 'withdraw'
        if (DEPOSIT_WORDS.includes(t.n)) type = 'deposit'
        if (STOP.has(t.n) || !t.n) continue
        words.push(t.n)
        display.push(t.raw)
      }
      if (amount === null && words.length === 0) continue

      const item = { amount, date, accountId: account, toAccountId: null, type, note: display.join(' ') || null, categoryId: null }
      if (type === 'withdraw' || type === 'deposit') {
        const bank = accounts.find((a) => a.type === 'bank')?.id ?? null
        const cash = accounts.find((a) => a.type === 'cash')?.id ?? null
        const mentioned = account !== defaultAccountId ? account : null
        item.type = 'transfer'
        item.accountId = type === 'withdraw' ? (mentioned && mentioned !== cash ? mentioned : bank) : cash
        item.toAccountId = type === 'withdraw' ? cash : (mentioned && mentioned !== cash ? mentioned : bank)
        item.source = 'rule'
      } else if (type === 'expense') {
        Object.assign(item, categoryFor(words, ctx))
      } else {
        item.source = 'rule'
      }
      item.confidence = amount === null ? 0
        : { rule: 1, name: 0.95, builtin: 0.85, suggestion: 0.6, none: 0.3 }[item.source] ?? 0.9
      items.push(item)
    }
  }
  return items
}
