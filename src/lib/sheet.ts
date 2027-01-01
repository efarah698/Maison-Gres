import { unzipSync, strFromU8 } from 'fflate'

/** Reads the cells of an Excel (.xlsx) or CSV file in the browser. Nothing is uploaded. */
export type Cell = string | number | null
export interface Sheet { name: string; rows: Cell[][] }

export async function readSheets(file: File): Promise<Sheet[]> {
  if (file.size > 10_000_000) throw new Error('This file is larger than 10 MB. Keep only the inventory sheet and try again.')
  const b = new Uint8Array(await file.arrayBuffer())
  if (b[0] === 0x50 && b[1] === 0x4b) return xlsx(b)
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error('This is an old or password-protected Excel file. In Excel: File > Save As > Excel Workbook (.xlsx), without a password.')
  const utf16 = b[0] === 0xff && b[1] === 0xfe
  return [{ name: file.name, rows: csv(new TextDecoder(utf16 ? 'utf-16le' : 'utf-8').decode(b).replace(/^\uFEFF/, '')) }]
}

export function csv(text: string): Cell[][] {
  const first = text.split('\n', 1)[0]
  const sep = [',', ';', '\t'].map(c => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = [[]]
  let cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false }
    else if (c === '"' && !cell) quoted = true
    else if (c === sep || c === '\n') { rows[rows.length - 1].push(cell.trim()); cell = ''; if (c === '\n') rows.push([]) }
    else cell += c
  }
  rows[rows.length - 1].push(cell.trim())
  return rows
}

