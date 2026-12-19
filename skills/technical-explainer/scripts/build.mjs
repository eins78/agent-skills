#!/usr/bin/env node
// @ts-check
/**
 * Checks the fact tables of a technical explainer, then writes them into the page.
 *
 *   node build.mjs <dir>                          check, then embed into the page
 *   node build.mjs <dir> --check                  check only; also fails when the page is out of date
 *   node build.mjs <dir> --verify-sources <repo>  also prove that every cited path and commit exists in <repo>
 *   node build.mjs <dir> --verify-sources <repo> --verify-sources <name>=<repo2>
 *                                                 a system in several repositories: a source written as
 *                                                 <name>:path:line is checked in <repo2>, every other one in <repo>
 *   node build.mjs <dir> --page <file>            name the page, if <dir> holds more than one .html file
 *   node build.mjs --list-checks                  print the id of every check
 *
 * <dir> holds the page (one .html file) and data/ with six tables and boundary.txt, plus an
 * optional sheets.tsv that lists the page's sheets. Without sheets.tsv the page has one
 * drawing sheet and the notes, as it did before 1.0.0-beta.2.
 * The tables are the source of truth. The page carries a copy between
 * `<script type="text/tab-separated-values" id="tsv-<name>">` tags, replaced on every build.
 *
 * Exit 0: every check passed. Exit 1: at least one problem, one per line as `[check] where: what`.
 * Node built-ins only. `--verify-sources` also needs git, for commits.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

/**
 * Every check has an id. gate-test.mjs proves each one fails on a broken input,
 * and fails itself when an id has no such proof.
 */
const CHECKS = /** @type {const} */ ({
  files: 'a table, boundary.txt or the page is missing',
  columns: 'a table lacks an expected column, has them out of order, or does not end in the expected last column',
  fields: 'a row has more or fewer fields than the header',
  markup: 'a cell holds text that would break the page (a closing script tag, an opening HTML comment, a control character)',
  ids: 'an id is malformed or used twice',
  values: 'a kind, area, status or owned value is not one of the allowed values',
  refs: 'a link or a step names a part that does not exist, or a link is doubled',
  steps: 'the steps of a sheet are not numbered 1, 2, 3 …, or a step has no parts',
  reach: 'a part is in no step, so it is dimmed at every step and the parts list never shows it',
  sheets: 'sheets.tsv is wrong: an unknown kind, no notes sheet at the end, a step that belongs to no drawing sheet, a drawing sheet without steps, or a group that is not a column of parts.tsv or has no area for a part named in a step',
  dates: 'a timeline step has no date, or the dates of a timeline go backwards',
  'sheet-number': 'a cell refers to a sheet by its number, which goes out of date when a sheet is added (checked only with sheets.tsv)',
  source: 'a part, link or step has no source',
  assumed: 'a source cell admits a guess; an assumption belongs in the assumed column',
  page: 'a required key of the page table is missing or empty, or the date is not a date',
  words: 'the page uses a word key that the page table does not have',
  'boundary-empty': 'boundary.txt names no term and does not say !none',
  boundary: 'a term from boundary.txt is in a table or in the page',
  blocks: 'the page has no data block for a table',
  stale: 'the page is out of date against the tables (only with --check)',
  sources: 'a cited path or commit does not exist (only with --verify-sources)',
})

/**
 * Column order of each table. `sourced` tables need a source on every row; an `optional` table may be absent.
 * A table may carry extra columns of its subject (an owner, an origin) anywhere before the last column;
 * the checks hold them to the boundary list, and the page's script decides how to show them.
 * Extra columns the build reads: `status` on links (a planned link between two parts that exist),
 * `sheet` and `when` on steps (the sheet of a step, the date of a timeline step), `group` on sheets
 * (the column of parts.tsv that places the parts in areas on that sheet).
 * No table ends in a column that may be empty: an editor that strips trailing
 * white space would then remove the last tab and change the field count.
 */
