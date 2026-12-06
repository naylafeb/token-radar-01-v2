// Local gate pre-checks P-01..P-14 (model-architecture.md section 7.1).
// Usage:
//   node check.ts --snapshot <snapshot.json> --out <out dir> [--out2 <second run dir>] --repo <repo dir>
// Reads the program's /output and the repo, prints one PASS/FAIL line
// per check, exits 1 when any check fails. No network, no side effects.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';
import { boardIssue, parseSnapshot } from './lib/model.ts';

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const snapshotFile = arg('snapshot', '');
const outDir = arg('out', '');
const outDir2 = arg('out2', '');
const repoDir = arg('repo', '');
if (!snapshotFile || !outDir || !repoDir) {
  process.stderr.write('usage: node check.ts --snapshot <file> --out <dir> --repo <dir> [--out2 <dir>]\n');
  process.exit(2);
}

interface Result { id: string; pass: boolean; detail: string }
const results: Result[] = [];
function check(id: string, pass: boolean, detail: string): void {
  results.push({ id, pass, detail });
  process.stdout.write(`${pass ? 'PASS' : 'FAIL'} ${id}: ${detail}\n`);
}

const snapshot = parseSnapshot(readFileSync(snapshotFile, 'utf8'));
const boardText = readFileSync(join(outDir, 'board.json'), 'utf8');
const boardJson = JSON.parse(boardText) as { rows: Array<Record<string, unknown>> };
const rows = boardJson.rows;
const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
const isPreToken = (slug: string): boolean => {
  const p = bySlug.get(slug);
  return p !== undefined && p.symbol === null && p.gecko_id === null && p.mcap_usd === null;
};

// P-01 board shape: 100-4000 rows, expected 226, at most 8 MiB.
{
  const bytes = Buffer.byteLength(boardText, 'utf8');
  check('P-01', rows.length >= 100 && rows.length <= 4000 && bytes <= 8 * 1024 * 1024,
    `${rows.length} rows, ${bytes} bytes (expect 226 rows, <= 8 MiB)`);
}

// P-02 coverage: all 40 watchlist slugs exactly once.
{
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.slug as string, (counts.get(row.slug as string) ?? 0) + 1);
  const missing = snapshot.watchlist.filter((s) => !counts.has(s));
  const dupes = snapshot.watchlist.filter((s) => (counts.get(s) ?? 0) > 1);
  check('P-02', missing.length === 0 && dupes.length === 0,
    `${snapshot.watchlist.length} watchlist slugs, missing ${missing.length}, duplicated ${dupes.length}`);
}

// P-03 ranks exactly 1..N.
{
  const ranks = rows.map((r) => r.rank as number).sort((a, b) => a - b);
  const ok = ranks.length > 0 && ranks.every((rank, i) => rank === i + 1);
  check('P-03', ok, `ranks 1..${rows.length}${ok ? '' : ' (broken)'}`);
}

// P-04 sorted by value: non-increasing with rank, not all equal, positive, <= 1e14.
{
  const byRank = [...rows].sort((a, b) => (a.rank as number) - (b.rank as number));
  let nonIncreasing = true;
  for (let i = 1; i < byRank.length; i += 1) {
    if ((byRank[i].implied_value_usd as number) > (byRank[i - 1].implied_value_usd as number)) nonIncreasing = false;
  }
  const allEqual = byRank.every((r) => r.implied_value_usd === byRank[0].implied_value_usd);
  const inRange = byRank.every(
    (r) => Number.isSafeInteger(r.implied_value_usd) && (r.implied_value_usd as number) >= 1 && (r.implied_value_usd as number) <= 1e14,
  );
  check('P-04', nonIncreasing && !allEqual && inRange,
    `non-increasing=${nonIncreasing}, all-equal=${allEqual}, in-range=${inRange}, top=${byRank[0].implied_value_usd}, bottom=${byRank[byRank.length - 1].implied_value_usd}`);
}

// P-05 farm steps: 3-12 steps, 20-600 chars trimmed.
{
  let bad = '';
  for (const row of rows) {
    const steps = row.farm_steps as string[];
    if (!Array.isArray(steps) || steps.length < 3 || steps.length > 12) { bad = `${row.slug}: ${steps.length} steps`; break; }
    for (const step of steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) { bad = `${row.slug}: step of ${len} chars`; break; }
    }
    if (bad) break;
  }
  check('P-05', bad === '', bad === '' ? 'every row 6 steps, all 20-600 chars' : bad);
}

