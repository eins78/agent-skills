#!/usr/bin/env node
// @ts-check
/**
 * Proves that every check of build.mjs fails when it should.
 *
 *   node gate-test.mjs
 *
 * A gate that has never been shown failing is not a gate. This script copies the
 * starter page and its tables to a temporary folder, breaks one thing at a time,
 * and expects build.mjs to exit 1 and name the right check. It also fails when
 * build.mjs has a check for which no breaking case is listed here, and when the
 * shipped starter page is out of date against its tables. In the other direction
 * it proves that honest sources pass: a gate that stops correct work gets switched off.
 *
 * Exit 0: every case behaved. Exit 1: at least one did not.
 * Node built-ins only. The `sources` cases also need git; without git they are
 * reported as skipped and the run fails, because an unproven check is not proven.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const BUILD = join(HERE, 'build.mjs')
const TEMPLATES = join(HERE, '..', 'templates')
const PAGE = 'explainer.template.html'

/**
 * @param {string[]} args
 * @returns {{ code: number, out: string }}
 */
function build(args) {
  const r = spawnSync(process.execPath, [BUILD, ...args], { encoding: 'utf8' })
  return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` }
}

/** A fresh copy of the starter, so that no case sees the damage of another. */
function freshCopy() {
  const dir = mkdtempSync(join(tmpdir(), 'explainer-gate-'))
  cpSync(TEMPLATES, dir, { recursive: true })
  return dir
}

/**
 * Edits one file of a copy.
 * @param {string} dir @param {string} file @param {(text: string) => string} change
 */
function edit(dir, file, change) {
  const path = join(dir, file)
  const before = readFileSync(path, 'utf8')
  const after = change(before)
  if (after === before) throw new Error(`the case did not change ${file}; fix the case`)
  writeFileSync(path, after)
}

/**
 * Appends a row to a table.
 * @param {string} dir @param {string} table @param {string[]} cells
 */
const addRow = (dir, table, cells) => edit(dir, `data/${table}.tsv`, (s) => `${s.replace(/\n+$/, '')}\n${cells.join('\t')}\n`)

/** The line count of build.mjs, which sourceRepo() puts behind every cited path. */
const BUILD_LINES = readFileSync(BUILD, 'utf8').trimEnd().split('\n').length

/**
 * Adds a column to a table text, before the column at `at`.
 * @param {string} text @param {number} at @param {string} head @param {string} value
 */
const withColumn = (text, at, head, value) => `${text.trimEnd().split('\n').map((line, i) => { const c = line.split('\t'); c.splice(at, 0, i ? value : head); return c.join('\t') }).join('\n')}\n`

/** A part row that is valid as it stands, in the starter's column order; cases override single cells. */
const part = (/** @type {Partial<Record<string, string>>} */ over = {}) => {
  const p = { id: 'extra', name: 'Extra part', kind: 'service', area: 'orders', what: 'Does one more thing.', detail: '', status: 'built', assumed: '', runs: '', source: 'shop/extra.py:1', ...over }
  return [p.id, p.name, p.kind, p.area, p.what, p.detail, p.status, p.assumed, p.runs, p.source]
}

/**
 * Removes the columns named from a table text.
 * @param {string} text @param {string[]} names
 */
const withoutColumns = (text, names) => {
  const rows = text.trimEnd().split('\n').map((line) => line.split('\t'))
  const keep = rows[0].map((h, i) => (names.includes(h) ? -1 : i)).filter((i) => i >= 0)
  return `${rows.map((r) => keep.map((i) => r[i]).join('\t')).join('\n')}\n`
}

/**
 * Turns a copy of the starter into a page as made with 5.1.0: no sheets.tsv and no block for it,
 * one sequence of steps (the steps of the first sheet), no sheet, when or runs column.
 * @param {string} dir
 */
function asBefore(dir) {
  rmSync(join(dir, 'data/sheets.tsv'))
  edit(dir, PAGE, (s) => s.replace(/<script type="text\/tab-separated-values" id="tsv-sheets">[\s\S]*?<\/script>\n/, ''))
  edit(dir, 'data/steps.tsv', (s) => withoutColumns(s.split('\n').filter((l, i) => i === 0 || l.startsWith('parts\t')).join('\n'), ['sheet', 'when']))
  edit(dir, 'data/parts.tsv', (s) => withoutColumns(s, ['runs']))
}

/**
 * Makes a git repository that holds the files the starter's tables cite.
 * @param {string} dir @returns {string | undefined} the repository path, or undefined without git
 */
function sourceRepo(dir) {
  const repo = join(dir, 'repo')
  try {
    execFileSync('git', ['init', '-q', repo])
    const paths = new Set()
    for (const table of ['parts', 'links', 'steps']) {
      const lines = readFileSync(join(dir, `data/${table}.tsv`), 'utf8').trim().split('\n').slice(1)
      for (const line of lines) for (const item of (line.split('\t').at(-1) ?? '').split(';')) paths.add(item.trim().replace(/[:@].*$/, ''))
    }
    for (const p of paths) {
      cpSync(BUILD, join(repo, p), { recursive: true }) // any file with enough lines will do
    }
    execFileSync('git', ['-C', repo, 'add', '-A'])
    execFileSync('git', ['-C', repo, '-c', 'user.name=gate', '-c', 'user.email=gate@example.invalid', 'commit', '-q', '-m', 'sources'])
    // A plain tag; a user's config may sign every tag, which would ask for a message here.
    execFileSync('git', ['-C', repo, '-c', 'tag.gpgSign=false', '-c', 'tag.forceSignAnnotated=false', 'tag', 'v1.0.0'])
    return repo
  } catch {
    return undefined
  }
}

/**
 * @typedef {object} Case
 * @property {string} check  the id build.mjs must name
 * @property {string} name   what is broken
 * @property {(dir: string) => string[] | void} break  breaks the copy; may return extra arguments for build.mjs
 */

/** @type {Case[]} */
const CASES = [
  { check: 'files', name: 'a table is missing', break: (d) => rmSync(join(d, 'data/links.tsv')) },
  { check: 'files', name: 'boundary.txt is missing', break: (d) => rmSync(join(d, 'data/boundary.txt')) },
  { check: 'files', name: 'the page is missing', break: (d) => rmSync(join(d, PAGE)) },
  { check: 'columns', name: 'a column is renamed', break: (d) => edit(d, 'data/parts.tsv', (s) => s.replace('\twhat\t', '\tdoes\t')) },
  { check: 'columns', name: 'an extra column after the last expected one', break: (d) => edit(d, 'data/parts.tsv', (s) => s.replace(/^(.*)$/m, '$1\tnote')) },
  { check: 'fields', name: 'a row has one field too few', break: (d) => addRow(d, 'links', ['basket', 'mailer', 'receipt']) },
  { check: 'markup', name: 'a cell closes the script block', break: (d) => addRow(d, 'parts', part({ what: 'Ends the block </script> early.' })) },
  { check: 'markup', name: 'a cell opens an HTML comment', break: (d) => addRow(d, 'parts', part({ what: 'Writes <!-- and a <script tag into the page.' })) },
  { check: 'ids', name: 'a part id is used twice', break: (d) => addRow(d, 'parts', part({ id: 'basket' })) },
  { check: 'ids', name: 'a part id has a space', break: (d) => addRow(d, 'parts', part({ id: 'Extra Part' })) },
  { check: 'values', name: 'a status that is not allowed', break: (d) => addRow(d, 'parts', part({ status: 'done' })) },
  { check: 'values', name: 'a kind that is not in kinds.tsv', break: (d) => addRow(d, 'parts', part({ kind: 'robot' })) },
  { check: 'values', name: 'an area that is not in areas.tsv', break: (d) => addRow(d, 'parts', part({ area: 'attic' })) },
  { check: 'values', name: 'a link status that is not allowed', break: (d) => edit(d, 'data/links.tsv', (s) => withColumn(s, 3, 'status', 'done')) },
  { check: 'refs', name: 'a link to a part that does not exist', break: (d) => addRow(d, 'links', ['basket', 'ghost', 'haunts', 'shop/basket/checkout.py:1']) },
  { check: 'refs', name: 'a step names a part that does not exist', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace('catalogue basket stock-ledger', 'catalogue basket ghost')) },
  { check: 'refs', name: 'the same link twice', break: (d) => addRow(d, 'links', ['catalogue', 'basket', 'add to basket', 'shop/catalogue/build.py:64']) },
  { check: 'steps', name: 'a step number is skipped', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace(/^order\t3\t/m, 'order\t4\t')) },
  { check: 'steps', name: 'a page without sheets.tsv skips a step number', break: (d) => { asBefore(d); edit(d, 'data/steps.tsv', (s) => s.replace(/^3\t/m, '4\t')) } },
  { check: 'reach', name: 'a part that is in no step', break: (d) => { edit(d, 'data/steps.tsv', (s) => s.replaceAll('\t*\t', '\tcatalogue\t')); addRow(d, 'parts', part()) } },
  { check: 'reach', name: 'a part that a * reaches only on a sheet where it has no place', break: (d) => { edit(d, 'data/steps.tsv', (s) => s.replace(/^parts\t1\t(.*)\t\*\t/m, 'parts\t1\t$1\tcatalogue\t')); addRow(d, 'parts', part()) } },
  { check: 'sheets', name: 'a sheet of an unknown kind', break: (d) => edit(d, 'data/sheets.tsv', (s) => s.replace('\ttimeline\n', '\tgallery\n')) },
  { check: 'sheets', name: 'the notes sheet is not last', break: (d) => edit(d, 'data/sheets.tsv', (s) => { const [head, ...rows] = s.trimEnd().split('\n'); return `${[head, rows.at(-1), ...rows.slice(0, -1)].join('\n')}\n` }) },
  { check: 'sheets', name: 'no notes sheet', break: (d) => edit(d, 'data/sheets.tsv', (s) => s.replace(/^notes\t.*\n/m, '')) },
  { check: 'sheets', name: 'a step on a sheet that does not exist', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace(/^order\t1\t/m, 'ghost\t1\t')) },
  { check: 'sheets', name: 'a step on the notes sheet', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace(/^order\t1\t/m, 'notes\t1\t')) },
  { check: 'sheets', name: 'a drawing sheet with no step', break: (d) => edit(d, 'data/sheets.tsv', (s) => s.replace(/^notes\t/m, 'extra\tExtra\tA sheet with nothing on it.\t\tschematic\nnotes\t')) },
  { check: 'sheets', name: 'several drawing sheets and no sheet column', break: (d) => edit(d, 'data/steps.tsv', (s) => withoutColumns(s, ['sheet'])) },
  { check: 'sheets', name: 'a group that is not a column of parts.tsv', break: (d) => edit(d, 'data/sheets.tsv', (s) => s.replace('\truns\tschematic', '\tplace\tschematic')) },
  { check: 'sheets', name: 'a part in a step of a group sheet has no place there', break: (d) => edit(d, 'data/parts.tsv', (s) => s.replace(/^(catalogue\t.*)\tserver\t/m, '$1\t\t')) },
  { check: 'sheets', name: 'a part leaves a schematic', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace('\tpayment carrier\t\t', '\tpayment -carrier\t\t')) },
  { check: 'sheets', name: 'a part leaves a timeline before it came', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace('\tpick-list\t2024-02', '\tpick-list -stock-sync\t2024-02')) },
  { check: 'sheets', name: 'a timeline step names all parts', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace('\tpick-list\t2024-02', '\t*\t2024-02')) },
  { check: 'dates', name: 'a timeline step without a date', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace('\t2024-02\t', '\t\t')) },
  { check: 'dates', name: 'a timeline date that is not a date', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace('\t2024-02\t', '\tspring 2024\t')) },
  { check: 'dates', name: 'a timeline that goes back in time', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace('\t2024-02\t', '\t2018-02\t')) },
  { check: 'refs', name: 'a part that does not exist leaves a timeline', break: (d) => edit(d, 'data/steps.tsv', (s) => s.replace('-paper-form', '-ghost')) },
  { check: 'values', name: 'a group column names an area that does not exist', break: (d) => edit(d, 'data/parts.tsv', (s) => s.replace(/^(basket\t.*)\tserver\t/m, '$1\tattic\t')) },
  { check: 'sheet-number', name: 'a sheet lead names another sheet by its number', break: (d) => edit(d, 'data/sheets.tsv', (s) => s.replace('This is the view', 'Sheet 1 shows the jobs. This is the view')) },
  { check: 'sheet-number', name: 'a page word names a sheet by its number', break: (d) => edit(d, 'data/page.tsv', (s) => s.replace(/^lead\t/m, 'lead\tSheet 3 is the timeline. ')) },
  { check: 'files', name: 'the page reads sheets.tsv, and it is missing', break: (d) => rmSync(join(d, 'data/sheets.tsv')) },
  { check: 'blocks', name: 'sheets.tsv exists, and the page has no block for it', break: (d) => edit(d, PAGE, (s) => s.replace('id="tsv-sheets"', 'id="tsv-pages"')) },
  { check: 'source', name: 'a part with no source', break: (d) => addRow(d, 'parts', part({ source: '' })) },
  { check: 'source', name: 'a link with no source', break: (d) => addRow(d, 'links', ['basket', 'mailer', 'receipt', '']) },
  { check: 'assumed', name: 'a source that admits a guess', break: (d) => addRow(d, 'parts', part({ source: 'inferred from the folder name' })) },
  { check: 'assumed', name: 'a source with a question mark', break: (d) => addRow(d, 'links', ['basket', 'mailer', 'receipt', 'shop/mail/send.py?']) },
  { check: 'page', name: 'the status of the whole is empty', break: (d) => edit(d, 'data/page.tsv', (s) => s.replace(/^status\t.*$/m, 'status\t')) },
  { check: 'page', name: 'the date is not a date', break: (d) => edit(d, 'data/page.tsv', (s) => s.replace(/^date\t.*$/m, 'date\tlast week')) },
  { check: 'words', name: 'the page uses a word the table lacks', break: (d) => edit(d, 'data/page.tsv', (s) => s.replace(/^close\t.*\n/m, '')) },
  { check: 'words', name: 'a status in use has no word', break: (d) => edit(d, 'data/page.tsv', (s) => s.replace(/^tag_planned\t.*\n/m, '')) },
  { check: 'boundary-empty', name: 'boundary.txt names nothing', break: (d) => writeFileSync(join(d, 'data/boundary.txt'), '# nothing yet\n') },
  { check: 'boundary', name: 'a kept-out name in a visible cell', break: (d) => addRow(d, 'parts', part({ what: 'Books the van of Larkspur Freight.' })) },
  { check: 'boundary', name: 'a kept-out name in a source cell', break: (d) => addRow(d, 'parts', part({ source: 'vendors/larkspur freight/contract.md:2' })) },
  { check: 'boundary', name: 'a kept-out name written as a path', break: (d) => addRow(d, 'parts', part({ source: 'vendors/larkspur_freight/contract.md:2' })) },
  { check: 'boundary', name: 'a kept-out name broken over two lines of the page', break: (d) => edit(d, PAGE, (s) => s.replace('<div class="wrap">', '<div class="wrap"><!-- paid through Tollgate\n  Pay -->')) },
  { check: 'boundary', name: 'a kept-out pattern in the words table', break: (d) => edit(d, 'data/page.tsv', (s) => s.replace(/^notes_left\t.*$/m, 'notes_left\tThe shop server at 10.0.12.7.')) },
  { check: 'boundary', name: 'a kept-out name typed into the page', break: (d) => edit(d, PAGE, (s) => s.replace('<div class="wrap">', '<div class="wrap"><!-- paid through Tollgate Pay -->')) },
  { check: 'blocks', name: 'the page has lost a data block', break: (d) => edit(d, PAGE, (s) => s.replace('id="tsv-links"', 'id="tsv-wires"')) },
  { check: 'stale', name: 'a table changed after the last build', break: (d) => { addRow(d, 'parts', part()); return ['--check'] } },
  {
    check: 'sources', name: 'a cited path that does not exist',
    break: (d) => { const repo = sourceRepo(d); addRow(d, 'parts', part({ source: 'shop/no-such-file.py:3' })); return repo ? ['--verify-sources', repo] : ['--no-git'] },
  },
  {
    check: 'sources', name: 'a cited line past the end of the file',
    break: (d) => { const repo = sourceRepo(d); addRow(d, 'parts', part({ source: 'shop/basket/pay.py:99999' })); return repo ? ['--verify-sources', repo] : ['--no-git'] },
  },
  {
    check: 'sources', name: 'a cited line one past the end of the file',
    break: (d) => { const repo = sourceRepo(d); addRow(d, 'parts', part({ source: `shop/basket/pay.py:${BUILD_LINES + 1}` })); return repo ? ['--verify-sources', repo] : ['--no-git'] },
  },
  {
    check: 'sources', name: 'a file that is missing at a revision git knows',
    break: (d) => { const repo = sourceRepo(d); addRow(d, 'parts', part({ source: 'shop/added-later.py:1@HEAD' })); return repo ? ['--verify-sources', repo] : ['--no-git'] },
  },
  {
    check: 'sources', name: 'a missing file under a folder with an @ in its name',
    break: (d) => { const repo = sourceRepo(d); addRow(d, 'parts', part({ source: 'packages/@scope/missing.ts:3' })); return repo ? ['--verify-sources', repo] : ['--no-git'] },
  },
  {
    check: 'sources', name: 'a cited tag that git does not know',
    break: (d) => { const repo = sourceRepo(d); addRow(d, 'parts', part({ source: 'v9.9.9' })); return repo ? ['--verify-sources', repo] : ['--no-git'] },
  },
  {
    check: 'sources', name: 'a cited commit that does not exist',
    break: (d) => { const repo = sourceRepo(d); addRow(d, 'parts', part({ source: 'deadbeefdeadbeef' })); return repo ? ['--verify-sources', repo] : ['--no-git'] },
  },
]

/** @param {string} dir @returns {string} the page text, or nothing when a case removed the page */
const pageText = (dir) => (existsSync(join(dir, PAGE)) ? readFileSync(join(dir, PAGE), 'utf8') : '')

let failed = 0
/** @param {boolean} ok @param {string} line */
const report = (ok, line) => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`)
}

