#!/usr/bin/env node
// Serveur MCP local pour Jev (TypeSafe). Aucune dépendance : Node 18+ suffit.
// Tourne sur le PC, avec le réseau du PC. La clé n'est jamais renvoyée à Claude.

import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const VERSION = '0.3.0';
const KEY_FILE = process.env.JEV_KEY_FILE || join(homedir(), '.config', 'jev', 'key');
const ROUTES = {
  openrouter: { base: 'https://openrouter.ai/api', model: 'typesafe/jev-1.14' },
  typesafe: { base: 'https://api.typesafe.ai', model: 'jev-latest' },
};
const RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504, 529]);
const MAX_ATTEMPTS = 6;
const REQUEST_TIMEOUT_MS = 30_000;

// ---------- Clé et route ----------

async function resolveAuth() {
  let key = process.env.OPENROUTER_API_KEY?.trim();
  let source = key ? 'variable OPENROUTER_API_KEY' : null;
  let route = key ? 'openrouter' : null;
  if (!key && process.env.TYPESAFE_API_KEY?.trim()) {
    key = process.env.TYPESAFE_API_KEY.trim();
    source = 'variable TYPESAFE_API_KEY';
    route = 'typesafe';
  }
  if (!key && existsSync(KEY_FILE)) {
    // Relu à chaque appel : poser la clé ne demande pas de redémarrer l'app.
    key = (await readFile(KEY_FILE, 'utf8')).replace(/^﻿/, '').trim();
    source = 'fichier de clé';
    route = key.startsWith('sk-or-') ? 'openrouter' : 'typesafe';
  }
  if (!key) return null;
  const base = process.env.JEV_BASE_URL || ROUTES[route].base;
  return { key, route, source, base, model: process.env.JEV_MODEL || ROUTES[route].model };
}

function missingKeyMessage() {
  return `Aucune clé Jev trouvée. Créer une clé sur https://openrouter.ai/keys, puis la poser dans ${KEY_FILE} (une seule ligne). Ne jamais la coller dans la conversation.`;
}

// ---------- Appel API ----------

class JevError extends Error {
  constructor(message, { status, fatal = false } = {}) {
    super(message);
    this.status = status;
    this.fatal = fatal; // true : inutile de continuer le lot (clé, crédit, requête invalide)
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function retryDelay(attempt, headers) {
  const ms = Number(headers?.get?.('retry-after-ms'));
  if (Number.isFinite(ms) && ms > 0) return Math.min(ms, 60_000);
  const s = Number(headers?.get?.('retry-after'));
  if (Number.isFinite(s) && s > 0) return Math.min(s * 1000, 60_000);
  const base = Math.min(500 * 2 ** attempt, 30_000);
  return base * (1 - Math.random() * 0.25);
}

async function callJev(auth, { state, questions, model }) {
  let last;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let res;
    try {
      res = await fetch(`${auth.base}/v1/systemone`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${auth.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model || auth.model, state, questions }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      last = new JevError(`Réseau : ${err.name === 'TimeoutError' ? 'délai dépassé' : err.message}`);
      await sleep(retryDelay(attempt));
      continue;
    }
    if (res.ok) return res.json();
    const body = (await res.text()).slice(0, 800);
    if (RETRY_STATUSES.has(res.status)) {
      last = new JevError(`HTTP ${res.status} : ${body}`, { status: res.status });
      await sleep(retryDelay(attempt, res.headers));
      continue;
    }
    const hint = {
      401: 'clé refusée',
      402: 'crédit insuffisant sur le compte',
      403: 'accès refusé',
      404: 'modèle ou adresse introuvable',
    }[res.status];
    throw new JevError(`HTTP ${res.status}${hint ? ` (${hint})` : ''} : ${body}`, {
      status: res.status,
      fatal: [400, 401, 402, 403, 404, 413, 415, 422].includes(res.status),
    });
  }
  throw last;
}

// ---------- Lecture et écriture de fichiers ----------

function decodeText(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    // Exports bancaires français : souvent en Windows-1252.
    return new TextDecoder('windows-1252').decode(buf);
  }
}

function detectDelimiter(headerLine) {
  const counts = [';', ',', '\t'].map((d) => [d, headerLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

function parseCsv(text) {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const delimiter = detectDelimiter(firstLine);
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v !== '')) rows.push(row);
  const columns = (rows.shift() || []).map((c) => c.trim());
  const records = rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? ''])));
  return { columns, records, delimiter };
}

