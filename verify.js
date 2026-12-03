#!/usr/bin/env node
'use strict';

/**
 * verify.js - Red de seguridad para cambios en el proyecto.
 *
 * Comprueba antes de considerar terminado un cambio:
 *   1) Sintaxis:  node --check sobre todos los .js de public/js/ (recursivo).
 *   2) Globales:  nombres globales declarados en mas de un archivo. Un
 *                 const/let/class repetido entre archivos es un SyntaxError en
 *                 runtime (error); function/var/window repetidos solo se avisan.
 *   3) Assets:    cada src/href local de index.html existe en disco, y todo
 *                 .js/.css de public/ esta referenciado (salvo ALLOW_UNLOADED).
 *   4) Modulos:   claves repetidas en ModuleRegistry.register y desajustes
 *                 entre registro, AccessControl.modules y data-module del nav.
 *   5) Bump:      si se edito un public/js/*.js o public/css/*.css, el ?v=N
 *                 correspondiente en public/index.html debe subir. Detecta
 *                 archivos nuevos sin trackear y usa ?v=1 si no tenia.
 *
 * Uso:
 *   node verify.js             -> errores hacen fallar (exit 1)
 *   node verify.js --strict    -> los avisos tambien hacen fallar
 *   node verify.js --base REF  -> el bump se compara contra REF (p. ej. HEAD~1
 *                                 o origin/main) para cubrir cambios ya
 *                                 commiteados sin bump.
 *
 * Solo usa modulos nativos de Node (fs, path, child_process). Sin dependencias.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname);
const PUBLIC = path.join(ROOT, 'public');
const JS_DIR = path.join(PUBLIC, 'js');
const CSS_DIR = path.join(PUBLIC, 'css');
const IDX = path.join(PUBLIC, 'index.html');
const ACCESS = path.join(PUBLIC, 'js', 'access.js');
const ALLOW_UNLOADED = ['js/signature-pad.js'];

const STRICT = process.argv.includes('--strict');
const baseIdx = process.argv.indexOf('--base');
const BASE = baseIdx > -1 ? process.argv[baseIdx + 1] : null;

let errors = [];
let warnings = [];
let infos = [];

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

function listJs(dir, out) {
  out = out || [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    errors.push('No se pudo leer el directorio: ' + rel(dir) + ' (' + e.message + ')');
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listJs(full, out);
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

function listCss() {
  let entries;
  try {
    entries = fs.readdirSync(CSS_DIR, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter((e) => e.isFile() && e.name.endsWith('.css')).map((e) => path.join(CSS_DIR, e.name));
}

function gitOut(args) {
  return execFileSync('git', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).toString();
}

// 1) Sintaxis
function syntaxCheck(files) {
  for (const f of files) {
    try {
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe', windowsHide: true });
    } catch (e) {
      const stderr = (e.stderr || '').toString();
      const firstLine = stderr.split('\n').find(Boolean) || e.message;
      errors.push('Sintaxis  ' + rel(f) + ' -> ' + firstLine.trim());
    }
  }
}

function syntaxCheckFunctions() {
  const f = path.join(ROOT, 'functions', 'index.js');
  if (!fs.existsSync(f)) return;
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe', windowsHide: true });
  } catch (e) {
    const stderr = (e.stderr || '').toString();
    const firstLine = stderr.split('\n').find(Boolean) || e.message;
    errors.push('Sintaxis  functions/index.js -> ' + firstLine.trim());
  }
}

// 2) Globales duplicados entre archivos
const RE_FN = /(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/y;
const RE_LEX = /(?:const|let|class)\s+([A-Za-z_$][\w$]*)/y;
const RE_VAR = /var\s+([A-Za-z_$][\w$]*)/y;
const RE_WIN = /window\.([A-Za-z_$][\w$]*)\s*=(?!=)/y;
const RE_WORD = /[A-Za-z_$][\w$]*/y;
const RE_NUM = /[\w.]+/y;
const RE_REGEX_PRE = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'case', 'do', 'else', 'yield', 'await', 'throw']);

