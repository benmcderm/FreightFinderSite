import Papa from 'papaparse';
import { draft, equipment, localDay } from './model.js';

export const columns =
  'reference,origin_city,origin_state,destination_city,destination_state,pickup_date,equipment,weight_lbs,rate_usd'.split(
    ',',
  );
const text = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').trim());
const norm = (v) =>
  text(v)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f.]/g, '')
    .replace(/\s+/g, ' ');
const aliases = {
  van: 'Dry Van',
  v: 'Dry Van',
  r: 'Reefer',
  reefer: 'Reefer',
  f: 'Flatbed',
  sd: 'Step Deck',
  refrigerated: 'Reefer',
};
export function csvRows(string) {
  const result = Papa.parse(string, { delimiter: ',', skipEmptyLines: false });
  if (result.errors.length)
    throw new Error('Check the CSV quotes and separators or use the blank template.');
  return result.data;
}
export async function readFile(file) {
  if (!file.size || file.size > 2 * 1024 * 1024)
    throw new Error('Select a nonempty file up to 2 MB.');
  if (/\.csv$/i.test(file.name)) return csvRows(await file.text());
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Please save the file as .xlsx or .csv.');
  const readExcel = (await import('read-excel-file/browser')).default;
  const sheets = await readExcel(file);
  if (sheets.length !== 1) throw new Error('Please upload a workbook with just one sheet.');
  return sheets[0].data;
}
export function validateSheet(rows, places, existing = [], today = localDay()) {
  const header = (rows[0] || []).map((c) => norm(c).replace(/ /g, '_'));
  const missing = columns.filter((k) => k !== 'rate_usd' && !header.includes(k));
  if (missing.length) throw new Error('Missing columns — ' + missing.join(', '));
  if (header.some((k) => !columns.includes(k)) || new Set(header).size !== header.length)
    throw new Error('Use only the template columns and keep each header unique.');
  const known = new Map(Object.keys(places).map((k) => [norm(k), k]));
  const seen = new Set(existing.map(norm));
  const results = [];
  rows.slice(1).forEach((cells, i) => {
    if (!cells?.some((v) => text(v))) return;
    if (results.length >= 100) throw new Error('Include 1–100 load rows per file.');
    const line = i + 2;
    try {
      if (cells.length > header.length && cells.slice(header.length).some((v) => text(v)))
        throw new Error('Unexpected extra cells.');
      const r = Object.fromEntries(header.map((k, j) => [k, text(cells[j])]));
      if (!/^[a-z0-9_-]{1,40}$/i.test(r.reference))
        throw new Error('Use a reference of 1–40 letters, digits, hyphens or underscores.');
      if (seen.has(norm(r.reference)))
        throw new Error(
          'Reference already used. Edit the existing post or use a unique reference.',
        );
      seen.add(norm(r.reference));
      const city = (side) => {
        const match = known.get(norm(r[side + '_city'] + ', ' + r[side + '_state']));
        if (!match) throw new Error('Check ' + side + ' city and two-letter state.');
        return match;
      };
      const trailer =
        equipment.find((e) => norm(e) === norm(r.equipment)) ||
        (Object.hasOwn(aliases, norm(r.equipment)) ? aliases[norm(r.equipment)] : '');
      const post = draft(
        {
          origin: city('origin'),
          destination: city('destination'),
          pickup: r.pickup_date,
          trailer,
          pounds: r.weight_lbs,
          usd: r.rate_usd || '',
        },
        places,
        today,
      );
      results.push({ line, post: { ...post, reference: r.reference } });
    } catch (e) {
      results.push({ line, error: e.message });
    }
  });
  if (!results.length || results.length > 100) throw new Error('Include 1–100 load rows per file.');
  return results;
}
// A retry from another tab addresses the same private posting, never a duplicate.
export async function referenceKey(uid, reference) {
  const input = new TextEncoder().encode(uid + '|' + norm(reference));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  return 'direct-' + Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('');
}