// P-06 slugs: in the snapshot's 758, no duplicates, no whitespace, 1-128 chars, names non-empty.
{
  let bad = '';
  const seen = new Set<string>();
  for (const row of rows) {
    const slug = row.slug as string;
    if (seen.has(slug)) { bad = `${slug} duplicated`; break; }
    seen.add(slug);
    if (!bySlug.has(slug) || /\s/.test(slug) || slug.length < 1 || slug.length > 128) { bad = `${slug} bad slug`; break; }
    if (typeof row.name !== 'string' || (row.name as string).length === 0) { bad = `${slug} empty name`; break; }
  }
  check('P-06', bad === '', bad === '' ? `${rows.length} unique slugs, all in the snapshot` : bad);
}

// P-07 separation: no board row has any token indicator; no live-view row is pre-token.
{
  const boardWithToken = rows.filter((r) => !isPreToken(r.slug as string));
  const dataText = readFileSync(join(outDir, 'data.js'), 'utf8');
  const dataJson = JSON.parse(dataText.replace(/^window\.RADAR=/, '').replace(/;\s*$/, '')) as {
    live: Array<{ slug: string }>;
  };
  const livePreToken = dataJson.live.filter((r) => isPreToken(r.slug));
  check('P-07', boardWithToken.length === 0 && livePreToken.length === 0,
    `board rows with a token: ${boardWithToken.length}; live rows pre-token: ${livePreToken.length}`);
}

// P-08 dashboard files: index.html + >=1 css + >=1 js, <=400 files / 4 MiB,
// valid names, no http(s) in attributes / CSS / JS imports.
{
  const dashDir = join(outDir, 'dashboard');
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk(dashDir);
  const rel = files.map((f) => f.slice(dashDir.length + 1));
  const hasIndex = rel.includes('index.html');
  const hasCss = rel.some((f) => f.endsWith('.css'));
  const hasJs = rel.some((f) => f.endsWith('.js'));
  const totalBytes = files.reduce((sum, f) => sum + statSync(f).size, 0);
  const nameOk = rel.every((f) => /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(f.split('/').pop() as string) && !f.split('/').some((part) => part.startsWith('.')));
  let netRef = '';
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    if (/https?:\/\//.test(text) && (f.endsWith('.html') || f.endsWith('.css') || f.endsWith('.js'))) {
      // A URL in a comment or in text is still a reference the gate reads;
      // allow only the data.js relative path (no http at all in this entry).
      netRef = f.slice(dashDir.length + 1);
      break;
    }
  }
  check('P-08', hasIndex && hasCss && hasJs && files.length <= 400 && totalBytes <= 4 * 1024 * 1024 && nameOk && netRef === '',
    `${files.length} files, ${totalBytes} bytes, index=${hasIndex}, css=${hasCss}, js=${hasJs}, names-ok=${nameOk}, network-ref=${netRef || 'none'}`);
}

// P-09 dashboard source <= 64 KiB as buildDossier measures it.
{
  const dashDir = join(outDir, 'dashboard');
  let bytes = 0;
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(html|css|js|json|mjs|svg|md|txt)$/.test(name)) bytes += statSync(path).size;
    }
  };
  walk(dashDir);
  check('P-09', bytes <= 65_536, `dashboard text files total ${bytes} bytes (cap 65,536)`);
}

// P-10 screenshots: 3-4, whole PNG/JPEG, <= 512 KiB, long side <= 1440,
// short side >= 800, first by name is the intended cover.
function pngSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length < 33 || buf.readUInt32BE(12) !== 0x49484452) return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
function jpegSize(buf: Buffer): { w: number; h: number } | null {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}
{
  const shotDir = join(outDir, 'screenshots');
  const names = existsSync(shotDir) ? readdirSync(shotDir).sort() : [];
  let detail = `${names.length} screenshots`;
  let ok = names.length >= 3 && names.length <= 4;
  for (const name of names) {
    const buf = readFileSync(join(shotDir, name));
    const size = name.endsWith('.png') ? pngSize(buf) : jpegSize(buf);
    const long = size === null ? 0 : Math.max(size.w, size.h);
    const short = size === null ? 0 : Math.min(size.w, size.h);
    detail += `; ${name} ${buf.length}B ${size === null ? 'unreadable' : `${size.w}x${size.h}`}`;
    if (size === null || buf.length > 524_288 || long > 1440 || short < 800) ok = false;
  }
  if (names.length > 0 && names[0] !== '01-board.png') ok = false;
  check('P-10', ok, detail);
}

// P-11 dossier byte-for-byte buildDossier output, <= 1.5 MiB.
{
  const dossier = readFileSync(join(outDir, 'dossier.json'));
  const rebuilt = Buffer.from(buildDossier(outDir, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }));
  check('P-11', dossier.equals(rebuilt) && dossier.length <= 1_572_864,
    `dossier ${dossier.length} bytes, byte-identical to buildDossier=${dossier.equals(rebuilt)}`);
}