function readRegex(src, i) {
  let inClass = false;
  for (let j = i + 1; j < src.length; j++) {
    const c = src[j];
    if (c === '\\') { j++; continue; }
    if (c === '\n') return null;
    if (inClass) {
      if (c === ']') inClass = false;
      continue;
    }
    if (c === '[') { inClass = true; continue; }
    if (c === '/') {
      j++;
      while (/[A-Za-z]/.test(src[j] || '')) j++;
      return j - 1;
    }
  }
  return null;
}

function topLevelNames(src) {
  const out = [];
  const braces = [];
  let depth = 0;
  let mode = 'code';
  let bol = true;
  let col0 = true;
  let regexOk = true;

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];

    if (mode === 'line') {
      if (c === '\n') { mode = 'code'; bol = true; col0 = true; }
      continue;
    }
    if (mode === 'block') {
      if (c === '*' && n === '/') { mode = 'code'; i++; continue; }
      if (c === '\n') { bol = true; col0 = true; }
      continue;
    }
    if (mode !== 'code') {
      if (c === '\\') {
        i++;
        if (src[i] === '\n') { bol = true; col0 = true; }
        continue;
      }
      if (c === '\n') { bol = true; col0 = true; continue; }
      if (mode === 'tpl' && c === '$' && n === '{') {
        braces.push('interp');
        depth++;
        mode = 'code';
        i++;
        bol = false; col0 = false; regexOk = true;
        continue;
      }
      if ((mode === 'sq' && c === "'") || (mode === 'dq' && c === '"') || (mode === 'tpl' && c === '`')) {
        mode = 'code';
      }
      bol = false; col0 = false; regexOk = false;
      continue;
    }

    if (c === '\n') { bol = true; col0 = true; continue; }
    if (c === '/' && n === '/') { mode = 'line'; i++; continue; }
    if (c === '/' && n === '*') { mode = 'block'; i++; continue; }
    if (c === "'" || c === '"' || c === '`') {
      mode = c === '`' ? 'tpl' : c === "'" ? 'sq' : 'dq';
      bol = false; col0 = false; regexOk = false;
      continue;
    }
    if (c === '/') {
      if (regexOk) {
        const end = readRegex(src, i);
        if (end === null) return null;
        i = end;
      }
      bol = false; col0 = false; regexOk = true;
      continue;
    }
    if (c === '{') { depth++; braces.push('b'); bol = false; col0 = false; regexOk = true; continue; }
    if (c === '}') {
      depth--;
      if (braces.pop() === 'interp') mode = 'tpl';
      bol = false; col0 = false; regexOk = true;
      continue;
    }

    if (depth === 0 && (col0 || bol)) {
      let m;
      if (col0 && (m = tryRe(RE_FN, src, i))) {
        out.push({ name: m[1], kind: 'fn' });
        i += m[0].length - 1; bol = false; col0 = false; regexOk = false; continue;
      }
      if (col0 && (m = tryRe(RE_WIN, src, i))) {
        out.push({ name: m[1], kind: 'win' });
        i += m[0].length - 1; bol = false; col0 = false; regexOk = true; continue;
      }
      if ((m = tryRe(RE_LEX, src, i))) {
        out.push({ name: m[1], kind: 'lex' });
        i += m[0].length - 1; bol = false; col0 = false; regexOk = false; continue;
      }
      if ((m = tryRe(RE_VAR, src, i))) {
        out.push({ name: m[1], kind: 'var' });
        i += m[0].length - 1; bol = false; col0 = false; regexOk = false; continue;
      }
    }

    if (/[A-Za-z_$]/.test(c)) {
      const m = tryRe(RE_WORD, src, i);
      i += m[0].length - 1;
      bol = false; col0 = false; regexOk = RE_REGEX_PRE.has(m[0]);
      continue;
    }
    if (/[0-9]/.test(c)) {
      const m = tryRe(RE_NUM, src, i);
      i += m[0].length - 1;
      bol = false; col0 = false; regexOk = false;
      continue;
    }
    if (c === ')' || c === ']') { bol = false; col0 = false; regexOk = false; continue; }
    if (c === '+' && n === '+' || c === '-' && n === '-') { i++; bol = false; col0 = false; regexOk = false; continue; }
    if (c !== ' ' && c !== '\t' && c !== '\r') {
      bol = false;
      regexOk = true;
    }
    col0 = false;
  }

  if (depth !== 0 || (mode !== 'code' && mode !== 'line')) return null;
  return out;
}

