const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');

function loader(overrides = {}) {
  const cache = new Map();
  function load(relative) {
    const file = relative.startsWith('@/') ? path.join(root, relative.slice(2) + '.ts') : path.resolve(root, relative);
    if (cache.has(file)) return cache.get(file).exports;
    const mod = new Module(file, module); cache.set(file, mod);
    mod.require = id => Object.hasOwn(overrides, id) ? overrides[id]
      : id === 'server-only' ? {} : id.startsWith('@/') ? load(id)
      : id.startsWith('.') ? load(path.resolve(path.dirname(file), id + '.ts')) : require(id);
    mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, file);
    return mod.exports;
  }
  return load;
}
const load = loader();
const model = load('lib/research/model.ts');
const papers = load('lib/research/papers.ts');

test('Obsidian metadata, Unicode, status and links survive parsing; code is not a backlink', () => {
  const note = model.parseNote('papers/Paper.md', '---\ntitle: Sicurezza e usabilità\nauthors: [Anna, Bob]\nyear: 2026\nconference: CHI\nstatus: reading\ntags: [security, ux]\n---\n\n[[Concept|Alias]]\n\n`[[Not a link]]`\n\n```\n[[Nor this]]\n```\n');
  assert.equal(note.title, 'Sicurezza e usabilità');
  assert.equal(note.kind, 'paper'); assert.equal(note.status, 'reading'); assert.equal(note.venue, 'CHI');
  assert.deepEqual(note.links, ['Concept']); assert.deepEqual(note.authors, ['Anna', 'Bob']);
});
test('invalid or ambiguous YAML fails instead of silently publishing wrong metadata', () => {
  assert.throws(() => model.parseNote('x.md', '---\ntitle: A\ntitle: B\n---\nBody'));
  assert.throws(() => model.parseNote('x.md', '---\n- array\n---\nBody'));
});
test('wiki links resolve aliases, relative notes, Unicode headings and unique attachment basenames', () => {
  const notes = [model.parseNote('concepts/Concept.md', '---\naliases: [Safety]\n---\n# Concept')];
  assert.equal(model.resolveLink('Safety#Città e UX', 'papers/one.md', notes), '/research/notes/concepts/Concept.md#città-e-ux');
  assert.equal(model.resolveLink('../concepts/Concept.md', 'papers/one.md', notes), '/research/notes/concepts/Concept.md');
  assert.equal(model.resolveLink('image.png', 'papers/one.md', notes, ['attachments/image.png']), '/api/research/assets/attachments/image.png');
  assert.equal(model.resolveLink('missing', 'papers/one.md', notes), null);
  assert.equal(model.resolveLink('Concept', 'x.md', [...notes, model.parseNote('other/Concept.md', '# Concept')]), null);
});
test('unsafe file names and executable links are rejected', () => {
  for (const value of ['../.env.local', '/etc/passwd', 'a/../x.pdf', '.git/config', 'a\\b.pdf', 'a\0b.pdf']) assert.equal(model.safeVaultPath(value), false);
  for (const value of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd']) {
    assert.equal(model.safeExternal(value), null); assert.equal(model.resolveLink(value, 'x.md', []), null);
  }
});
test('route parameters decode once, including spaces, accents and literal percent names', () => {
  assert.equal(model.vaultPathFromParams(['papers', 'Citt%C3%A0%20e%20UX.md']), 'papers/Città e UX.md');
  assert.equal(model.vaultPathFromParams(['papers', '100%25.md']), 'papers/100%.md');
  assert.equal(model.vaultPathFromParams(['papers', '%2520.md']), 'papers/%20.md');
  for (const segments of [['%2e%2e', '.env.local'], ['papers%2Fsecret.md'], ['%ZZ'], ['papers', '%5Cx.md']]) assert.equal(model.vaultPathFromParams(segments), null);
});
test('imported note is a safe Obsidian YAML round trip, even with punctuation and YAML-like text', () => {
  const paper = { title: 'Paper: "UX"\nstatus: read', authors: ['A: B'], year: '2026', venue: 'CHI', doi: '10.1234/abc', url: 'https://doi.org/10.1234/abc' };
  const note = model.parseNote('papers/test.md', model.paperMarkdown(paper));
  assert.equal(note.title, paper.title); assert.equal(note.status, 'to-read'); assert.deepEqual(note.authors, paper.authors);
});
test('paper PDF links support protected local copies, reject executable URLs and keep page counts', () => {
  const note = model.parseNote('papers/Paper.md', '---\npages: 22\npdf: attachments/paper.pdf\n---\n# Paper');
  assert.equal(note.pages, 22);
  assert.equal(model.paperPdfHref(note, ['attachments/paper.pdf']), '/api/research/assets/attachments/paper.pdf');
  assert.equal(model.paperPdfHref({ path: note.path, pdf: 'javascript:alert(1)' }), null);
  assert.equal(model.paperPdfHref({ path: note.path, pdf: 'https://arxiv.org/pdf/2406.01135' }), 'https://arxiv.org/pdf/2406.01135');
  assert.equal(model.pageCount('4416–4436'), 21);
  for (const value of [0, -1, 1.5, 'unknown', null, true]) assert.equal(model.pageCount(value), null);
});
test('paper imports preserve safe PDF metadata and pages without inventing missing PDFs', () => {
  const paper = papers.paperFromCrossref({ DOI: '10.1234/x', title: ['Paper'], page: '10-22', link: [{ URL: 'https://example.com/paper.pdf', 'content-type': 'application/pdf' }] });
  assert.equal(paper.pages, 13); assert.equal(paper.pdf, 'https://example.com/paper.pdf');
  const note = model.parseNote('papers/Paper.md', model.paperMarkdown(paper));
  assert.equal(note.pages, 13); assert.equal(note.pdf, paper.pdf);
  assert.equal(papers.paperFromCrossref({ DOI: '10.1234/x', title: ['Paper'] }).pdf, '');
});
test('Markdown renderer ignores active HTML and remote images while preserving protected local images', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { Markdown } = load('components/research/Markdown.tsx');
  const note = model.parseNote('test.md', '# Test\n\n<script>alert(1)</script>\n\n![tracker](https://tracker.example/secret.png)\n\n![[image.png]]\n\n[bad](javascript:alert(1))');
  const html = renderToStaticMarkup(React.createElement(Markdown, { note, notes: [note], assets: ['attachments/image.png'] }));
  assert.ok(!html.includes('<script')); assert.ok(!html.includes('src="https://')); assert.ok(!html.includes('href="javascript:'));
  assert.ok(html.includes('src="/api/research/assets/attachments/image.png"'));
});
test('preview builds erase stale private snapshots even if a local vault is configured', () => {
  const { spawnSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'research-preview-test-'));
  fs.mkdirSync(path.join(dir, '.research-vault'));
  fs.writeFileSync(path.join(dir, '.research-vault', 'private.md'), 'Private sentinel');
  try {
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/prepare-research.mjs')], { cwd: dir, env: { ...process.env, VERCEL_ENV: 'preview', RESEARCH_VAULT_PATH: '/must-not-read' }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(path.join(dir, '.research-vault')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('paper search accepts DOI and titles, never arbitrary URLs', () => {
  assert.deepEqual(papers.parsePaperQuery('https://doi.org/10.1234/example'), { doi: '10.1234/example' });
  assert.deepEqual(papers.parsePaperQuery('doi: 10.1234/example'), { doi: '10.1234/example' });
  assert.deepEqual(papers.parsePaperQuery('usable security'), { query: 'usable security' });
  assert.equal(papers.parsePaperQuery('http://127.0.0.1/secret'), null);
  assert.equal(papers.parsePaperQuery('ab'), null); assert.equal(papers.parsePaperQuery('x'.repeat(301)), null);
});
test('Crossref normalization strips markup and derives a trusted DOI URL', () => {
  const paper = papers.paperFromCrossref({ DOI: '10.1234/x', title: ['<i>Title</i>'], URL: 'javascript:bad', author: [{ given: 'A', family: 'B' }], published: { 'date-parts': [[2026]] } });
  assert.equal(paper.title, 'Title'); assert.equal(paper.url, 'https://doi.org/10.1234/x'); assert.deepEqual(paper.authors, ['A B']);
});
test('all resource APIs reject unauthenticated access before reading files or calling Crossref', async () => {
  const originalFetch = global.fetch;
  global.fetch = () => { throw new Error('Must not contact Crossref'); };
  try {
    const denied = loader({ '@/lib/tasks-auth': { guard: async () => new Response(null, { status: 401 }) }, '@/lib/research/auth': { privateHeaders: {} }, '@/lib/research/vault': { privateFile: () => { throw new Error('Must not read vault'); } } });
    const api = denied('app/api/research/papers/route.ts');
    assert.equal((await api.GET(new Request('https://test/api/research/papers?q=test'))).status, 401);
    const assets = denied('app/api/research/assets/[...path]/route.ts');
    assert.equal((await assets.GET(new Request('https://test/api/research/assets/a.pdf'), { params: Promise.resolve({ path: ['a.pdf'] }) })).status, 401);
  } finally { global.fetch = originalFetch; }
});
test('private asset handler streams ranges and refuses traversal, symlinks and active formats', async () => {
  const cwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'research-test-'));
  fs.mkdirSync(path.join(dir, '.research-vault', 'attachments'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.research-vault', 'attachments', 'sample.pdf'), 'privatePDF');
  fs.symlinkSync('/etc', path.join(dir, '.research-vault', 'outside'));
  process.chdir(dir);
  try {
    const testLoad = loader({ '@/lib/tasks-auth': { guard: async () => null }, '@/lib/research/auth': { privateHeaders: { 'Cache-Control': 'private, no-store' } } });
    const vault = testLoad('lib/research/vault.ts');
    assert.equal(await vault.privateFile('../.env.local'), null);
    assert.equal(await vault.privateFile('outside/passwd.pdf'), null);
    assert.equal(await vault.privateFile('attachments/evil.svg'), null);
    const api = testLoad('app/api/research/assets/[...path]/route.ts');
    const response = await api.GET(new Request('https://test/a.pdf', { headers: { Range: 'bytes=0-6' } }), { params: Promise.resolve({ path: ['attachments', 'sample.pdf'] }) });
    assert.equal(response.status, 206); assert.equal(await response.text(), 'private');
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    const invalid = await api.GET(new Request('https://test/a.pdf', { headers: { Range: 'bytes=99-100' } }), { params: Promise.resolve({ path: ['attachments', 'sample.pdf'] }) });
    assert.equal(invalid.status, 416);
  } finally { process.chdir(cwd); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('Crossref timeout is recoverable and responses are private', async () => {
  const originalFetch = global.fetch;
  const testLoad = loader({ '@/lib/tasks-auth': { guard: async () => null }, '@/lib/research/auth': { privateHeaders: { 'Cache-Control': 'private, no-store' } } });
  let destination;
  global.fetch = async url => { destination = new URL(url); throw new Error('Timeout'); };
  try {
    const api = testLoad('app/api/research/papers/route.ts');
    const response = await api.GET(new Request('https://test/api/research/papers?q=usable%20security'));
    assert.equal(destination.hostname, 'api.crossref.org'); assert.equal(response.status, 502);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  } finally { global.fetch = originalFetch; }
});