const TABLES = /** @type {const} */ ({
  page: { cols: ['key', 'value'], sourced: false, optional: false },
  sheets: { cols: ['id', 'title', 'lead', 'kind'], sourced: false, optional: true },
  areas: { cols: ['id', 'name', 'short', 'owned'], sourced: false, optional: false },
  kinds: { cols: ['kind', 'letter', 'label'], sourced: false, optional: false },
  parts: { cols: ['id', 'name', 'kind', 'area', 'what', 'detail', 'status', 'assumed', 'source'], sourced: true, optional: false },
  links: { cols: ['from', 'to', 'label', 'source'], sourced: true, optional: false },
  steps: { cols: ['n', 'title', 'text', 'parts', 'source'], sourced: true, optional: false },
})
const NAMES = /** @type {(keyof typeof TABLES)[]} */ (Object.keys(TABLES))
const STATUSES = ['built', 'in-progress', 'planned', 'outlook', 'removed']
/** A drawing sheet has steps; the notes sheet closes the page. */
const SHEET_KINDS = ['schematic', 'timeline', 'notes']
/** A timeline date: a year, a month or a day. */
const WHEN = /^\d{4}(-\d{2}(-\d{2})?)?$/
const PAGE_KEYS = ['title', 'lead', 'lang', 'drawing', 'revision', 'date', 'status', 'source']
const FLAGS = ['--check', '--verify-sources', '--page', '--list-checks']
const ID = /^[a-z0-9][a-z0-9-]*$/
/**
 * Words that say "nobody read this". A fact with such a source is an assumption.
 * The test runs on free text only: a path such as src/inference/server.py:3 and a
 * link with a query string are honest sources that happen to hold such a word.
 */
const GUESS = /\b(assum\w*|infer\w*|guess\w*|estimat\w*|probabl\w*|unknown|unverified|tbd|todo|from memory)\b|\?/i
const LINK = /^https?:\/\/\S+$/
const COMMIT = /^[0-9a-f]{7,40}$/
/**
 * A path, then an optional line or line range, then an optional revision label.
 * The label has no slash, so an @ inside a folder name (packages/@scope/x.ts) stays part of the path.
 */
const PATH = /^([^\s?]+?)(?::(\d+)(?:-(\d+))?)?(?:@([^\s/:@]+))?$/

/** @param {string} cell @returns {string[]} the items of a source cell */
const sourceItems = (cell) => cell.split(';').map((s) => s.trim()).filter(Boolean)
/** @param {string} item @returns {boolean} true when the item is free text and not a link, a commit or a path */
const isFreeText = (item) => !LINK.test(item) && !COMMIT.test(item) && !(PATH.test(item) && /[/.]/.test(item))

/** @typedef {{ head: string[], rows: Record<string, string>[], raw: string, absent?: boolean }} Table */
/** @typedef {{ label: string, test: (text: string) => boolean }} Term */

const args = process.argv.slice(2)
if (args.includes('--list-checks')) {
  for (const [id, what] of Object.entries(CHECKS)) console.log(`${id}\t${what}`)
  process.exit(0)
}
/** @param {string} flag @returns {string | undefined} */
const option = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined)
const checkOnly = args.includes('--check')
/** @param {string} flag @returns {string[]} every value of a flag that may be given more than once */
const options = (flag) => args.flatMap((a, i) => (a === flag && args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? [args[i + 1]] : []))
/**
 * A repository of --verify-sources. The value `name=path` names it, and a source cell cites it as `name:path:line`.
 * A value without a name is the default repository, for every source without such a prefix.
 * @typedef {{ name: string, arg: string, root: string }} Repo
 */
const REPO_NAME = /^[a-z][a-z0-9-]*$/
/** @type {Repo[]} */
const repos = options('--verify-sources').map((arg) => {
  const eq = arg.indexOf('=')
  const name = eq > 0 && REPO_NAME.test(arg.slice(0, eq)) ? arg.slice(0, eq) : ''
  return { name, arg, root: resolve(name ? arg.slice(eq + 1) : arg) }
})
const repoFlags = args.filter((a) => a === '--verify-sources').length
const pageArg = option('--page')
const dirArg = args.find((a, i) => !a.startsWith('--') && !['--verify-sources', '--page'].includes(args[i - 1] ?? ''))
// A mistyped flag must not pass in silence: --verify-source would skip the check it was meant to add.
const unknown = args.filter((a) => a.startsWith('--') && !FLAGS.includes(a))
if (unknown.length) console.error(`unknown option: ${unknown.join(', ')}`)
// Two repositories with one name (or two without a name) would make a source ambiguous.
const sameName = new Set(repos.map((r) => r.name)).size !== repos.length
if (sameName) console.error('--verify-sources: each repository needs its own name (name=path), and only one may have no name')
if (unknown.length || !dirArg || repoFlags !== repos.length || sameName || (args.includes('--page') && !pageArg)) {
  console.error('usage: node build.mjs <dir> [--check] [--verify-sources [<name>=]<repo>]… [--page <file>] | --list-checks')
  process.exit(2)
}
const DIR = resolve(dirArg)
const DATA = join(DIR, 'data')