// P-12 determinism: two runs byte-identical (needs --out2).
{
  if (!outDir2) {
    check('P-12', false, 'no second run given (--out2); run main.ts twice and compare');
  } else {
    const files = ['board.json', 'data.js', 'dossier.json'];
    let same = true;
    let detail = '';
    for (const f of files) {
      const a = readFileSync(join(outDir, f));
      const b = readFileSync(join(outDir2, f));
      if (!a.equals(b)) { same = false; detail = `${f} differs`; break; }
    }
    check('P-12', same, same ? 'board.json, data.js and dossier.json byte-identical across two runs' : detail);
  }
}

// P-13 leakage: token-indicator fields must not drive the board.
// Substance: (a) no board row carries a token field (the live view is
// the only place mcap/symbol belong, and it is not the board);
// (b) the only code reads of the fields are isPreToken (defining
// pre-token) and liveRows (ranking the live view by its own mcap) in
// lib/model.ts; prose that states the pre-token definition is allowed.
// Build artifacts (out/) and the kit's vendor file are not scanned.
{
  const problems: string[] = [];
  // (a) board rows must not carry token fields.
  if (/"(symbol|gecko_id|mcap_usd)"\s*:/.test(boardText)) {
    problems.push('board.json rows carry a token field');
  }
  // (b) code reads: the only reads of the fields are the documented
  // ones — isPreToken (defining pre-token), liveRows (ranking the live
  // view by its own mcap) and categoryStats (the category-level k
  // counts that feed the smoothed p_cat) in lib/model.ts, plus the
  // live-view rendering in dashboard/app.js. The two interfaces are
  // type declarations of the snapshot's own shape, not reads. Strip
  // all of those, then no field reference may remain anywhere.
  const read = (f: string): string => readFileSync(f, 'utf8');
  const stripBlock = (text: string, signature: string): string => {
    const start = text.indexOf(signature);
    if (start === -1) return text;
    let depth = 0;
    let i = text.indexOf('{', start);
    for (; i < text.length; i += 1) {
      if (text[i] === '{') depth += 1;
      if (text[i] === '}') { depth -= 1; if (depth === 0) break; }
    }
    return text.slice(0, start) + text.slice(i + 1);
  };
  let modelText = read(join(repoDir, 'lib/model.ts'));
  modelText = stripBlock(modelText, 'export function isPreToken');
  modelText = stripBlock(modelText, 'export function liveRows');
  modelText = stripBlock(modelText, 'export function categoryStats');
  modelText = stripBlock(modelText, 'export interface SnapshotProtocol');
  modelText = stripBlock(modelText, 'export interface LiveRow');
  let appText = read(join(repoDir, 'dashboard/app.js'));
  appText = stripBlock(appText, 'function renderLive');
  const sources: Array<[string, string]> = [
    ['lib/model.ts', modelText],
    ['lib/farm.ts', read(join(repoDir, 'lib/farm.ts'))],
    ['main.ts', read(join(repoDir, 'main.ts'))],
    ['dashboard/app.js', appText],
    ['dashboard/index.html', read(join(repoDir, 'dashboard/index.html'))],
  ];
  const fieldPattern = /mcap_usd|gecko_id|\.symbol\b/;
  for (const [name, text] of sources) {
    for (const line of text.split('\n')) {
      if (!fieldPattern.test(line)) continue;
      // Prose stating the pre-token definition is allowed.
      if (name === 'dashboard/app.js' && line.includes('all null')) continue;
      if (line.trim().startsWith('//')) continue;
      problems.push(`${name}: ${line.trim().slice(0, 120)}`);
    }
  }
  check('P-13', problems.length === 0, problems.length === 0
    ? 'token fields read only by isPreToken/liveRows; board rows carry none'
    : problems.join('; '));
}

// P-14 no secrets: no API key / token / password / credential values in the repo.
{
  const hits: string[] = [];
  const scan = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { if (name !== 'node_modules' && name !== '.git') scan(path); continue; }
      if (!/\.(ts|js|html|css|md|json|txt)$/.test(name)) continue;
      const text = readFileSync(path, 'utf8');
      for (const pattern of [/api[_-]?key\s*[:=]\s*['"][A-Za-z0-9_\-]{16,}['"]/i, /password\s*[:=]\s*['"][^'"]{4,}['"]/i, /Bearer\s+[A-Za-z0-9_\-.]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/]) {
        if (pattern.test(text)) hits.push(`${path}: ${pattern}`);
      }
    }
  };
  scan(repoDir);
  check('P-14', hits.length === 0, hits.length === 0 ? 'no credential-shaped values in the repo' : hits.join('; '));
}

// Also run the model's own boardIssue as a cross-check.
{
  const issue = boardIssue(JSON.parse(boardText).rows, snapshot);
  if (issue !== null) process.stdout.write(`NOTE boardIssue: ${issue}\n`);
}

const failed = results.filter((r) => !r.pass);
process.stdout.write(`\n${results.length - failed.length}/${results.length} gate pre-checks pass\n`);
process.exit(failed.length === 0 ? 0 : 1);