async function readRecords(path) {
  const text = decodeText(await readFile(path));
  if (/\.jsonl$/i.test(path)) {
    const records = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
    return { columns: [...new Set(records.flatMap((r) => Object.keys(r)))], records, delimiter: ',' };
  }
  if (/\.json$/i.test(path)) {
    const records = JSON.parse(text);
    if (!Array.isArray(records)) throw new JevError('Le fichier JSON doit contenir un tableau.');
    return { columns: [...new Set(records.flatMap((r) => Object.keys(r)))], records, delimiter: ',' };
  }
  return parseCsv(text);
}

const csvCell = (v, d) => {
  const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.includes(d) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

async function writeCsv(path, columns, rows, delimiter, bom = false) {
  const lines = [columns.map((c) => csvCell(c, delimiter)).join(delimiter)];
  for (const r of rows) lines.push(columns.map((c) => csvCell(r[c], delimiter)).join(delimiter));
  await mkdir(dirname(path), { recursive: true });
  // Écriture atomique. BOM seulement sur demande : utile pour Excel, gênant pour un script.
  await writeFile(`${path}.tmp`, `${bom ? '\uFEFF' : ''}${lines.join('\r\n')}\r\n`, 'utf8');
  await rename(`${path}.tmp`, path);
}

// ---------- Masquage des identifiants ----------

const IBAN_RE = /\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){2,7}(?:[ -]?[A-Z0-9]{1,3})?\b/g;
const CARD_RE = /\b(?:\d[ -]?){13,19}\b/g;
const EMAIL_RE = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g;

function redactText(s) {
  return s.replace(IBAN_RE, '[IBAN]').replace(EMAIL_RE, '[EMAIL]').replace(CARD_RE, '[NUMERO]');
}

function redactDeep(v) {
  if (typeof v === 'string') return redactText(v);
  if (Array.isArray(v)) return v.map(redactDeep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x)]));
  return v;
}

// ---------- Lecture des réponses ----------

function flattenAnswer(id, a) {
  if (!a) return { [id]: '', [`${id}__p`]: '' };
  if (a.type === 'choice') return { [id]: a.choice, [`${id}__p`]: a.probabilities?.[a.choice] ?? '' };
  if (a.type === 'score') return { [id]: a.score, [`${id}__p`]: a.confidence ?? '' };
  if (a.type === 'noul') return { [id]: a.noul, [`${id}__p`]: Math.abs(2 * a.noul - 1) };
  return { [id]: JSON.stringify(a), [`${id}__p`]: a.confidence ?? '' };
}

// « sûreté » d'une réponse, de 0 à 1, comparable au seuil demandé :
// Choice = probabilité de l'option retenue, Score = confidence, Noul = |2p - 1|.
const sureness = (a) => {
  if (!a) return 0;
  if (a.type === 'choice') return a.probabilities?.[a.choice] ?? 0;
  if (a.type === 'noul') return Math.abs(2 * a.noul - 1);
  return a.confidence ?? 0;
};

function stableHash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function shuffleSample(items, n) {
  // Tirage reproductible : même fichier et même taille, même échantillon.
  const keyed = items.map((it, i) => [stableHash(i), it]);
  keyed.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return keyed.slice(0, n).map((k) => k[1]);
}

// ---------- Outils ----------

async function toolStatus({ test = false } = {}) {
  const auth = await resolveAuth();
  const out = {
    version_plugin: VERSION,
    node: process.version,
    cle_trouvee: Boolean(auth),
    emplacement_fichier_cle: KEY_FILE,
  };
  if (!auth) return { ...out, a_faire: missingKeyMessage() };
  Object.assign(out, { route: auth.route, source_cle: auth.source, modele_par_defaut: auth.model });
  if (test) {
    const started = Date.now();
    try {
      const r = await callJev(auth, {
        state: 'Mon abonnement a été débité deux fois.',
        questions: { facturation: { type: 'noul', instructions: 'This message is about billing.' } },
      });
      out.test = { ok: true, ms: Date.now() - started, modele: r.model, reponse: r.answers?.facturation, usage: r.usage };
    } catch (err) {
      out.test = { ok: false, erreur: err.message };
    }
  }
  return out;
}