/** @type {string[]} */
const problems = []
/**
 * Records one problem.
 * @param {keyof typeof CHECKS} check @param {string} where @param {string} what
 */
const bad = (check, where, what) => problems.push(`[${check}] ${where}: ${what}`)
/** Prints the problems and stops. Used when later checks would only repeat an earlier failure. */
const stopIfBad = () => {
  if (!problems.length) return
  console.error(problems.join('\n'))
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'}. The page was not changed.`)
  process.exit(1)
}

// ---- files, columns, fields, markup ----

/** @returns {string | undefined} the page path, when exactly one page can be named */
function findPage() {
  if (pageArg) {
    const p = isAbsolute(pageArg) ? pageArg : join(DIR, pageArg)
    if (existsSync(p)) return p
    bad('files', pageArg, 'the page named with --page does not exist')
    return undefined
  }
  const html = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.html')) : []
  if (html.length === 1) return join(DIR, html[0])
  bad('files', dirArg ?? '', html.length ? `${html.length} .html files; name one with --page` : 'no .html page in this folder')
  return undefined
}

/** @param {keyof typeof TABLES} name @returns {Table} */
function readTable(name) {
  const file = join(DATA, `${name}.tsv`)
  if (!existsSync(file)) {
    if (!TABLES[name].optional) bad('files', `data/${name}.tsv`, 'missing')
    return { head: [], rows: [], raw: '', absent: true }
  }
  const raw = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '')
  const lines = raw.split('\n')
  const head = lines[0].split('\t')
  const want = /** @type {readonly string[]} */ (TABLES[name].cols)
  const kept = head.filter((h) => want.includes(h))
  const extra = head.filter((h) => !want.includes(h))
  if (kept.join('\t') !== want.join('\t') || head.at(-1) !== want.at(-1) || new Set(head).size !== head.length || extra.some((h) => !/^[a-z][a-z0-9_-]*$/.test(h))) {
    bad('columns', `data/${name}.tsv:1`, `columns must be: ${want.join(', ')}, in this order; an extra column goes before "${want.at(-1)}"`)
  }
  /** @type {Record<string, string>[]} */
  const rows = []
  lines.slice(1).forEach((line, i) => {
    const cells = line.split('\t')
    if (cells.length !== head.length) bad('fields', `data/${name}.tsv:${i + 2}`, `${cells.length} fields, the header has ${head.length}`)
    // An opening comment puts the browser's parser into a state where a later </script> does not end the block.
    if (/<\/script|<!--/i.test(line) || /[\u0000-\u0008\u000b-\u001f]/.test(line)) bad('markup', `data/${name}.tsv:${i + 2}`, 'a closing script tag, an opening HTML comment or a control character')
    rows.push({ ...Object.fromEntries(head.map((h, c) => [h, (cells[c] ?? '').trim()])), _line: String(i + 2) })
  })
  return { head, rows, raw }
}

const pagePath = findPage()
const t = /** @type {Record<keyof typeof TABLES, Table>} */ (Object.fromEntries(NAMES.map((n) => [n, readTable(n)])))
/** The tables this page has: every required one, and sheets.tsv when it exists. */
const PRESENT = NAMES.filter((n) => !t[n].absent)
const hasSheets = !t.sheets.absent
const boundaryFile = join(DATA, 'boundary.txt')
if (!existsSync(boundaryFile)) bad('files', 'data/boundary.txt', 'missing')
stopIfBad()

/** @param {keyof typeof TABLES} name @param {Record<string, string>} row */
const at = (name, row) => `data/${name}.tsv:${row._line}`

// ---- ids, values, refs, steps ----