// 1. The starter as shipped passes, and its page is up to date against its tables.
const shipped = build([TEMPLATES, '--check'])
report(shipped.code === 0, `the shipped starter passes and is up to date${shipped.code === 0 ? '' : `\n${shipped.out}`}`)

// 2. A copy with real files behind its sources passes --verify-sources.
{
  const dir = freshCopy()
  const repo = sourceRepo(dir)
  if (!repo) report(false, 'git is not available, so the sources check cannot be proven')
  else {
    const r = build([dir, '--check', '--verify-sources', repo])
    report(r.code === 0, `an unbroken copy passes --verify-sources${r.code === 0 ? '' : `\n${r.out}`}`)
  }
  rmSync(dir, { recursive: true, force: true })
}

// 2b. A system in several repositories: a source with the prefix of a named repository is checked there.
{
  const dir = freshCopy()
  const repo = sourceRepo(dir)
  const second = join(dir, 'second')
  let made = false
  try {
    execFileSync('git', ['init', '-q', second])
    cpSync(BUILD, join(second, 'svc/queue.ts'), { recursive: true })
    cpSync(BUILD, join(second, 'svc/moved.ts'))
    execFileSync('git', ['-C', second, 'add', '-A'])
    execFileSync('git', ['-C', second, '-c', 'user.name=gate', '-c', 'user.email=gate@example.invalid', 'commit', '-q', '-m', 'second'])
    // After the commit the working tree moves on: the file is one line long there.
    writeFileSync(join(second, 'svc/moved.ts'), 'one line\n')
    made = true
  } catch { /* reported below */ }
  if (!repo || !made) report(false, 'git is not available, so the cases for several repositories cannot be proven')
  else {
    const two = ['--verify-sources', repo, '--verify-sources', `second=${second}`]
    const sourcesLines = (/** @type {string} */ out) => out.split('\n').filter((l) => l.startsWith('[sources]'))
    const good = freshCopy()
    addRow(good, 'parts', part({ source: 'second:svc/queue.ts:3; second:svc/queue.ts:3@HEAD; shop/basket/pay.py:1' }))
    const g = build([good, '--check', ...two])
    report(sourcesLines(g.out).length === 0, `a source in a second, named repository passes --verify-sources${sourcesLines(g.out).length ? `\n${g.out}` : ''}`)
    const bad = freshCopy()
    addRow(bad, 'parts', part({ source: 'second:svc/no-such-file.ts:3' }))
    const b = build([bad, '--check', ...two])
    report(b.code === 1 && sourcesLines(b.out).length === 1, `[sources] a path that is missing in the named repository${b.code === 1 ? '' : `: exit ${b.code}\n${b.out}`}`)
    // Without the second repository on the command line, its prefix proves nothing: the source must fail, not pass unchecked.
    const alone = build([good, '--check', '--verify-sources', repo])
    report(alone.code === 1 && sourcesLines(alone.out).length > 0, `[sources] a prefix whose repository was not given${alone.code === 1 ? '' : `: exit ${alone.code}\n${alone.out}`}`)
    const twice = build([good, '--check', '--verify-sources', repo, '--verify-sources', second])
    report(twice.code === 2 && twice.out.includes('usage:'), `two repositories without a name are refused as a usage error${twice.code === 2 ? '' : `: exit ${twice.code}\n${twice.out}`}`)
    // A source that ends in a commit is read at that commit, also for its line: the working tree may be shorter or longer.
    const pinned = freshCopy()
    addRow(pinned, 'parts', part({ source: 'second:svc/moved.ts:50@HEAD' }))
    const p = build([pinned, '--check', ...two])
    report(sourcesLines(p.out).length === 0, `a line that exists at the cited commit passes, though the working tree has moved on${sourcesLines(p.out).length ? `\n${p.out}` : ''}`)
    const past = freshCopy()
    addRow(past, 'parts', part({ source: `second:svc/moved.ts:${BUILD_LINES + 1}@HEAD` }))
    const q = build([past, '--check', ...two])
    report(q.code === 1 && sourcesLines(q.out).length === 1, `[sources] a line past the end of the file at the cited commit${q.code === 1 ? '' : `: exit ${q.code}\n${q.out}`}`)
    const unpinned = freshCopy()
    addRow(unpinned, 'parts', part({ source: 'second:svc/moved.ts:50' }))
    const u = build([unpinned, '--check', ...two])
    report(u.code === 1 && sourcesLines(u.out).length === 1, `[sources] the same line without a commit fails in the working tree${u.code === 1 ? '' : `: exit ${u.code}\n${u.out}`}`)
    for (const d of [good, bad, pinned, past, unpinned]) rmSync(d, { recursive: true, force: true })
  }
  rmSync(dir, { recursive: true, force: true })
}