function xlsx(bytes: Uint8Array): Sheet[] {
  const bad = 'This Excel file could not be read. Open it in Excel, save it again as .xlsx, and try once more.'
  let files: Record<string, Uint8Array>
  try { files = unzipSync(bytes, { filter: f => /\.(xml|rels)$/.test(f.name) && f.originalSize < 100_000_000 }) } catch { throw new Error(bad) }
  const xml = (path: string) => files[path] ? new DOMParser().parseFromString(strFromU8(files[path]), 'application/xml') : null
  const all = (n: Document | Element, tag: string) => [...n.getElementsByTagNameNS('*', tag)]
  const text = (n: Element) => all(n, 't').filter(t => t.parentElement?.localName !== 'rPh').map(t => t.textContent ?? '').join('')
  const book = xml('xl/workbook.xml')
  if (!book) throw new Error(bad)
  const target = new Map(all(xml('xl/_rels/workbook.xml.rels')!, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']))
  const shared = xml('xl/sharedStrings.xml')
  const strings = shared ? all(shared, 'si').map(text) : []
  const out: Sheet[] = []
  for (const s of all(book, 'sheet')) {
    const id = [...s.attributes].find(a => a.localName === 'id' && a.name !== 'id')?.value ?? null
    const t = target.get(id) ?? '', doc = xml(t.startsWith('/') ? t.slice(1) : `xl/${t}`)
    if (!doc) continue // a chart sheet
    const rows: Cell[][] = []
    for (const r of all(doc, 'row')) {
      const row: Cell[] = []
      for (const c of all(r, 'c')) {
        const ref = /^[A-Z]+/.exec(c.getAttribute('r') ?? '')?.[0]
        const col = ref ? [...ref].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : row.length
        const type = c.getAttribute('t'), v = all(c, 'v')[0]?.textContent ?? ''
        while (row.length < col) row.push(null)
        row[col] = type === 's' ? (strings[Number(v)] ?? '').trim() : type === 'inlineStr' ? text(c).trim() : type === 'e' || v === '' ? null : type === 'str' ? v.trim() : type === 'b' ? v : Number(v)
      }
      rows.push(row)
    }
    out.push({ name: s.getAttribute('name') ?? '', rows })
  }
  return out
}

// ---------- which column is what ----------
export type Field = 'name' | 'qty' | 'measure' | 'category' | 'minimum' | 'name_ar'
/** Best match first. Checked against the whole heading, then against its words. */
const WORDS: Record<Field, string[]> = {
  name: ['item', 'items', 'item name', 'name', 'product', 'description', 'article', 'designation', 'désignation', 'material', 'الصنف', 'صنف', 'الاسم', 'اسم', 'المادة', 'البيان'],
  qty: ['existe', 'quantity', 'qty', 'quantité', 'quantite', 'qté', 'count', 'total', 'stock', 'balance', 'number', 'nb', 'pcs', 'الكمية', 'كمية', 'العدد', 'عدد', 'المجموع'],
  measure: ['unit', 'units', 'uom', 'measure', 'unité', 'unite', 'الوحدة', 'وحدة'],
  category: ['category', 'group', 'type', 'section', 'department', 'family', 'location', 'area', 'catégorie', 'categorie', 'الفئة', 'فئة', 'القسم', 'النوع', 'المكان'],
  minimum: ['minimum', 'min', 'reorder', 'par level', 'الحد الأدنى', 'الحد الادنى'],
  name_ar: ['arabic', 'arabic name', 'name in arabic', 'عربي', 'الاسم بالعربي'],
}
export type Mapping = Partial<Record<Field, number>>

/** Finds the heading row in the first 20 rows, and a guess for each column. The person can change both. */
export function guess(rows: Cell[][]): { header: number; map: Mapping } {
  let best = { header: -1, map: {} as Mapping, score: 0 }
  rows.slice(0, 20).forEach((row, header) => {
    const heads = Array.from(row, c => typeof c === 'string' ? c.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim() : '')
    const map: Mapping = {}, used = new Set<number>()
    for (const exact of [true, false]) for (const f of ['name_ar', 'qty', 'measure', 'minimum', 'category', 'name'] as Field[]) {
      if (map[f] !== undefined) continue
      for (const w of WORDS[f]) {
        const i = heads.findIndex((h, n) => h && !used.has(n) && h.length <= 40 && (exact ? h === w : ` ${h} `.includes(` ${w} `)))
        if (i >= 0) { map[f] = i; used.add(i); break }
      }
    }
    const score = Object.keys(map).length + (map.name !== undefined ? 1 : 0) + (map.qty !== undefined ? 1 : 0)
    if (score > best.score && score >= 3) best = { header, map, score }
  })
  return { header: best.header, map: best.map }
}

/** The inventory date written above the list, such as "Count date: 1/11/2026". Excel keeps a date as a number of days. */
export function inventoryDay(rows: Cell[][]): string | null {
  for (const r of rows.slice(0, 20)) for (let i = 0; i < r.length - 1; i++) {
    const v = r[i + 1]
    if (typeof r[i] === 'string' && /\bdate\b|تاريخ/i.test(r[i] as string) && typeof v === 'number' && v > 40000 && v < 60000)
      return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10)
  }
  return null
}
/** "Total" or "Number of items" under the list is not an item. */
export const isTotal = (name: string) => /^(grand |sub ?)?totals?\b|^(number|no\.?|count) of items\b|^المجموع/i.test(name)

/** '1,250', '12 boxes', '٣٥' and 7 are quantities. 'n/a' is not (null). */
export function quantity(c: Cell | undefined): { n: number | null; measure: string } {
  if (typeof c === 'number') return { n: Number.isFinite(c) ? c : null, measure: '' }
  const s = (c ?? '').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/٫/g, '.').replace(/[٬\u00a0]/g, c => c === '٬' ? ',' : ' ').trim()
  const m = /^(-?\d[\d.,]*)\s*([^\d\s].*)?$/.exec(s)
  if (!m) return { n: null, measure: '' }
  const t = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(m[1]) ? m[1].replace(/,/g, '') : /^-?\d+,\d+$/.test(m[1]) ? m[1].replace(',', '.') : m[1]
  const n = Number(t)
  return { n: Number.isFinite(n) ? n : null, measure: (m[2] ?? '').trim() }
}