/** @param {keyof typeof TABLES} name @param {string} col @returns {Set<string>} */
function uniqueIds(name, col) {
  const seen = new Set()
  for (const r of t[name].rows) {
    if (col !== 'kind' && col !== 'key' && !ID.test(r[col])) bad('ids', at(name, r), `"${r[col]}" is not an id (lower-case letters, digits, hyphens)`)
    if (!r[col]) bad('ids', at(name, r), `empty ${col}`)
    if (seen.has(r[col])) bad('ids', at(name, r), `"${r[col]}" is used twice`)
    seen.add(r[col])
  }
  return seen
}
const pageKeys = uniqueIds('page', 'key')
const areaIds = uniqueIds('areas', 'id')
const kindIds = uniqueIds('kinds', 'kind')
const partIds = uniqueIds('parts', 'id')

for (const a of t.areas.rows) {
  if (!['yes', 'no'].includes(a.owned)) bad('values', at('areas', a), `owned is "${a.owned}"; allowed: yes, no`)
  if (!a.name || !a.short) bad('values', at('areas', a), 'an area needs a name and a short name')
}
for (const k of t.kinds.rows) {
  if (!/^[A-Z]{1,3}$/.test(k.letter)) bad('values', at('kinds', k), `letter is "${k.letter}"; allowed: one to three capital letters`)
  if (!k.label) bad('values', at('kinds', k), 'a kind needs a label for the legend')
}
for (const p of t.parts.rows) {
  if (!kindIds.has(p.kind)) bad('values', at('parts', p), `kind "${p.kind}" is not in kinds.tsv`)
  if (!areaIds.has(p.area)) bad('values', at('parts', p), `area "${p.area}" is not in areas.tsv`)
  if (!STATUSES.includes(p.status)) bad('values', at('parts', p), `status is "${p.status}"; allowed: ${STATUSES.join(', ')}`)
  if (!p.name || !p.what) bad('values', at('parts', p), 'a part needs a name and one sentence on what it does')
}

const seenLinks = new Set()
for (const l of t.links.rows) {
  for (const end of ['from', 'to']) if (!partIds.has(l[end])) bad('refs', at('links', l), `${end} "${l[end]}" is not a part`)
  if (l.from === l.to) bad('refs', at('links', l), 'a link from a part to itself')
  const key = `${l.from}\t${l.to}\t${l.label}`
  if (seenLinks.has(key)) bad('refs', at('links', l), 'the same link twice')
  seenLinks.add(key)
  if (!l.label) bad('values', at('links', l), 'a link needs a label')
  if (l.status && !STATUSES.includes(l.status)) bad('values', at('links', l), `status is "${l.status}"; allowed: empty (as its two ends), ${STATUSES.join(', ')}`)
}
// ---- sheets, steps, reach, dates ----

/**
 * A drawing sheet: a schematic or a timeline, with steps. `group` is the column of parts.tsv that places
 * each part in an area on this sheet. Without sheets.tsv the page has one schematic sheet that takes every step.
 * @typedef {{ id: string, kind: string, group: string, row?: Record<string, string> }} Sheet
 */
if (hasSheets) uniqueIds('sheets', 'id')
/** @type {Sheet[]} */
const drawing = hasSheets
  ? t.sheets.rows.filter((s) => s.kind === 'schematic' || s.kind === 'timeline').map((s) => ({ id: s.id, kind: s.kind, group: s.group || 'area', row: s }))
  : [{ id: '', kind: 'schematic', group: 'area' }]