function tryRe(re, src, i) {
  re.lastIndex = i;
  const m = re.exec(src);
  return m && m.index === i ? m : null;
}

const KIND_LABEL = { lex: 'const/let/class', fn: 'function', var: 'var', win: 'window.x =' };

function dupGlobals(files) {
  const map = new Map();
  const rank = { win: 0, var: 1, fn: 2, lex: 3 };

  for (const f of files) {
    let src;
    try {
      src = fs.readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    const names = topLevelNames(src);
    if (!names) {
      infos.push('Globales ' + rel(f) + ': no se pudo analizar (llaves/comillas sin balance); colisiones de ese archivo no verificadas.');
      continue;
    }
    for (const { name, kind } of names) {
      if (!map.has(name)) map.set(name, new Map());
      const perFile = map.get(name);
      const prev = perFile.get(rel(f));
      if (!prev || rank[kind] > rank[prev]) perFile.set(rel(f), kind);
    }
  }

  for (const [name, perFile] of map) {
    if (perFile.size < 2) continue;
    const entries = [...perFile.entries()];
    const where = entries.map(([f, k]) => f + ' (' + KIND_LABEL[k] + ')').join(', ');
    const binding = entries.filter(([, k]) => k !== 'win');
    if (binding.length > 1 && binding.some(([, k]) => k === 'lex')) {
      errors.push('Colision  "' + name + '" con const/let/class en varios archivos: SyntaxError en runtime -> ' + where);
    } else {
      warnings.push('Global repetido "' + name + '" en: ' + where);
    }
  }
}

// 3) Assets de index.html vs disco
function assetCheck() {
  let html;
  try {
    html = fs.readFileSync(IDX, 'utf8');
  } catch {
    errors.push('No se encontro ' + rel(IDX));
    return;
  }

  const refJs = new Set();
  const refCss = new Set();
  const re = /(?:src|href)="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    const raw = m[1];
    if (/^(?:[a-z]+:|\/\/|#)/i.test(raw)) continue;
    const file = raw.split(/[?#]/)[0];
    if (!/\.(js|css|png|jpe?g|svg|ico|webp|gif|woff2?|ttf|eot|map)$/i.test(file)) continue;
    const norm = file.replace(/^\.\//, '').replace(/^\//, '');
    if (!fs.existsSync(path.join(PUBLIC, norm))) {
      errors.push('Asset  index.html referencia ' + norm + ' pero no existe en public/.');
      continue;
    }
    if (norm.endsWith('.js')) refJs.add(norm);
    if (norm.endsWith('.css')) refCss.add(norm);
  }

  for (const f of listJs(JS_DIR)) {
    const norm = rel(f).replace(/^public\//, '');
    if (!refJs.has(norm) && !ALLOW_UNLOADED.includes(norm)) {
      warnings.push('Asset  ' + norm + ' no se carga en index.html.');
    }
  }
  for (const f of listCss()) {
    const norm = rel(f).replace(/^public\//, '');
    if (!refCss.has(norm)) warnings.push('Asset  ' + norm + ' no se carga en index.html.');
  }
}

// 4) Claves de modulos
function moduleCheck(jsFiles) {
  const reg = new Map();
  const reReg = /ModuleRegistry\.register\(\s*\{\s*key:\s*['"]([\w-]+)['"]/g;

  for (const f of jsFiles) {
    let src;
    try {
      src = fs.readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    let m;
    while ((m = reReg.exec(src))) {
      if (!reg.has(m[1])) reg.set(m[1], []);
      reg.get(m[1]).push(rel(f));
    }
  }
  for (const [key, files] of reg) {
    if (files.length > 1) {
      errors.push('Modulo  key "' + key + '" registrado en ' + files.length + ' archivos: ' + files.join(', '));
    }
  }

  const accessKeys = new Set();
  try {
    const src = fs.readFileSync(ACCESS, 'utf8');
    const block = /modules:\s*\[([\s\S]*?)\]/.exec(src);
    if (block) {
      const reK = /\{\s*key:\s*['"]([\w-]+)['"]/g;
      let m;
      while ((m = reK.exec(block[1]))) accessKeys.add(m[1]);
    }
  } catch {}

  const navKeys = new Set();
  try {
    const html = fs.readFileSync(IDX, 'utf8');
    const reNav = /data-module="([\w-]+)"/g;
    let m;
    while ((m = reNav.exec(html))) navKeys.add(m[1]);
  } catch {}

  const regKeys = new Set(reg.keys());
  const diff = (a, b, msg) => {
    for (const k of [...a].sort()) if (!b.has(k)) warnings.push('Modulo  "' + k + '" ' + msg);
  };
  diff(regKeys, accessKeys, 'registrado pero ausente en AccessControl.modules (quedaria oculto).');
  diff(accessKeys, regKeys, 'en AccessControl.modules pero sin ModuleRegistry.register.');
  diff(navKeys, regKeys, 'en el nav (data-module) pero sin ModuleRegistry.register (App.loadModule fallaria).');
  diff(regKeys, navKeys, 'registrado pero sin data-module en el nav (inaccesible desde la navegacion).');
}

// 5) Bump de version en index.html
function bumpCheck() {
  const range = BASE || 'HEAD';
  let changed;
  try {
    changed = gitOut(['diff', '--name-only', range]).trim().split('\n').filter(Boolean);
    changed = changed.concat(gitOut(['ls-files', '--others', '--exclude-standard']).trim().split('\n').filter(Boolean));
  } catch {
    warnings.push('No se pudo correr git (¿no es un repo?). Chequeo de bump omitido.');
    return;
  }
  changed = [...new Set(changed.map((p) => p.replace(/\\/g, '/')))];

  const targets = changed.filter(
    (p) => (p.startsWith('public/js/') && p.endsWith('.js')) || (p.startsWith('public/css/') && p.endsWith('.css'))
  );
  if (!targets.length) {
    if (!BASE) {
      infos.push('Bump: sin cambios sin commitear en public/js ni public/css. Usa --base <ref> para verificar cambios ya commiteados.');
    }
    return;
  }
  if (!fs.existsSync(IDX)) return;

  let baseHtml = '';
  try {
    baseHtml = gitOut(['show', range + ':public/index.html']);
  } catch {
    warnings.push('No se pudo leer public/index.html desde ' + range + '; se asume ?v=0.');
  }

  const versions = (html) => {
    const v = new Map();
    const re = /(?:src|href)="([^"]+\.(?:js|css))\?v=(\d+)"/g;
    let m;
    while ((m = re.exec(html))) v.set(m[1], parseInt(m[2], 10));
    return v;
  };

  const curV = versions(fs.readFileSync(IDX, 'utf8'));
  const baseV = versions(baseHtml);

  for (const f of targets) {
    if (!fs.existsSync(path.join(ROOT, f))) continue;
    const key = f.replace(/^public\//, '');
    if (!curV.has(key)) {
      errors.push('Bump  ' + key + ' modificado pero sin ?v= en index.html. Agrégale ?v=1.');
      continue;
    }
    const before = baseV.get(key) || 0;
    const after = curV.get(key);
    if (after <= before) {
      errors.push(
        'Bump  ' + key + ' modificado pero ?v= sigue en ' + after + ' (' + range + ': ' + before + '). Subir el numero en index.html.'
      );
    }
  }
}

// 6) Observaciones de entrega del cliente (no romper)
function clientObservationGuard() {
  let crud;
  let clientes;
  let utils;
  try {
    crud = fs.readFileSync(path.join(JS_DIR, 'interlogic', 'crud.js'), 'utf8');
    clientes = fs.readFileSync(path.join(JS_DIR, 'clientes.js'), 'utf8');
    utils = fs.readFileSync(path.join(JS_DIR, 'utils.js'), 'utf8');
  } catch {
    errors.push('Observaciones  no se pudieron leer crud.js, clientes.js o utils.js.');
    return;
  }

  const mustInclude = (src, needle, label) => {
    if (!src.includes(needle)) errors.push('Observaciones  falta ' + label + ' (' + needle + ').');
  };
  mustInclude(crud, 'id="il-cliente-observacion"', 'el bloque de escritorio #il-cliente-observacion');
  mustInclude(crud, 'id="mf-cliente-observacion"', 'el bloque movil #mf-cliente-observacion');
  mustInclude(crud, "_showClientObservation('il-cliente-observacion'", 'la llamada de escritorio a _showClientObservation');
  mustInclude(crud, "_showClientObservation('mf-cliente-observacion'", 'la llamada movil a _showClientObservation');
  mustInclude(crud, 'Clientes.findByName', 'el uso de Clientes.findByName en Interlogic');
  mustInclude(crud, 'Clientes.findById', 'el uso de Clientes.findById en Interlogic');
  mustInclude(crud, 'data.clienteId', 'el guardado de clienteId en Interlogic');
  mustInclude(clientes, 'findByName(name)', 'Clientes.findByName');
  mustInclude(clientes, 'findById(id)', 'Clientes.findById');
  mustInclude(clientes, 'observacionEntrega', 'el campo observacionEntrega en Clientes');
  mustInclude(utils, 'function pickBestClientByName', 'pickBestClientByName en utils.js');

  let ctx;
  try {
    ctx = vm.createContext({
      window: { addEventListener: () => {}, _libPromises: {}, CDN_LIBS: {}, innerWidth: 1200 },
      document: {
        createElement: () => ({}),
        head: { appendChild: () => {} },
        body: {},
        getElementById: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {},
        removeEventListener: () => {}
      },
      history: { state: null, pushState: () => {}, back: () => {} },
      MutationObserver: function MutationObserverStub() {
        this.observe = () => {};
        this.disconnect = () => {};
      },
      console,
      setTimeout,
      clearTimeout
    });
    vm.runInContext(utils, ctx);
  } catch (e) {
    errors.push('Observaciones  no se pudo cargar utils.js para el test de matching: ' + (e.message || e));
    return;
  }
  if (typeof ctx.pickBestClientByName !== 'function') {
    errors.push('Observaciones  pickBestClientByName no quedo como funcion global.');
    return;
  }

  const fixtures = [
    { id: 'f1', nombre: 'Ferreteria La Union' },
    { id: 'f2', nombre: 'Maria' },
    { id: 'f3', nombre: 'Maria Jose' }
  ];
  const cases = [
    ['Ferreteria La Union', 'f1'],
    ['FERRETERIA LA UNION', 'f1'],
    ['Ferreteria La Union, San Salvador', 'f1'],
    ['Ferreteria La Union S.A. de C.V.', 'f1'],
    ['Maria Jose X', 'f3'],
    ['Maria Jose', 'f3'],
    ['Maria', 'f2'],
    ['Cliente Que No Existe', null]
  ];
  for (const [input, expected] of cases) {
    const picked = ctx.pickBestClientByName(input, fixtures, c => c.nombre);
    const id = picked ? picked.id : null;
    if (id !== expected) {
      errors.push('Observaciones  match de cliente incorrecto: "' + input + '" -> ' + (id || 'null') + ' (esperado ' + (expected || 'null') + ').');
    }
  }
}

// --- ejecucion ---
const jsFiles = listJs(JS_DIR);
syntaxCheck(jsFiles);
syntaxCheckFunctions();
dupGlobals(jsFiles);
assetCheck();
moduleCheck(jsFiles);
clientObservationGuard();
bumpCheck();

console.log('\nverify.js  revision de ' + jsFiles.length + ' archivos JS en public/js/\n');

if (infos.length) {
  console.log('INFO:');
  infos.forEach((i) => console.log('  [info] ' + i));
  console.log('');
}
if (warnings.length) {
  console.log('AVISOS:');
  warnings.forEach((w) => console.log('  [warn] ' + w));
  console.log('');
}
if (errors.length) {
  console.log('ERRORES:');
  errors.forEach((e) => console.log('  [ERR ] ' + e));
  console.log('\nFallo: ' + errors.length + ' error(es). Corrige antes de entregar.');
  process.exit(1);
}
if (STRICT && warnings.length) {
  console.log('Fallo en --strict: ' + warnings.length + ' aviso(s) tratados como error.');
  process.exit(1);
}
console.log('OK: sin errores.');
process.exit(0);