async function toolEvaluate({ state, questions, model, redact = true }) {
  const withWhen = Object.keys(questions || {}).filter((q) => questions[q]?.when);
  if (withWhen.length) throw new JevError(`when n'est accepté que par jev_run_file (questions : ${withWhen.join(', ')}).`);
  const auth = await resolveAuth();
  if (!auth) throw new JevError(missingKeyMessage());
  const r = await callJev(auth, { state: redact ? redactDeep(state) : state, questions, model });
  return { model: r.model, answers: r.answers, usage: r.usage };
}

function buildState(record, stateColumns) {
  if (stateColumns.length === 1) {
    const v = record[stateColumns[0]] ?? '';
    return typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  return Object.fromEntries(stateColumns.map((c) => [c, record[c] ?? '']));
}

// ---------- Cascade : ordonner les questions selon leurs conditions « when » ----------

function stripWhen(qs) {
  return Object.fromEntries(Object.entries(qs).map(([id, q]) => {
    const { when, ...rest } = q;
    return [id, rest];
  }));
}

function planPasses(questions) {
  const ids = Object.keys(questions);
  const level = {};
  const visit = (id, stack) => {
    if (level[id] !== undefined) return level[id];
    if (stack.includes(id)) throw new JevError(`Boucle dans les conditions when : ${[...stack, id].join(' -> ')}.`);
    const w = questions[id].when;
    if (w === undefined || w === null) return (level[id] = 0);
    if (typeof w !== 'object' || Array.isArray(w) || !Object.keys(w).length) {
      throw new JevError(`when de « ${id} » doit être un objet {question: option ou [options]}.`);
    }
    let l = 0;
    for (const dep of Object.keys(w)) {
      const d = questions[dep];
      if (!d) throw new JevError(`when de « ${id} » cite une question inconnue : ${dep}.`);
      if (d.type !== 'choice') throw new JevError(`when de « ${id} » doit citer une question choice (« ${dep} » est de type ${d.type}).`);
      const allowed = Object.keys(d.criteria || {});
      for (const v of [].concat(w[dep])) {
        if (!allowed.includes(String(v))) {
          throw new JevError(`when de « ${id} » : « ${v} » n'est pas une option de « ${dep} » (${allowed.join(', ')}).`);
        }
      }
      l = Math.max(l, visit(dep, [...stack, id]) + 1);
    }
    return (level[id] = l);
  };
  ids.forEach((id) => visit(id, []));

  // Une passe par couple (niveau, condition) : toutes les questions d'une même branche partent ensemble.
  const groups = new Map();
  for (const id of ids) {
    const w = questions[id].when || null;
    const sig = `${level[id]}|${w ? JSON.stringify(Object.entries(w).sort()) : ''}`;
    if (!groups.has(sig)) groups.set(sig, { level: level[id], where: w, ids: [] });
    groups.get(sig).ids.push(id);
  }
  return [...groups.values()].sort((a, b) => a.level - b.level);
}

async function loadCache(path) {
  const cache = new Map();
  if (!existsSync(path)) return cache;
  for (const line of (await readFile(path, 'utf8')).split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      cache.set(e.key, e.response);
    } catch {
      // Ligne tronquée par une coupure : sera refaite.
    }
  }
  return cache;
}

const normValue = (v) => String(v ?? '').trim().toLowerCase();
const isEmptyState = (s) => (typeof s === 'string' ? !s.trim() : Object.values(s).every((v) => !String(v).trim()));

// ---------- Une passe : mêmes questions sur les lignes retenues ----------

