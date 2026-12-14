import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// After a proof is sent, the "awaiting review" line is shown; the green success
// line from the upload form must not appear a second time (Harun, 2026-12-14).
for (const file of ['src/components/offers/DirectOfferCard.jsx', 'src/components/offers/GoodpicksModal.jsx']) {
  test(`${file} shows the proof success message only once`, () => {
    assert.match(read(file), /proofMessage\?\.message && !\(proofMessage\.type === 'success' && submissionStatus === 'pending'\)/);
  });
}
