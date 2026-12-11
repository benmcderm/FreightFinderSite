import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import readExcel from 'read-excel-file/node';
import { draft, company, publicLoad } from '../post-a-load/model.js';
import {
  validateSheet,
  referenceKey,
  readFile,
  columns,
  csvRows,
} from '../post-a-load/spreadsheet.js';

const places = JSON.parse(readFileSync('public/places-2026.json', 'utf8'));
const today = '2026-12-11';
const example = ['A12', 'Austin', 'tx', 'Dallas', 'TX', today, 'Van', 42000, 1750.5];
const check = (rows, existing = []) => validateSheet(rows, places, existing, today);
const [sample] = check([columns, example]);

test('Excel and CSV downloads match portal schema, no example loads', async () => {
  const sheets = await readExcel('public/freight-finder-loads.xlsx');
  assert.equal(sheets.length, 1);
  assert.deepEqual(sheets[0].data, [columns]);
  const csv = csvRows(readFileSync('public/freight-finder-loads.csv', 'utf8'));
  assert.deepEqual(
    csv.filter((r) => r.some(Boolean)),
    [columns],
  );
  assert.throws(() => check(csv), /1–100/);
});
test('Excel dates, reordered headers and optional rate', () => {
  const row = example.slice(0, -1);
  row[5] = new Date('2026-12-12T00:00:00Z');
  const [item] = check([columns.slice(0, -1).reverse(), row.reverse()]);
  assert.equal(item.post.pickup_date, Date.UTC(2026, 11, 12));
  assert.equal(item.post.rate, 0);
  assert.equal(item.post.weight, 42);
  assert.equal(item.post.equipment, 'Dry Van');
});
test('quoted CSV, blank rows and error numbers', () => {
  const rows = csvRows(
    '\ufeff' +
      columns.join(',') +
      '\r\n\r\nA12,"Austin",TX,Dallas,TX,2026-12-11,Reefer,39000,1500\r\nB,,TX,Dallas,TX,2026-12-12,Reefer,1,',
  );
  const [a, b] = check(rows);
  assert.equal(a.line, 3);
  assert.equal(a.post.equipment, 'Reefer');
  assert.equal(b.line, 4);
  assert.match(b.error, /origin/);
  assert.throws(() => csvRows('ref,"unclosed'), /CSV/);
});
test('reject missing, duplicate and extraneous columns', () => {
  assert.throws(() => check([columns.slice(1), example]), /Missing columns/);
  for (const header of ['email', 'reference'])
    assert.throws(() => check([[...columns, header], example]), /template columns/);
});
test('bad routes, dates, equipment, amounts and references fail with a row number', () => {
  const bad = [
    [0, ''],
    [0, '=5+5'],
    [1, 'No place'],
    [2, 'ZZ'],
    [3, 'Austin'],
    [5, '2026-12-10'],
    [5, '2026-02-30'],
    [5, '2027-02-10'],
    [6, 'Unknown'],
    [7, '2.2'],
    [7, 250001],
    [8, '-3'],
    [8, 0],
    [8, '1.234'],
  ];
  const issues = check([
    columns,
    ...bad.map(([index, value], i) => {
      const row = [...example];
      row[0] = 'x' + i;
      row[index] = value;
      return row;
    }),
  ]);
  issues.forEach((item, i) => {
    assert.equal(item.line, i + 2);
    assert.ok(item.error);
  });
});
test('dedupe within file, account history, and across tabs', async () => {
  assert.match(check([columns, example, ['a12', ...example.slice(1)]])[1].error, /already used/);
  assert.match(check([columns, example], ['a12'])[0].error, /already used/);
  assert.equal(await referenceKey('u', 'A12'), await referenceKey('u', 'a12'));
  assert.notEqual(await referenceKey('u', 'A12'), await referenceKey('v', 'a12'));
});
test('limit to 100 loads and 2 MB with supported extensions', async () => {
  const rows = [columns, ...Array.from({ length: 100 }, (_, i) => ['x' + i, ...example.slice(1)])];
  assert.equal(check(rows).length, 100);
  assert.throws(() => check([...rows, example]), /1–100/);
  await assert.rejects(readFile({ name: 'file.xlsx', size: 2097153 }), /2 MB/);
  await assert.rejects(readFile({ name: 'file.xlsm', size: 48 }), /xlsx/);
});
test('same schema for form and import, dispatch data public only after approval', () => {
  const one = draft(
    {
      origin: 'Austin, TX',
      destination: 'Dallas, TX',
      pickup: today,
      trailer: 'Dry Van',
      pounds: '42000',
      usd: '1750.50',
    },
    places,
    today,
  );
  assert.deepEqual({ ...one, reference: 'A12' }, sample.post);
  const info = { company: 'Dispatch', role: 'broker', phone: '+1 (512) 555-0123', mc: 'MC-123456' };
  assert.throws(() => company({ ...info, mc: '' }, 'dispatch@example.test'), /MC/);
  const c = company(info, 'dispatch@example.test');
  assert.throws(() => publicLoad(sample.post, c, places, 1), /approval/);
  const row = publicLoad(sample.post, { ...c, state: 'approved' }, places, 1);
  assert.equal(row.contact_phone, '5125550123');
  assert.equal(row.pickup_date, Date.UTC(2026, 11, 11));
  assert.equal(row.origin_state, 'TX');
  assert.equal(row.origin_city, 'Austin');
  assert.equal(row.location.latitude, places['Austin, TX'][0]);
  assert.equal(row.geohash.length, 4);
  for (const key of ['mc', 'email', 'reference', 'consent', 'role']) assert.ok(!(key in row));
});

test('both browser file readers validate the same two example loads', async () => {
  const workbook = new File([readFileSync('test/fixtures/two-loads.xlsx')], 'loads.xlsx');
  const csv = new File(
    [
      columns.join(',') +
        '\r\nFF-001,Austin,TX,Dallas,TX,2026-12-13,Dry Van,42000,1750\r\nFF-002,Chicago,IL,Houston,TX,2026-12-14,Flatbed,40000,',
    ],
    'loads.csv',
  );
  const excel = check(await readFile(workbook));
  assert.equal(excel.length, 2);
  assert.equal(excel[0].post.rate, 1750);
  assert.equal(excel[1].post.rate, 0);
  assert.equal(excel[1].post.weight, 40);
  assert.deepEqual(excel, check(await readFile(csv)));
});