async function runPass(ctx, { columns, records, questions, thresholds, where, sample }) {
  const questionIds = Object.keys(questions);
  const matches = (rec) =>
    !where ||
    Object.entries(where).every(([c, v]) => [].concat(v).map(normValue).includes(normValue(rec[c])));
  const keyOf = (state) => stableHash({ model: ctx.usedModel, questions, state });

  const items = records.map((rec, index) => {
    const raw = buildState(rec, ctx.state_columns);
    const state = ctx.redact ? redactDeep(raw) : raw;
    return { rec, index, state, key: ctx.dedupe ? keyOf(state) : keyOf({ index, state }) };
  });
  let targets = items.filter((it) => matches(it.rec) && !isEmptyState(it.state));
  if (sample > 0) targets = shuffleSample(targets, sample);

  const todo = [];
  const seen = new Set();
  for (const it of targets) {
    if (ctx.cache.has(it.key) || seen.has(it.key)) continue;
    seen.add(it.key);
    todo.push(it);
  }

  let calls = 0;
  let cursor = 0;
  async function worker() {
    while (!ctx.fatal && !ctx.budgetStop) {
      const i = cursor++;
      if (i >= todo.length) return;
      const it = todo[i];
      try {
        const response = await callJev(ctx.auth, { state: it.state, questions, model: ctx.model });
        calls++;
        const tokens = response.usage?.input_tokens ?? 0;
        ctx.inputTokens += tokens;
        // usage.cost n'existe que via OpenRouter ; sinon, estimation au tarif de la doc.
        ctx.spent += response.usage?.cost ?? (tokens * 0.042) / 1e6;
        ctx.cache.set(it.key, response);
        await appendFile(ctx.cachePath, `${JSON.stringify({ key: it.key, response })}\n`);
        if (ctx.spent >= ctx.max_usd) ctx.budgetStop = true;
      } catch (err) {
        if (err.fatal) ctx.fatal = err;
        else ctx.errors.push({ ligne: it.index + 1, erreur: err.message.slice(0, 200) });
      }
    }
  }
  const pool = Math.max(1, Math.min(Number(ctx.concurrency) || 8, 32));
  await Promise.all(Array.from({ length: pool }, worker));
  ctx.calls += calls;

  const targetKeys = new Set(targets.map((t) => t.index));
  const extra = [...questionIds.flatMap((q) => [q, `${q}__p`]), 'a_revoir', 'a_revoir_cause'];
  const outColumns = [...columns, ...extra.filter((c) => !columns.includes(c))];
  let answered = 0;
  const rows = [];
  for (const it of items) {
    if (sample > 0 && !targetKeys.has(it.index)) continue;
    if (!matches(it.rec)) {
      // Hors filtre : la ligne passe telle quelle, avec son statut de revue antérieur s'il existe.
      rows.push({ ...it.rec, a_revoir: it.rec.a_revoir || 'hors filtre' });
      continue;
    }
    const response = ctx.cache.get(it.key);
    const row = { ...it.rec };
    if (response) {
      answered++;
      const causes = String(it.rec.a_revoir_cause || '').split(' ').filter(Boolean);
      const before = it.rec.a_revoir === 'oui';
      for (const q of questionIds) {
        const a = response.answers?.[q];
        Object.assign(row, flattenAnswer(q, a));
        if (q in thresholds && sureness(a) < thresholds[q]) causes.push(q);
      }
      const uniq = [...new Set(causes)];
      row.a_revoir = before || uniq.length ? 'oui' : 'non';
      row.a_revoir_cause = uniq.join(' ');
    } else {
      row.a_revoir = isEmptyState(it.state) ? 'vide' : 'non traite';
    }
    rows.push(row);
  }

  return {
    columns: outColumns,
    records: rows,
    summary: {
      questions: questionIds,
      filtre: where,
      lignes_traitees: answered,
      etats_distincts: new Set(targets.map((t) => t.key)).size,
      appels_payes: calls,
      deja_en_cache: new Set(targets.map((t) => t.key)).size - todo.length,
    },
  };
}

// ---------- Outil : un lot, en une ou plusieurs passes ----------

const INLINE_MAX_ROWS = 2000;