if (hasSheets) {
  for (const s of t.sheets.rows) {
    if (!SHEET_KINDS.includes(s.kind)) bad('sheets', at('sheets', s), `kind is "${s.kind}"; allowed: ${SHEET_KINDS.join(', ')}`)
    if (!s.title || !s.lead) bad('sheets', at('sheets', s), 'a sheet needs a title and a lead paragraph')
    if (s.group && !t.parts.head.includes(s.group)) bad('sheets', at('sheets', s), `group "${s.group}" is not a column of parts.tsv`)
  }
  const notes = t.sheets.rows.filter((s) => s.kind === 'notes')
  if (notes.length !== 1 || t.sheets.rows.at(-1)?.kind !== 'notes') bad('sheets', 'data/sheets.tsv', 'the last sheet, and only the last, must have kind notes: the notes sheet ends the page')
  if (!drawing.length) bad('sheets', 'data/sheets.tsv', 'no drawing sheet; add a sheet of kind schematic or timeline')
  if (drawing.length > 1 && !t.steps.head.includes('sheet')) bad('sheets', 'data/steps.tsv:1', 'there is more than one drawing sheet; add a sheet column before the source column, naming the sheet of each step')
}
// A column other than area that places parts on a sheet holds area ids, like area does.
for (const group of new Set(drawing.map((sh) => sh.group))) {
  if (group === 'area' || !t.parts.head.includes(group)) continue
  for (const p of t.parts.rows) if (p[group] && !areaIds.has(p[group])) bad('values', at('parts', p), `${group} "${p[group]}" is not in areas.tsv`)
}

/** @type {Map<string, Record<string, string>[]>} the steps of each drawing sheet, in table order */
const stepsOf = new Map(drawing.map((sh) => [sh.id, /** @type {Record<string, string>[]} */ ([])]))
for (const s of t.steps.rows) {
  const id = hasSheets ? s.sheet || (drawing.length === 1 ? drawing[0].id : '') : ''
  const list = stepsOf.get(id)
  if (list) list.push(s)
  else bad('sheets', at('steps', s), s.sheet ? `sheet "${s.sheet}" is not a schematic or timeline sheet in sheets.tsv` : 'no sheet; name the sheet this step belongs to')
}
const partById = new Map(t.parts.rows.map((p) => [p.id, p]))
/** Parts that some drawing sheet draws. A part on no sheet is in no parts list and no counter. */
const drawn = new Set()
for (const sh of drawing) {
  const steps = stepsOf.get(sh.id) ?? []
  const timeline = sh.kind === 'timeline'
  if (sh.row && !steps.length) bad('sheets', at('sheets', sh.row), 'no step names this sheet')
  /** On a timeline, a step names the parts that arrive at its date, and -id for a part that leaves. */
  const arrived = new Set()
  let last = ''
  steps.forEach((s, i) => {
    if (s.n !== String(i + 1)) bad('steps', at('steps', s), `n is "${s.n}"; this row must be step ${i + 1}${hasSheets ? ` of sheet "${sh.id}"` : ''}`)
    if (!s.title || !s.text) bad('steps', at('steps', s), 'a step needs a title and a text')
    const ids = s.parts.split(' ').filter(Boolean)
    if (!ids.length) bad('steps', at('steps', s), 'no parts; name the parts of this step, or * for all')
    if (s.parts === '*') {
      if (timeline) bad('sheets', at('steps', s), 'a timeline step names the parts that arrive at its date; * is not allowed on a timeline')
      else for (const p of t.parts.rows) if (p[sh.group]) drawn.add(p.id)
    } else {
      for (const token of ids) {
        const leaves = token.startsWith('-')
        const id = leaves ? token.slice(1) : token
        if (!partIds.has(id)) bad('refs', at('steps', s), `"${id}" is not a part`)
        else if (leaves && !timeline) bad('sheets', at('steps', s), `"${token}": only a timeline step can name a part that leaves`)
        else if (leaves && !arrived.has(id)) bad('sheets', at('steps', s), `"${id}" leaves this timeline before it has arrived`)
        else if (!partById.get(id)?.[sh.group]) bad('sheets', at('steps', s), `"${id}" has no value in the ${sh.group} column of parts.tsv, which places the parts on sheet "${sh.id}"`)
        else if (!leaves) { arrived.add(id); drawn.add(id) }
      }
    }
    if (timeline) {
      const when = s.when ?? ''
      if (!WHEN.test(when)) bad('dates', at('steps', s), `when is "${when}"; a timeline step needs a date (YYYY, YYYY-MM or YYYY-MM-DD) in the when column of steps.tsv`)
      else {
        const full = when.padEnd(10, when.length === 4 ? '-01-01' : '-01')
        if (full < last) bad('dates', at('steps', s), `${when} is before the date of the step above; a timeline goes forward in time`)
        last = full
      }
    }
  })
}
if (!t.steps.rows.length) bad('steps', 'data/steps.tsv', 'no steps; the page needs at least one state to show')
// The parts list and the counters show the parts of the current step. A part in no step is drawn dimmed at every step and is in no list.
if (t.steps.rows.length) for (const p of t.parts.rows) if (!drawn.has(p.id)) bad('reach', at('parts', p), `"${p.id}" is in no step; name it in a step, or add a step with * for all parts`)

