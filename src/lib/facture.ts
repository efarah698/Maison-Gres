import { quantity, type Cell } from './sheet'
import type { StockItem } from './types'

/** The one format of a facture file. One row per line of the facture; the first five columns are the same on every row. */
export const COLUMNS = ['supplier', 'facture_number', 'date', 'currency', 'facture_total', 'kind', 'item', 'as_written', 'quantity', 'pieces_per_case', 'unit', 'line_total'] as const
type Col = typeof COLUMNS[number]
export const TEMPLATE = `${COLUMNS.join(',')}
Example Supplier,1234,2027-01-15,USD,301.00,stock,Whisky 70 cl,WHISKY BLK 70CL x12,2,12,bottles,240.00
Example Supplier,1234,2027-01-15,USD,301.00,stock,Sugar,SUCRE 1KG,10,1,kg,12.00
Example Supplier,1234,2027-01-15,USD,301.00,other,Delivery,LIVRAISON,1,1,,20.00
Example Supplier,1234,2027-01-15,USD,301.00,other,VAT,TVA 11%,1,1,,29.00
`

/** What to paste into Claude together with the photo. The names of our items are in it, so that the file uses them. */
export const instruction = (items: StockItem[]) => `This is a photo of a purchase invoice (facture). Turn it into a CSV file in exactly the format below. Give me the CSV as a file I can download, and also in one code block.

First line, exactly:
${COLUMNS.join(',')}

Rules:
- One row for each line of the facture. Repeat supplier, facture_number, date, currency and facture_total on every row.
- date: YYYY-MM-DD. On the facture the day comes first, then the month.
- currency: USD, LBP or EUR. facture_total: the final amount to pay, in that currency.
- Numbers: digits only, with a point for decimals. No thousands separators and no currency signs. Change Arabic digits to 0-9.
- kind: "stock" for goods. "other" for everything else: delivery, tax (TVA), deposit, rounding, discount.
- as_written: the text of the line exactly as it is on the facture, in its own language.
- item: if the line is clearly one of MY ITEMS below, copy that name exactly. If not, write a short clear name in English with the size, for example "Gin Bombay 70 cl". Never pick one of MY ITEMS when the brand or the size is different.
- quantity: the quantity on the facture. pieces_per_case: how many pieces are in one of those. 2 cases of 24 = quantity 2, pieces_per_case 24. Single pieces = 1.
- unit: how ONE piece is counted: bottles, cans, pcs, kg, liters, packs.
- line_total: the amount of the whole line, after any discount on that line. A discount on the whole facture is its own row, kind "other", with a negative line_total. Tax is its own row, kind "other", unless the line amounts already include it.
- The line_total values must add up to facture_total. Check this before you answer. If they don't, tell me which line you are not sure about. Never change a number to make the sum right.
- If you can't read a number or a word, leave that cell empty and tell me. Never guess.
- Put a value in double quotes if it contains a comma.

MY ITEMS (name | counted in):
${items.map(i => `${i.name} | ${i.measure}`).join('\n') || '(none yet)'}
`

export interface FactureFile { supplier: string; number: string; day: string; currency: string; total: number | null; lines: { stock: boolean; item: string; text: string; cases: number | null; pack: number; unit: string; amount: number | null }[] }

const str = (c: Cell | undefined) => String(c ?? '').replace(/\s+/g, ' ').trim()
const num = (c: Cell | undefined) => quantity(typeof c === 'string' ? c.replace(/[$€£]|\b(usd|lbp|eur|ll)\b|ل\.?ل\.?/gi, '').trim() : c).n