async function toolRunFile(args) {
  const {
    input_path,
    rows: inlineRows,
    output_path,
    state_columns,
    questions,
    model,
    review_below = 0.8,
    sample = 0,
    max_usd = 2,
    concurrency = 8,
    dedupe = true,
    redact = true,
    where = null,
    bom = false,
  } = args;
  const auth = await resolveAuth();
  if (!auth) throw new JevError(missingKeyMessage());
  if (Boolean(input_path) === Boolean(inlineRows)) {
    throw new JevError('Donner soit input_path (un fichier du PC), soit rows (les lignes directement), pas les deux ni aucun.');
  }
  if (input_path && !output_path) throw new JevError('Avec input_path, préciser output_path.');
  if (input_path && resolve(input_path) === resolve(output_path)) {
    throw new JevError('output_path doit être différent de input_path : le fichier source reste intact.');
  }
  if (inlineRows && (!Array.isArray(inlineRows) || inlineRows.some((r) => !r || typeof r !== 'object' || Array.isArray(r)))) {
    throw new JevError('rows doit être un tableau d\'objets, une ligne par objet.');
  }
  if (inlineRows && !output_path && inlineRows.length > INLINE_MAX_ROWS) {
    throw new JevError(`Plus de ${INLINE_MAX_ROWS} lignes : passer par un fichier (input_path et output_path) pour ne pas saturer la conversation.`);
  }

  const { columns, records, delimiter } = input_path
    ? await readRecords(input_path)
    : { columns: [...new Set(inlineRows.flatMap((r) => Object.keys(r)))], records: inlineRows, delimiter: ';' };
  const missing = [...state_columns, ...Object.keys(where || {})].filter((c) => !columns.includes(c));
  if (missing.length) throw new JevError(`Colonnes absentes : ${missing.join(', ')}. Colonnes disponibles : ${columns.join(', ')}.`);

  const questionIds = Object.keys(questions);
  const clash = questionIds.filter((q) => columns.includes(q) || columns.includes(`${q}__p`));
  if (clash.length) {
    throw new JevError(`Ces colonnes existent déjà dans les données : ${clash.join(', ')}. Donner un autre identifiant aux questions.`);
  }

  // Seuil de revue : un nombre pour toutes les questions posées, ou {question: seuil} pour ne surveiller que certaines.
  const thresholds =
    typeof review_below === 'number'
      ? Object.fromEntries(questionIds.map((q) => [q, review_below]))
      : { ...(review_below || {}) };
  const unknown = Object.keys(thresholds).filter((q) => !questionIds.includes(q));
  if (unknown.length) throw new JevError(`review_below cite des questions inconnues : ${unknown.join(', ')}.`);

  const plan = planPasses(questions);
  const cachePath = output_path ? `${output_path}.cache.jsonl` : join(dirname(KEY_FILE), 'cache', 'lignes.jsonl');
  await mkdir(dirname(resolve(cachePath)), { recursive: true });

  const ctx = {
    auth,
    model,
    usedModel: model || auth.model,
    state_columns,
    redact,
    dedupe,
    concurrency,
    max_usd,
    cachePath,
    cache: await loadCache(cachePath),
    spent: 0,
    inputTokens: 0,
    calls: 0,
    errors: [],
    fatal: null,
    budgetStop: false,
  };

  const started = Date.now();
  let current = { columns, records };
  const passes = [];
  for (const [idx, group] of plan.entries()) {
    if (ctx.fatal || ctx.budgetStop) {
      passes.push({ questions: group.ids, filtre: group.where, statut: 'non lancée' });
      continue;
    }
    const passWhere = { ...(where || {}), ...(group.where || {}) };
    const res = await runPass(ctx, {
      columns: current.columns,
      records: current.records,
      questions: stripWhen(Object.fromEntries(group.ids.map((id) => [id, questions[id]]))),
      thresholds: Object.fromEntries(group.ids.filter((id) => id in thresholds).map((id) => [id, thresholds[id]])),
      where: Object.keys(passWhere).length ? passWhere : null,
      sample: idx === 0 ? sample : 0,
    });
    current = res;
    passes.push(res.summary);
  }

  if (output_path) {
    await mkdir(dirname(resolve(output_path)), { recursive: true });
    await writeCsv(output_path, current.columns, current.records, delimiter, bom);
  }

  // Résumé calculé sur le résultat final, toutes passes confondues.
  const finalRows = current.records;
  const flagged = finalRows.filter((r) => r.a_revoir === 'oui');
  const parQuestion = {};
  for (const r of flagged) for (const q of String(r.a_revoir_cause || '').split(' ').filter(Boolean)) parQuestion[q] = (parQuestion[q] || 0) + 1;
  const exemples = [];
  const seenStates = new Set();
  for (const r of flagged) {
    const etat = Object.fromEntries(state_columns.map((c) => [c, r[c]]));
    const k = JSON.stringify(etat);
    if (seenStates.has(k)) continue;
    seenStates.add(k);
    exemples.push({
      etat,
      reponses: Object.fromEntries(questionIds.filter((q) => r[q] !== undefined && r[q] !== '').map((q) => [q, r[q]])),
      cause: r.a_revoir_cause,
    });
    if (exemples.length >= 10) break;
  }
  const repartition = {};
  for (const q of questionIds.filter((id) => questions[id].type === 'choice')) {
    repartition[q] = {};
    for (const r of finalRows) if (r[q] !== undefined && r[q] !== '') repartition[q][r[q]] = (repartition[q][r[q]] || 0) + 1;
  }

  const result = {
    fichier_resultat: output_path || null,
    lignes_fichier: records.length,
    lignes_traitees: passes[0]?.lignes_traitees ?? 0,
    etats_distincts: passes[0]?.etats_distincts ?? 0,
    appels_payes: ctx.calls,
    deja_en_cache: passes.reduce((s, p) => s + (p.deja_en_cache || 0), 0),
    secondes: Math.round((Date.now() - started) / 100) / 10,
    tokens_entree: ctx.inputTokens,
    cout_usd: Number(ctx.spent.toFixed(5)),
    cout_pour_1000_appels_usd: ctx.calls ? Number(((ctx.spent / ctx.calls) * 1000).toFixed(4)) : null,
    modele: ctx.usedModel,
    a_revoir: { lignes: flagged.length, seuils: thresholds, par_question: parQuestion, exemples },
    repartition,
  };
  if (passes.length > 1) result.passes = passes;
  if (ctx.errors.length) result.erreurs = { nombre: ctx.errors.length, exemples: ctx.errors.slice(0, 5) };
  if (ctx.budgetStop) result.arret = `Plafond de ${max_usd} $ atteint. Relancer avec un max_usd plus haut : le cache évite de repayer.`;
  if (ctx.fatal) result.arret = `Lot arrêté : ${ctx.fatal.message}`;
  if (!output_path) {
    // Mode sans fichier : le résultat revient dans la conversation, colonnes d'origine + réponses.
    result.resultats = finalRows;
  }
  return result;
}

