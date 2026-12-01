import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '../src/pages/admin/AdminPostbackLogs.jsx'), 'utf8');

test('Postback Logs filters apply by themselves (debounced), not only on Refresh', () => {
  assert.match(src, /setTimeout\(\(\) => load\(1, filters\), firstLoad\.current \? 0 : 350\)/);
  assert.match(src, /\[filters, currentUser\]/);
  assert.doesNotMatch(src, /useEffect\(\(\) => \{ load\(1\); \}, \[\]\);/);
  assert.match(src, /activeFilters/);
});

test('the result and repeat menus use plain wording and the page explains the statuses', () => {
  assert.match(src, /Only repeated messages/);
  assert.match(src, /Only first-time messages/);
  assert.match(src, /accepted \(processed\)/);
  assert.match(src, /nothing needs to be done here/);
});

test('filter names still match what the backend reads', () => {
  const backend = fs.readFileSync(path.join(here, '../../backend/routes/admin.js'), 'utf8');
  for (const key of ['providerId', 'processingResult', 'duplicate', 'clickId', 'transactionId']) {
    assert.match(src, new RegExp(key));
    assert.match(backend, new RegExp(`req\.query\.${key}|${key}[,\s}]`));
  }
});