/** ISO, 15/01/2027 (day first) or Excel's number of days. '' when it is none of these. */
export function readDay(c: Cell | undefined): string {
  if (typeof c === 'number') return c > 40000 && c < 60000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(c) * 86400000).toISOString().slice(0, 10) : ''
  const s = str(c), a = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s), b = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s)
  const [y, m, d] = a ? [a[1], a[2], a[3]] : b ? [b[3], b[2], b[1]] : ['', '', '']
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`, t = new Date(`${iso}T00:00:00Z`)
  return y && !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === iso ? iso : ''
}
export const currencyCode = (s: string) => /^(l\.?l\.?|lbp|ل\.?ل\.?)$/i.test(s) ? 'LBP' : /^(\$|us\$|usd|dollars?)$/i.test(s) ? 'USD' : /^(€|eur|euros?)$/i.test(s) ? 'EUR' : s.toUpperCase().slice(0, 10)

export function readFacture(rows: Cell[][]): FactureFile {
  const heads = (r: Cell[]) => Array.from(r, c => str(c).toLowerCase().replace(/[\s-]+/g, '_'))
  const top = rows.findIndex(r => { const h = heads(r); return h.includes('item') && h.includes('quantity') && h.includes('line_total') })
  if (top < 0) throw new Error(`This is not a facture file. Its first line must be: ${COLUMNS.join(', ')}`)
  const h = heads(rows[top]), missing = COLUMNS.filter(c => !h.includes(c))
  if (missing.length) throw new Error(`Columns are missing: ${missing.join(', ')}. Use the instruction or the template from the app.`)
  const at = (r: Cell[], c: Col) => r[h.indexOf(c)]
  const list = rows.slice(top + 1).filter(r => str(at(r, 'item')) || str(at(r, 'as_written')))
  if (!list.length) throw new Error('The file has no lines.')
  const one = (c: Col) => {
    const all = [...new Set(list.map(r => str(at(r, c))).filter(Boolean))]
    if (all.length > 1) throw new Error(`The file has more than one ${c.replace('_', ' ')}: ${all.slice(0, 3).join(', ')}. Import one facture at a time.`)
    return list.map(r => at(r, c)).find(v => str(v)) ?? null
  }
  const number = one('facture_number')
  return {
    supplier: str(one('supplier')).slice(0, 100), number: str(number).slice(0, 40), day: readDay(one('date')), currency: currencyCode(str(one('currency'))), total: num(one('facture_total')),
    lines: list.map(r => {
      const pack = num(at(r, 'pieces_per_case'))
      return { stock: str(at(r, 'kind')).toLowerCase() !== 'other', item: str(at(r, 'item')).slice(0, 80), text: (str(at(r, 'as_written')) || str(at(r, 'item'))).slice(0, 200), cases: num(at(r, 'quantity')), pack: pack && pack > 0 ? pack : 1, unit: str(at(r, 'unit')).slice(0, 20), amount: num(at(r, 'line_total')) }
    }),
  }
}

export const itemKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
const UNITS: [RegExp, string][] = [[/^(btl|bt|bouteille|bottle)s?$/, 'bottle'], [/^(pcs?|piece|pce|unit|ea|each)s?$/, 'pc'], [/^(kg|kilo|kgs|kilogram)s?$/, 'kg'], [/^(l|lt|ltr|liter|litre)s?$/, 'l']]
const unitKey = (s: string) => { const k = itemKey(s).replace(/\.$/, ''); return UNITS.find(([r]) => r.test(k))?.[1] ?? k.replace(/(e?s)$/, '') }
export const sameUnit = (a: string, b: string) => !a || unitKey(a) === unitKey(b)

const words = (s: string) => itemKey(s).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2 || /^\d+$/.test(w))
/** Items that could be this line, best first. Only a suggestion: the person decides. */
export function similar(name: string, items: StockItem[]): StockItem[] {
  const a = words(name)
  return items.map(i => { const b = words(`${i.name} ${i.name_ar}`); const n = a.filter(w => /\D/.test(w) && b.includes(w)).length; return { i, n: n ? n + a.filter(w => /^\d+$/.test(w) && b.includes(w)).length / 2 : 0 } })
    .filter(x => x.n > 0).sort((x, y) => y.n - x.n).slice(0, 5).map(x => x.i)
}