// ---- source, assumed ----

for (const name of NAMES) {
  if (!TABLES[name].sourced) continue
  for (const r of t[name].rows) {
    if (!r.source) bad('source', at(name, r), 'no source; say where this fact was read')
    else {
      const guess = sourceItems(r.source).find((item) => isFreeText(item) && GUESS.test(item))
      if (guess) bad('assumed', at(name, r), `the source "${guess}" admits a guess; read the fact, or state the assumption in the assumed column of the part`)
    }
  }
}

// ---- page, words ----

const words = new Map(t.page.rows.map((r) => [r.key, r.value]))
for (const key of PAGE_KEYS) if (!words.get(key)) bad('page', 'data/page.tsv', `"${key}" is missing or empty`)
if (words.get('date') && !/^\d{4}-\d{2}-\d{2}$/.test(words.get('date') ?? '')) bad('page', 'data/page.tsv', 'date must be YYYY-MM-DD, in every language')
if (words.get('lang') && !/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(words.get('lang') ?? '')) bad('page', 'data/page.tsv', 'lang must be a language tag such as en or de-CH')

// The page numbers its sheets. A typed "Sheet 2" points at another sheet once a sheet is added or moved.
// The word is the page's own (sheet_word in page.tsv), so the check works in the page's language.
const sheetWord = words.get('sheet_word')
if (hasSheets && sheetWord) {
  const typed = new RegExp(`(^|[^\\p{L}])${sheetWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+\\d`, 'iu')
  for (const name of PRESENT) {
    for (const r of t[name].rows) {
      for (const col of t[name].head) {
        if (col !== 'source' && typed.test(r[col] ?? '')) bad('sheet-number', at(name, r), `${col} refers to a sheet by its number; use its title instead, because the page numbers the sheets itself`)
      }
    }
  }
}

let html = pagePath ? readFileSync(pagePath, 'utf8') : ''
const pageName = pagePath ? relative(DIR, pagePath) : ''
const blockRe = (/** @type {string} */ name) => new RegExp(`(<script type="text/tab-separated-values" id="tsv-${name}">)[\\s\\S]*?(</script>)`)
if (pagePath) {
  const used = new Set()
  for (const m of html.matchAll(/data-w(?:-aria)?="([^"]+)"/g)) used.add(m[1])
  for (const m of html.matchAll(/\bw\('([a-z0-9_-]+)'\)/g)) used.add(m[1])
  // Keys the script builds from a status or a theme name.
  for (const m of html.matchAll(/\bw\('([a-z0-9_-]+_)' \+/g)) {
    const prefix = m[1]
    if (prefix === 'theme_') for (const x of ['auto', 'light', 'dark']) used.add(prefix + x)
    else {
      for (const p of t.parts.rows) if (prefix === 'st_' || p.status !== 'built') used.add(prefix + p.status)
      for (const l of t.links.rows) if (prefix === 'st_' && l.status) used.add(prefix + l.status)
    }
  }
  for (const key of used) if (!pageKeys.has(key)) bad('words', pageName, `the page uses the word "${key}", and page.tsv has no such key`)
  for (const n of PRESENT) if (!blockRe(n).test(html)) bad('blocks', pageName, `no block <script type="text/tab-separated-values" id="tsv-${n}">`)
  if (!hasSheets && blockRe('sheets').test(html)) bad('files', 'data/sheets.tsv', 'missing, but the page has a block for it (tsv-sheets); add the table, or remove the block if the page has one drawing sheet')
}

// ---- boundary ----

/** @param {string} s @returns {string} lower case, letters and digits only */
const squash = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** @returns {Term[]} */
function readBoundary() {
  /** @type {Term[]} */
  const terms = []
  let none = false
  readFileSync(boundaryFile, 'utf8').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    if (line === '!none') { none = true; return }
    const m = line.match(/^\/(.+)\/([a-z]*)$/)
    if (m) {
      try {
        const re = new RegExp(m[1], m[2].replace('g', ''))
        terms.push({ label: line, test: (text) => re.test(text) })
      } catch {
        bad('boundary-empty', `data/boundary.txt:${i + 1}`, `"${line}" is not a valid pattern`)
      }
    } else {
      // A name also hides in a path or an address: "Larkspur Freight" as larkspur-freight or larkspur_freight.
      // So a plain term is also searched with everything but letters and digits removed.
      const low = line.toLowerCase()
      const tight = squash(line)
      terms.push({ label: line, test: (text) => text.toLowerCase().includes(low) || (tight.length >= 4 && squash(text).includes(tight)) })
    }
  })
  if (!terms.length && !none) bad('boundary-empty', 'data/boundary.txt', 'no terms. Ask the owner what must stay out, list it here, or write the line !none')
  if (terms.length && none) bad('boundary-empty', 'data/boundary.txt', '!none and terms together; keep one')
  return terms
}
const terms = readBoundary()
for (const name of PRESENT) {
  for (const r of t[name].rows) {
    for (const col of t[name].head) {
      const hit = terms.find((term) => term.test(r[col] ?? ''))
      if (hit) bad('boundary', at(name, r), `${col} holds "${hit.label}", which boundary.txt keeps out`)
    }
  }
}
// The words a person typed into the page itself (headings, leads, comments) are held to the same list.
if (pagePath) {
  let own = html
  for (const n of NAMES) own = own.replace(blockRe(n), (_, a, b) => a + b)
  const found = new Set()
  own.split('\n').forEach((line, i) => {
    const hit = terms.find((term) => term.test(line))
    if (hit) { found.add(hit.label); bad('boundary', `${pageName}:${i + 1}`, `the page holds "${hit.label}", which boundary.txt keeps out`) }
  })
  // A term of two words can sit on two lines of the HTML and still be one phrase on the screen.
  const flat = own.replace(/\s+/g, ' ')
  for (const term of terms) if (!found.has(term.label) && term.test(flat)) bad('boundary', pageName, `the page holds "${term.label}" across a line break, which boundary.txt keeps out`)
}