async function toolCalibrate({ path, truth_column, answer_column, confidence_column, truth_path, join_column, sure_above = 0.8 }) {
  const { columns, records } = await readRecords(path);
  const answer = answer_column;
  const conf = confidence_column || `${answer}__p`;
  const norm = (s) => String(s ?? '').trim().toLowerCase();

  // Vérité dans le même fichier, ou dans un autre (table de règles existante) reliée par une colonne commune.
  let truthOf = (r) => r[truth_column];
  if (truth_path) {
    if (!join_column) throw new JevError('Avec truth_path, préciser join_column, la colonne commune aux deux fichiers.');
    const t = await readRecords(truth_path);
    const missingT = [join_column, truth_column].filter((c) => !t.columns.includes(c));
    if (missingT.length) throw new JevError(`Colonnes absentes du fichier de vérité : ${missingT.join(', ')}. Colonnes : ${t.columns.join(', ')}.`);
    const table = new Map();
    for (const r of t.records) if (norm(r[truth_column]) !== '') table.set(norm(r[join_column]), r[truth_column]);
    truthOf = (r) => table.get(norm(r[join_column]));
  }
  const required = [answer, conf, ...(truth_path ? [join_column] : [truth_column])];
  const missing = required.filter((c) => !columns.includes(c));
  if (missing.length) throw new JevError(`Colonnes absentes : ${missing.join(', ')}. Colonnes du fichier : ${columns.join(', ')}.`);

  const labelled = records
    .map((r, i) => ({ r, i, truth: norm(truthOf(r)) }))
    .filter(({ r, truth }) => truth !== '' && r[conf] !== '')
    .map(({ r, i, truth }) => ({
      id: join_column ? r[join_column] : `ligne ${i + 2}`,
      ok: truth === norm(r[answer]),
      p: Number(r[conf]),
      truth,
      answer: norm(r[answer]),
    }));
  if (!labelled.length) throw new JevError('Aucune ligne annotée à comparer.');
  const seuils = [0, 0.3, 0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95].map((seuil) => {
    const kept = labelled.filter((x) => x.p >= seuil);
    const good = kept.filter((x) => x.ok).length;
    return {
      seuil,
      couverture: Number((kept.length / labelled.length).toFixed(3)),
      precision: kept.length ? Number((good / kept.length).toFixed(3)) : null,
      lignes: kept.length,
    };
  });
  const confusions = {};
  for (const x of labelled) {
    if (!x.ok) {
      const k = `${x.truth} -> ${x.answer}`;
      confusions[k] = (confusions[k] || 0) + 1;
    }
  }
  const top = Object.entries(confusions).sort((a, b) => b[1] - a[1]).slice(0, 10);
  return {
    lignes_annotees: labelled.length,
    precision_globale: Number((labelled.filter((x) => x.ok).length / labelled.length).toFixed(3)),
    seuils,
    confusions_principales: Object.fromEntries(top),
    // Jev contredit la vérité avec assurance : soit Jev se trompe, soit la règle est fausse. À regarder en premier.
    desaccords_surs: labelled
      .filter((x) => !x.ok && x.p >= sure_above)
      .sort((a, b) => b.p - a.p)
      .slice(0, 20)
      .map(({ id, truth, answer: jev, p }) => ({ id, verite: truth, jev, p })),
  };
}

