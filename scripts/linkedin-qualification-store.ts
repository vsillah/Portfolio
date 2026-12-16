// Owner CLI only. Run the same preparation reads inside the PostgreSQL transaction
// that stages or registers evidence. No REST requests or service-role writes.
import type { SupabaseClient } from '@supabase/supabase-js'

export type Database = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, any>[] }> }
const tables = [
  'social_content_calendar_items', 'social_content_queue', 'social_content_research_packets', 'social_topic_source_receipts',
  'social_content_publishes', 'social_content_platform_submission_receipts', 'social_linkedin_handoff_decisions',
  'social_calendar_review_results', 'agent_work_items', 'agent_runs', 'agent_run_events', 'agent_run_steps', 'agent_handoffs',
  'agent_run_artifacts', 'agent_approvals', 'cost_events', 'social_content_decision_receipts', 'linkedin_calendar_work_dispositions',
]

function column(name: string) {
  if (!/^[a-z_][a-z_0-9]*(?:->>?[a-z_][a-z_0-9]*)*$/.test(name)) throw Error('Unknown qualification column')
  return 't.' + name.replace(/(->>?)([a-z_][a-z_0-9]*)/g, "$1'$2'")
}

// Deliberately small subset. Only internal query templates reach this adapter.
// OR operands are always canonical UUIDs or fixed enum values.
type Preview = Record<string, Record<string, any>>
function query(db: Database, table: string, preview?: Preview) {
  if (!tables.includes(table)) throw Error('Unknown qualification relation')
  const params: unknown[] = [], where: string[] = []
  let order = '', selection = '*'
  const bind = (value: unknown) => '$' + params.push(value)
  function term(condition: string) {
    const parts = condition.split('.eq.')
    if (parts.length !== 2 || !/^[a-z0-9_-]+$/.test(parts[1])) throw Error('Invalid predicate')
    return column(parts[0]) + '=' + bind(parts[1])
  }
  return {
    select(fields: string) { selection = fields; return this },
    eq(key: string, value: unknown) { where.push(column(key) + '=' + bind(value)); return this },
    neq(key: string, value: unknown) { where.push(column(key) + '<>' + bind(value)); return this },
    in(key: string, values: string[]) { where.push(column(key) + ' in (' + values.map(bind).join(',') + ')'); return this },
    contains(key: string, value: unknown) {
      where.push(column(key) + ' @> ' + bind(Array.isArray(value) ? '{' + value.join(',') + '}' : JSON.stringify(value)))
      return this
    },
    order(key: string) { order = ' order by ' + column(key); return this },
    or(expression: string) {
      const parts = expression.match(/and\([^)]+\)|[^,]+/g)
      if (!parts || parts.join(',') !== expression) throw Error('Invalid filter')
      where.push('(' + parts.map(item => item.startsWith('and(')
        ? '(' + item.slice(4, -1).split(',').map(term).join(' and ') + ')' : term(item)).join(' or ') + ')')
      return this
    },
    async limit(n: number) {
      if (!where.length) throw Error('Unscoped read')
      const fields = selection === '*' ? 'to_jsonb(t)' : 'jsonb_build_object(' + selection.split(',').map(key => {
        const path = column(key)
        return "'" + key.split('->').at(-1) + "', " + path
      }).join(',') + ')'
      const result = await db.query('select ' + fields + ' as value from public.' + table + ' t where ' +
        where.join(' and ') + order + ' limit ' + bind(n), params)
      const candidate = preview?.[table]
      return { data: result.rows.map(({ value }) => selection === '*' && candidate && candidate.id === value.id ? candidate : value), error: null }
    },
  }
}

export function readStore(db: Database, preview?: Preview) {
  return { from: (table: string) => query(db, table, preview) } as unknown as SupabaseClient
}

export async function byId(db: Database, table: string, id: string) {
  const result = await query(db, table).eq('id', id).limit(1)
  if (!result.data[0]) throw Error('Evidence unavailable')
  return result.data[0] as Record<string, any>
}

export async function transaction<T>(db: Database, commit: boolean, action: (time: Date) => Promise<T>) {
  await db.query('begin isolation level serializable')
  try {
    await db.query("set local timezone='UTC'")
    await db.query("set local statement_timeout='5s'")
    await db.query("set local lock_timeout='1s'")
    await db.query("set local log_parameter_max_length=0")
    await db.query("set local log_parameter_max_length_on_error=0")
    // Fence phantom claims, duplicate links and new attempts as well as edits.
    // Never wait behind an active writer. Keep all file IO outside these locks.
    await db.query('lock table ' + tables.map(table => 'public.' + table).join(',') + ' in share row exclusive mode nowait')
    const [{ time }] = (await db.query('select ceil(extract(epoch from now()) * 1000)::bigint as time')).rows
    const result = await action(new Date(Number(time)))
    await db.query(commit ? 'commit' : 'rollback')
    return result
  } catch (error) {
    await db.query('rollback')
    throw error
  }
}