// ---- sources (optional): every cited path and commit exists ----

/**
 * @param {Repo[]} given the repositories of --verify-sources
 * @returns {{ paths: number, commits: number, links: number, words: number, labels: number }}
 */
function verifySources(given) {
  const count = { paths: 0, commits: 0, links: 0, words: 0, labels: 0 }
  for (const r of given) if (!existsSync(r.root)) bad('sources', r.arg, 'this folder does not exist')
  if (given.some((r) => !existsSync(r.root))) return count
  const byName = new Map(given.map((r) => [r.name, r]))
  /** @param {string} root @param {string[]} gitArgs @returns {boolean} */
  const gitIn = (root, gitArgs) => {
    try {
      execFileSync('git', ['-C', root, ...gitArgs], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  }
  /** @type {Map<string, number>} */
  const lineCounts = new Map()
  for (const name of NAMES) {
    if (!TABLES[name].sourced) continue
    for (const r of t[name].rows) {
      for (const cited of sourceItems(r.source)) {
        if (LINK.test(cited)) { count.links++; continue }
        // A source in words ("internal design note, revision 3") is allowed and cannot be proven here.
        if (/\s/.test(cited)) { count.words++; continue }
        // A prefix that names a repository (relay:src/queue.ts:41) sends the rest to that repository; every other source goes to the default one.
        const pre = cited.match(/^([a-z][a-z0-9-]*):(.+)$/)
        const named = pre ? byName.get(pre[1]) : undefined
        const where = named ?? byName.get('')
        if (!where) { bad('sources', at(name, r), `"${cited}" names none of the repositories given; pass its repository as name=path, or one repository without a name`); continue }
        const item = named && pre ? pre[2] : cited
        const { root, arg: repo } = where
        /** @param {string[]} gitArgs */
        const git = (gitArgs) => gitIn(root, gitArgs)
        if (COMMIT.test(item)) {
          count.commits++
          if (!git(['cat-file', '-e', `${item}^{commit}`])) bad('sources', at(name, r), `commit ${item} is not in ${repo}`)
          continue
        }
        // A tag or a branch that git knows (v2.40.0) names a revision, as a commit does; a timeline cites it for a date.
        if (!item.includes('/') && !existsSync(resolve(root, item)) && git(['rev-parse', '--verify', '-q', `${item}^{commit}`])) { count.commits++; continue }
        const m = item.match(PATH)
        if (!m) { bad('sources', at(name, r), `"${item}" is not a path, a commit or a link`); continue }
        const [, path, from, to, rev] = m
        const file = resolve(root, path)
        count.paths++
        if (relative(root, file).startsWith('..')) { bad('sources', at(name, r), `path ${path} is not in ${repo}`); continue }
        // A revision label that git knows (a tag, a branch, a commit) is checked there. Any other label (r2) is counted as not checked.
        if (rev && git(['rev-parse', '--verify', '-q', `${rev}^{commit}`])) {
          if (!git(['cat-file', '-e', `${rev}:${path}`])) { bad('sources', at(name, r), `path ${path} is not in ${repo} at ${rev}`); continue }
          // The line is counted in the file as it was at that revision: the working tree may have moved on.
          const lastAt = Number(to ?? from ?? 0)
          if (lastAt) {
            const key = `${root}\n${rev}:${path}`
            if (!lineCounts.has(key)) {
              let text = ''
              try { text = execFileSync('git', ['-C', root, 'show', `${rev}:${path}`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { /* counted as empty: the line is then reported as missing */ }
              lineCounts.set(key, text.split('\n').length - (text.endsWith('\n') ? 1 : 0))
            }
            if (lastAt > (lineCounts.get(key) ?? 0)) bad('sources', at(name, r), `${path} has no line ${lastAt} at ${rev}`)
          }
          continue
        } else if (rev) count.labels++
        if (!existsSync(file)) { bad('sources', at(name, r), `path ${path} is not in ${repo}`); continue }
        const last = Number(to ?? from ?? 0)
        if (!last) continue
        if (!lineCounts.has(file)) {
          const text = readFileSync(file, 'utf8')
          lineCounts.set(file, text.split('\n').length - (text.endsWith('\n') ? 1 : 0))
        }
        if (last > (lineCounts.get(file) ?? 0)) bad('sources', at(name, r), `${path} has no line ${last}`)
      }
    }
  }
  return count
}
const verified = repos.length ? verifySources(repos) : undefined

// ---- stale, embed ----

/** @param {string} s */
const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** @param {string} page @returns {string} the page with every block and the title written from the tables */
function embed(page) {
  let out = page
  for (const n of PRESENT) out = out.replace(blockRe(n), (_, a, b) => `${a}\n${t[n].raw}\n${b}`)
  return out.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escHtml(words.get('title') ?? '')}</title>`)
}
const built = pagePath && !problems.length ? embed(html) : html
if (checkOnly && pagePath && !problems.length && built !== html) {
  bad('stale', pageName, 'the tables changed after the last build; run build.mjs without --check')
}
stopIfBad()

const n = Object.fromEntries(NAMES.map((name) => [name, t[name].rows.length]))
const ran = Object.keys(CHECKS).filter((id) => (id !== 'stale' || checkOnly) && (id !== 'sources' || repos.length) && (id !== 'sheet-number' || (hasSheets && sheetWord)))
// The sheet count is computed here and on the page, never typed.
const sheetCount = hasSheets ? `; ${n.sheets} sheets (${drawing.map((sh) => `${sh.id}: ${sh.kind}, ${stepsOf.get(sh.id)?.length ?? 0} steps`).join('; ')}; notes)` : ''
console.log(`ok: ${n.parts} parts, ${n.links} links, ${n.steps} steps, ${n.areas} areas${sheetCount}; ${terms.length} boundary terms; ${ran.length} of ${Object.keys(CHECKS).length} checks ran`)
if (verified) console.log(`sources: ${verified.paths} paths and ${verified.commits} commits or tags found in ${repos.map((r) => r.arg).join(', ')}; not checked: ${verified.links} links, ${verified.words} sources in words, ${verified.labels} revision labels`)
else console.log('sources: not verified against a repository (run with --verify-sources <repo>)')
if (checkOnly) process.exit(0)
if (pagePath && built !== html) {
  writeFileSync(pagePath, built)
  console.log(`embedded into ${pageName}`)
} else {
  console.log(`${pageName} is up to date`)
}
