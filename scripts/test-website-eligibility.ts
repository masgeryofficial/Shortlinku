import assert from 'node:assert/strict';
import { analyzeWebsiteHtml } from '../server/websiteEligibility.ts';

const content = Array(260).fill('informasi').join(' ');
const page = (body: string, title = true) =>
  `${title ? '<title>Artikel Informasi</title>' : ''}<main>${body}</main>`;

const tests = [
  {
    name: 'Konten berkualitas',
    html: page(content),
    expected: 'approved',
  },
  {
    name: 'Konten terlalu sedikit',
    html: page('Artikel pendek dan sederhana.'),
    expected: 'needs_improvement',
  },
  {
    name: 'Promosi judi online',
    html: page(`Slot online daftar sekarang. ${content}`),
    expected: 'rejected',
  },
  {
    name: 'Artikel edukasi tentang judi',
    html: page(`Artikel ini membahas judi online dalam konteks sejarah. Deposit bank dibahas sebagai materi edukasi. ${content}`),
    expected: 'approved',
  },
  {
    name: 'Halaman tanpa judul',
    html: page(content, false),
    expected: 'needs_improvement',
  },
];

for (const test of tests) {
  const result = analyzeWebsiteHtml(test.html);
  assert.equal(result.eligibilityStatus, test.expected, test.name);
  if (test.expected === 'rejected') {
    assert.equal(result.eligibilityHardBlocked, true);
  }
  console.log(`PASS: ${test.name}`);
}

console.log(`HASIL: ${tests.length}/${tests.length} tes lulus.`);