// ---------- Définition MCP ----------

const QUESTIONS_SCHEMA = {
  type: 'object',
  description:
    'Questions nommées. Chacune : {type:"choice", instructions, criteria:{option:description}} ou {type:"score", instructions, criteria:[niveaux du plus bas au plus haut, 2 à 10]} ou {type:"noul", instructions, criteria?:{true,false}}. Rédiger en anglais pour la meilleure précision. jev_run_file seulement : ajouter when:{question_choice: option ou [options]} pour ne poser une question que sur les lignes où une autre a donné cette réponse (cascade famille puis détail, en un seul appel).',
  additionalProperties: { type: 'object' },
};

const TOOLS = [
  {
    name: 'jev_status',
    description: 'Vérifie que Jev est prêt : clé trouvée, route, modèle par défaut. Avec test=true, fait un vrai appel à coût négligeable. Ne renvoie jamais la clé.',
    inputSchema: { type: 'object', properties: { test: { type: 'boolean', description: 'Faire un vrai appel de test.' } } },
    handler: toolStatus,
  },
  {
    name: 'jev_evaluate',
    description: 'Une décision Jev sur un seul état (texte ou objet JSON), avec une ou plusieurs questions. Pour plusieurs éléments, utiliser jev_run_file : chaque appel à cet outil passe par le contexte de la conversation.',
    inputSchema: {
      type: 'object',
      required: ['state', 'questions'],
      properties: {
        state: { description: 'Contenu à évaluer : chaîne, objet ou tableau.' },
        questions: QUESTIONS_SCHEMA,
        model: { type: 'string', description: 'Facultatif. Laisser vide pour le modèle figé par défaut.' },
        redact: { type: 'boolean', description: 'Masquer IBAN, numéros longs et e-mails avant envoi. Vrai par défaut.' },
      },
    },
    handler: toolEvaluate,
  },
  {
    name: 'jev_run_file',
    description:
      "Pose des questions Jev à toutes les lignes d'un lot. Deux entrées : un fichier du PC (input_path + output_path : les données ne passent pas par la conversation, seul un résumé revient), ou les lignes directement (rows, sans output_path : jusqu'à 2000 lignes, résultat renvoyé dans la réponse, aucun fichier à déplacer). " +
      "Hiérarchie : ne pas faire un Choice à 40 options ; poser la famille, puis des questions de détail avec when:{famille:'x'} : l'outil enchaîne les passes tout seul et ne pose chaque détail que sur les lignes concernées. " +
      "Revue : une ligne n'est marquée à revoir que par les questions réellement posées sur elle ; colonne a_revoir_cause = questions en cause ; review_below en objet pour ne surveiller que certaines questions. " +
      "Libellés identiques payés une fois, reprise sans repayer, plafond de coût, CSV sans BOM. Commencer par sample=50.",
    inputSchema: {
      type: 'object',
      required: ['state_columns', 'questions'],
      properties: {
        input_path: { type: 'string', description: 'Fichier source (CSV, JSON, JSONL), chemin absolu sur le PC. Jamais modifié. Exclut rows.' },
        rows: {
          type: 'array',
          items: { type: 'object' },
          description: "Les lignes directement, une par objet (ex. {id, libelle}). Évite l'aller-retour de fichiers pour un lot déjà dans la conversation. Exclut input_path.",
        },
        output_path: { type: 'string', description: 'CSV de résultat, chemin absolu sur le PC. Obligatoire avec input_path. Facultatif avec rows : sans lui, le résultat revient dans la réponse.' },
        state_columns: { type: 'array', items: { type: 'string' }, description: 'Seules ces colonnes sont envoyées à Jev. En mettre le moins possible.' },
        questions: QUESTIONS_SCHEMA,
        model: { type: 'string', description: 'Facultatif. Laisser vide pour le modèle figé par défaut.' },
        review_below: {
          description:
            'Sous ce niveau de sûreté, la ligne est marquée à revoir. Un nombre s\'applique à toutes les questions (défaut 0.8). Un objet {question: seuil} ne surveille que les questions citées : les autres sont informatives.',
          anyOf: [{ type: 'number' }, { type: 'object', additionalProperties: { type: 'number' } }],
        },
        where: {
          type: 'object',
          description:
            'Ne traiter que les lignes où chaque colonne citée vaut l\'une des valeurs données, par exemple {"famille": ["alimentation"]}. Sert à la 2e passe d\'une cascade, sur le résultat de la 1re. Les autres lignes sont recopiées telles quelles.',
          additionalProperties: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
        },
        bom: { type: 'boolean', description: 'Ajouter un BOM en tête du CSV, pour qu\'Excel lise les accents. Faux par défaut.' },
        sample: { type: 'integer', description: "Ne traiter qu'un échantillon de N lignes. 0 = tout le fichier." },
        max_usd: { type: 'number', description: 'Plafond de coût du lancement. Défaut 2.' },
        concurrency: { type: 'integer', description: 'Appels simultanés. Défaut 8, maximum 32.' },
        dedupe: { type: 'boolean', description: 'Ne payer qu’une fois les états identiques. Vrai par défaut.' },
        redact: { type: 'boolean', description: 'Masquer IBAN, numéros longs et e-mails avant envoi. Vrai par défaut.' },
      },
    },
    handler: toolRunFile,
  },
  {
    name: 'jev_calibrate',
    description:
      "Compare un résultat de jev_run_file à des réponses connues et donne précision et couverture par seuil, les confusions fréquentes, et les désaccords où Jev est sûr de lui (erreurs possibles des règles existantes). La vérité peut venir d'un autre fichier, comme une table de règles déjà tenue, sans rien annoter à la main. N'appelle pas Jev, ne coûte rien.",
    inputSchema: {
      type: 'object',
      required: ['path', 'truth_column', 'answer_column'],
      properties: {
        path: { type: 'string', description: 'CSV de résultat de jev_run_file.' },
        truth_column: { type: 'string', description: 'Colonne qui contient la bonne réponse, dans path ou dans truth_path.' },
        truth_path: { type: 'string', description: 'Facultatif. Fichier séparé qui contient la vérité, par exemple la table commerçant → catégorie déjà tenue.' },
        join_column: { type: 'string', description: 'Avec truth_path : colonne commune aux deux fichiers (comparée sans casse ni espaces autour).' },
        sure_above: { type: 'number', description: 'Sûreté à partir de laquelle un désaccord est listé. Défaut 0.8.' },
        answer_column: { type: 'string', description: 'Colonne de réponse Jev, soit le nom de la question.' },
        confidence_column: { type: 'string', description: 'Facultatif. Par défaut, <answer_column>__p.' },
      },
    },
    handler: toolCalibrate,
  },
];

// ---------- Boucle JSON-RPC sur stdin/stdout ----------

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const replyError = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notification
  if (method === 'initialize') {
    return reply(id, {
      protocolVersion: params?.protocolVersion || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'jev', version: VERSION },
      instructions: 'Décisions typées Jev (Choice, Score, Noul) sur du texte. Lire la skill jev du plugin avant le premier usage.',
    });
  }
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') {
    return reply(id, { tools: TOOLS.map(({ handler, ...t }) => t) });
  }
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params?.name);
    if (!tool) return replyError(id, -32602, `Outil inconnu : ${params?.name}`);
    try {
      const result = await tool.handler(params.arguments || {});
      return reply(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 1) }] });
    } catch (err) {
      return reply(id, { isError: true, content: [{ type: 'text', text: err.message }] });
    }
  }
  return replyError(id, -32601, `Méthode inconnue : ${method}`);
}

const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return replyError(null, -32700, 'JSON invalide');
  }
  handle(msg).catch((err) => replyError(msg.id ?? null, -32603, err.message));
});
