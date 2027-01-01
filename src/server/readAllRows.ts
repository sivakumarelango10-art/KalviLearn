import { supabaseServer } from './feedbackAuth'

const PAGE_SIZE = 1000 // the most rows Supabase returns for one request

/**
 * Reads every matching row, in order of id. A plain select silently stops after 1000 rows, so any list built from a
 * whole table has to be read this way. Throws when a page cannot be read.
 */
export async function readAllRows(table: string, columns: string, refine: (query: any) => any = (q) => q): Promise<any[]> {
  const rows: any[] = []
  for (;;) {
    const { data, error, count } = await refine(supabaseServer.from(table).select(columns, { count: 'exact' }))
      .order('id', { ascending: true })
      .range(rows.length, rows.length + PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length === 0 || rows.length >= (count ?? Infinity)) return rows
  }
}