// 3. Each broken copy fails, and for the stated reason.
for (const c of CASES) {
  const dir = freshCopy()
  try {
    const extra = c.break(dir) ?? []
    if (extra.includes('--no-git')) { report(false, `[${c.check}] ${c.name}: skipped, git is not available`); continue }
    const before = pageText(dir)
    const r = build([dir, ...extra])
    const named = r.out.includes(`[${c.check}]`)
    const untouched = pageText(dir) === before
    report(r.code === 1 && named && untouched, `[${c.check}] ${c.name}${r.code === 1 && named ? '' : `: exit ${r.code}, output:\n${r.out}`}${untouched ? '' : ': the page was changed by a failing build'}`)
  } catch (e) {
    report(false, `[${c.check}] ${c.name}: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// 4. Honest sources pass. A gate that also stops correct work gets switched off.
/** @type {{ name: string, source: string }[]} */
const HONEST = [
  { name: 'a path that holds a guess word', source: 'src/inference/server.py:3' },
  { name: 'a file named todo', source: 'docs/todo.md:1-4' },
  { name: 'a link with a query string', source: 'https://example.org/spec?rev=3' },
  { name: 'a folder name with an @', source: 'packages/@scope/x.ts:3@r2' },
  { name: 'a path, a commit and a link in one cell', source: 'docs/unknown-hosts.md:2; 0123abc; https://example.org/a?b' },
]
for (const h of HONEST) {
  const dir = freshCopy()
  addRow(dir, 'parts', part({ source: h.source }))
  const r = build([dir, '--check'])
  // The copy is stale after the new row, so "passes" here means: the only problem is [stale].
  const others = r.out.split('\n').filter((l) => /^\[/.test(l) && !l.startsWith('[stale]'))
  report(others.length === 0, `honest source passes: ${h.name}${others.length ? `\n${others.join('\n')}` : ''}`)
  rmSync(dir, { recursive: true, force: true })
}

// 4b. Honest tables that the checks must let through.
{
  // A source in words, and a revision label that git does not know, pass --verify-sources as "not checked".
  const dir = freshCopy()
  const repo = sourceRepo(dir)
  if (!repo) report(false, 'git is not available, so the honest --verify-sources cases cannot be proven')
  else {
    addRow(dir, 'parts', part({ source: 'internal design note, revision 3; shop/basket/pay.py:1@r7' }))
    const r = build([dir, '--check', '--verify-sources', repo])
    const others = r.out.split('\n').filter((l) => /^\[/.test(l) && !l.startsWith('[stale]'))
    report(others.length === 0, `a source in words and an unknown revision label pass --verify-sources${others.length ? `\n${others.join('\n')}` : ''}`)
    // A tag that git knows is a revision, as a commit is: a timeline cites one for a date.
    const d3 = freshCopy()
    cpSync(join(dir, 'repo'), join(d3, 'repo'), { recursive: true })
    edit(d3, 'data/steps.tsv', (s) => s.replace('\tdocs/history.md:40\n', '\tv1.0.0; docs/history.md:40\n'))
    const r3 = build([d3, '--check', '--verify-sources', join(d3, 'repo')])
    const o3 = r3.out.split('\n').filter((l) => /^\[/.test(l) && !l.startsWith('[stale]'))
    report(o3.length === 0, `a tag that git knows passes --verify-sources${o3.length ? `\n${o3.join('\n')}` : ''}`)
    rmSync(d3, { recursive: true, force: true })
    // The last line of a file is a line of that file.
    const d2 = freshCopy()
    addRow(d2, 'parts', part({ source: `shop/basket/pay.py:${BUILD_LINES}` }))
    const r2 = build([d2, '--check', '--verify-sources', repo])
    report(!r2.out.includes('[sources]'), `the last line of a file passes --verify-sources${r2.out.includes('[sources]') ? `\n${r2.out}` : ''}`)
    rmSync(d2, { recursive: true, force: true })
  }
  rmSync(dir, { recursive: true, force: true })
}
{
  // Extra columns of the subject, and a link with its own status, build.
  const dir = freshCopy()
  edit(dir, 'data/parts.tsv', (s) => withColumn(s, 8, 'owner', 'shop team'))
  edit(dir, 'data/links.tsv', (s) => withColumn(s, 3, 'status', 'planned'))
  const r = build([dir])
  report(r.code === 0, `an extra column and a link status build${r.code === 0 ? '' : `\n${r.out}`}`)
  rmSync(dir, { recursive: true, force: true })
}
{
  // A page made before sheets.tsv existed (5.1.0) builds as before. A typed "Sheet 1" is not checked there,
  // because such a page has no index and its sheets do not move.
  const dir = freshCopy()
  asBefore(dir)
  edit(dir, 'data/page.tsv', (s) => s.replace(/^lead\t/m, 'lead\tSheet 1 shows the parts. '))
  const r = build([dir])
  const ok = r.code === 0 && /^ok: 14 parts, 19 links, 5 steps, 5 areas; 3 boundary terms;/m.test(r.out)
  report(ok, `a page without sheets.tsv builds as before${ok ? '' : `\n${r.out}`}`)
  const again = build([dir, '--check'])
  report(again.code === 0, `a page without sheets.tsv is up to date after its build${again.code === 0 ? '' : `\n${again.out}`}`)
  rmSync(dir, { recursive: true, force: true })
}
{
  // One drawing sheet and the notes: the steps need no sheet column.
  const dir = freshCopy()
  edit(dir, 'data/sheets.tsv', (s) => s.split('\n').filter((l, i) => i === 0 || /^(parts|notes)\t/.test(l)).join('\n'))
  edit(dir, 'data/steps.tsv', (s) => withoutColumns(s.split('\n').filter((l, i) => i === 0 || l.startsWith('parts\t')).join('\n'), ['sheet']))
  const r = build([dir])
  report(r.code === 0 && r.out.includes('2 sheets'), `one drawing sheet needs no sheet column${r.code === 0 ? '' : `\n${r.out}`}`)
  rmSync(dir, { recursive: true, force: true })
}
{
  // A timeline may mix a year, a month and a day, as long as it goes forward.
  const dir = freshCopy()
  edit(dir, 'data/steps.tsv', (s) => s.replace('\t2019-03\t', '\t2019\t').replace('\t2022-06\t', '\t2022-06-14\t'))
  const r = build([dir])
  report(r.code === 0, `a timeline with a year, a month and a day builds${r.code === 0 ? '' : `\n${r.out}`}`)
  rmSync(dir, { recursive: true, force: true })
}
{
  // A mistyped option stops the run; it must not pass as a build without the check it asked for.
  const r = build([TEMPLATES, '--check', '--verify-source', TEMPLATES])
  report(r.code === 2 && r.out.includes('unknown option'), `a mistyped option is refused${r.code === 2 ? '' : `: exit ${r.code}\n${r.out}`}`)
}

// 5. The same two properties on generated input, from a fixed seed so a failure can be repeated.
{
  let seed = 20261204
  const rnd = (/** @type {number} */ n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  const pick = (/** @type {string[]} */ list) => list[rnd(list.length)]
  const SEG = ['src', 'todo', 'inference', 'guess', 'assumed', 'probably', 'unknown', 'lib', '@scope', 'estimate-v2', 'tbd']
  const EXT = ['.py', '.md', '.ts', '.sql', '.cron']
  const honestItem = () => {
    const form = rnd(4)
    if (form === 0) return `https://example.org/${pick(SEG)}?${pick(SEG)}=${rnd(99)}`
    if (form === 1) return Array.from({ length: 7 + rnd(34) }, () => '0123456789abcdef'[rnd(16)]).join('')
    const path = `${Array.from({ length: 1 + rnd(3) }, () => pick(SEG)).join('/')}/${pick(SEG)}${pick(EXT)}`
    const line = rnd(2) ? `:${1 + rnd(400)}${rnd(3) === 0 ? `-${401 + rnd(50)}` : ''}` : ''
    return `${path}${line}${rnd(4) === 0 ? `@r${rnd(9)}` : ''}`
  }
  const dir = freshCopy()
  for (let i = 0; i < 80; i++) addRow(dir, 'links', ['basket', 'mailer', `generated ${i}`, Array.from({ length: 1 + rnd(3) }, honestItem).join('; ')])
  const all = build([dir, '--check'])
  const others = all.out.split('\n').filter((l) => /^\[/.test(l) && !l.startsWith('[stale]'))
  report(others.length === 0, `80 generated honest source cells pass${others.length ? `\n${others.join('\n')}` : ''}`)
  rmSync(dir, { recursive: true, force: true })

  const GUESSY = ['assumed', 'inferred', 'a guess', 'estimated', 'probably', 'unknown', 'unverified', 'TBD', 'todo', 'from memory']
  let caught = 0
  const missed = []
  for (let i = 0; i < GUESSY.length; i++) {
    const text = rnd(2) ? `${GUESSY[i]} from the ${pick(['folder name', 'old diagram', 'team chat'])}` : `the ${pick(['config', 'runbook'])}, ${GUESSY[i]}`
    const d = freshCopy()
    addRow(d, 'links', ['basket', 'mailer', 'guessed', rnd(2) ? text : `${honestItem()}; ${text}`])
    if (build([d]).out.includes('[assumed]')) caught++
    else missed.push(text)
    rmSync(d, { recursive: true, force: true })
  }
  report(caught === GUESSY.length, `${caught} of ${GUESSY.length} generated guess sources are rejected${missed.length ? `: missed ${missed.join(' | ')}` : ''}`)
}

// 5b. Generated timelines, from a fixed seed: dates that go forward pass, in any mix of year, month and day;
// the same dates with two of different value swapped fail [dates].
{
  let seed = 20261207
  const rnd = (/** @type {number} */ n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  const pad = (/** @type {number} */ v) => String(v).padStart(2, '0')
  const full = (/** @type {string} */ w) => w.padEnd(10, w.length === 4 ? '-01-01' : '-01')
  /** Writes the dates into the when column of the five timeline steps of a copy. @param {string} dir @param {string[]} list */
  const setDates = (dir, list) => {
    const file = join(dir, 'data/steps.tsv')
    let k = 0
    writeFileSync(file, readFileSync(file, 'utf8').replace(/^(growth\t(?:[^\t]*\t){4})[^\t]*(\t)/gm, (_, a, b) => a + list[k++] + b))
    if (k !== list.length) throw new Error(`the starter has ${k} timeline steps, the case wrote ${list.length} dates`)
  }
  let forward = 0, swapped = 0, swaps = 0
  const misses = []
  for (let i = 0; i < 30; i++) {
    const dates = Array.from({ length: 5 }, () => {
      const y = 1990 + rnd(40), m = 1 + rnd(12), d = 1 + rnd(28), g = rnd(3)
      return g === 0 ? `${y}` : g === 1 ? `${y}-${pad(m)}` : `${y}-${pad(m)}-${pad(d)}`
    }).sort((a, b) => (full(a) < full(b) ? -1 : full(a) > full(b) ? 1 : 0))
    const d1 = freshCopy()
    setDates(d1, dates)
    if (!build([d1]).out.includes('[dates]')) forward++
    else misses.push(`forward ${dates.join(' ')}`)
    rmSync(d1, { recursive: true, force: true })
    const a = rnd(4), b = a + 1 + rnd(4 - a)
    if (full(dates[a]) === full(dates[b])) continue
    const back = [...dates]
    ;[back[a], back[b]] = [back[b], back[a]]
    swaps++
    const d2 = freshCopy()
    setDates(d2, back)
    if (build([d2]).out.includes('[dates]')) swapped++
    else misses.push(`swapped ${back.join(' ')}`)
    rmSync(d2, { recursive: true, force: true })
  }
  report(forward === 30 && swapped === swaps && swaps > 20, `${forward} of 30 generated timelines that go forward pass; ${swapped} of ${swaps} with two dates swapped fail [dates]${misses.length ? `: ${misses.join(' | ')}` : ''}`)
}

// 6. No check of build.mjs is without a breaking case.
const ids = build(['--list-checks']).out.trim().split('\n').map((l) => l.split('\t')[0])
const proven = new Set(CASES.map((c) => c.check))
for (const id of ids) if (!proven.has(id)) report(false, `[${id}] has no breaking case in gate-test.mjs`)
for (const id of proven) if (!ids.includes(id)) report(false, `[${id}] is tested here, and build.mjs has no such check`)

console.log(`\n${failed ? `${failed} FAILED` : 'all passed'}: ${CASES.length} breaking cases over ${ids.length} checks`)
process.exit(failed ? 1 : 0)
