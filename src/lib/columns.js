// Exactly the columns each Supabase table has. Local rows also carry bookkeeping (dirty, rev,
// sync_error) and fields some tables don't have (created_at on settings); sending any unknown
// column makes Supabase reject the whole upload, so only these are sent.
export const COLUMNS = {
  accounts: ['id', 'user_id', 'name', 'type', 'opening_balance', 'archived', 'created_at', 'deleted_at'],
  categories: ['id', 'user_id', 'name', 'description', 'monthly_budget', 'parent_id', 'fixed', 'created_at', 'deleted_at'],
  transactions: ['id', 'user_id', 'type', 'amount', 'account_id', 'to_account_id', 'category_id', 'occurred_on',
    'note', 'raw_text', 'status', 'source', 'confidence', 'recurring_id', 'goal_id', 'created_at', 'deleted_at'],
  recurring: ['id', 'user_id', 'name', 'type', 'amount', 'account_id', 'category_id', 'day_of_month', 'starts_on', 'active',
    'created_at', 'deleted_at'],
  goals: ['id', 'user_id', 'name', 'target_amount', 'account_id', 'target_date', 'created_at', 'deleted_at'],
  keyword_rules: ['user_id', 'keyword', 'category_id', 'deleted_at'],
  settings: ['user_id', 'payday', 'low_balance_alert', 'deleted_at'],
  advisor_messages: ['id', 'user_id', 'role', 'kind', 'body', 'reply_to', 'transaction_id', 'verdict', 'status', 'created_at', 'deleted_at'],
}

export const toServerRow = (table, row) =>
  Object.fromEntries(COLUMNS[table].filter((c) => row[c] !== undefined).map((c) => [c, row[c]]))
