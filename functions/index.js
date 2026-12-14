const crypto = require('node:crypto');
const admin = require('firebase-admin');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue, getFirestore, Timestamp } = require('firebase-admin/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');

admin.initializeApp();

const auth = getAuth();
const db = getFirestore();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;

function hash(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

function hashPasswordScrypt(password, salt) {
  const useSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, useSalt, SCRYPT_KEYLEN, SCRYPT_PARAMS).toString('hex');
  return { passwordHash: `scrypt$${useSalt}$${derived}`, salt: useSalt };
}

function verifyPasswordScrypt(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const derived = crypto.scryptSync(password, parts[1], SCRYPT_KEYLEN, SCRYPT_PARAMS).toString('hex');
  return safeEqual(derived, parts[2]);
}

function legacyHash(value) {
  let result = 0;
  for (let i = 0; i < value.length; i++) {
    result = ((result << 5) - result) + value.charCodeAt(i);
    result |= 0;
  }
  return `legacy_${Math.abs(result).toString(36)}`;
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const ALLOWED_MODULES = ['dashboard', 'interlogic', 'entregas', 'tarimas', 'ivette', 'problemas', 'clientes', 'flota', 'deliveries', 'kpi', 'asistencia', 'settings', 'users'];
const ALLOWED_ENTREGAS = ['DALSE', 'INTERLOGISTIC', 'XPRESS', 'INCEDE'];

function sanitizePrivileges(input) {
  const privileges = {};
  if (Array.isArray(input?.modules)) {
    privileges.modules = Array.from(new Set(input.modules.filter(key => ALLOWED_MODULES.includes(key))));
  }
  if (Array.isArray(input?.entregaScope)) {
    privileges.entregaScope = Array.from(new Set(input.entregaScope
      .map(value => String(value).toUpperCase().trim())
      .filter(value => ALLOWED_ENTREGAS.includes(value))));
  }
  if (typeof input?.readOnly === 'boolean') {
    privileges.readOnly = input.readOnly;
  }
  if (typeof input?.manageMetas === 'boolean') {
    privileges.manageMetas = input.manageMetas;
  }
  if (typeof input?.exportData === 'boolean') {
    privileges.exportData = input.exportData;
  }
  return privileges;
}

function sanitizePreferences(input) {
  const preferences = {};
  const theme = String(input?.theme || '');
  if (['light', 'dark', 'auto'].includes(theme)) preferences.theme = theme;
  return preferences;
}

async function checkRateLimit(username, ip) {
  const key = hash(`${username}:${ip || 'unknown'}`);
  const ref = db.collection('login_attempt_limits').doc(key);
  const now = Date.now();

  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.exists ? snapshot.data() : {};
    const startedAt = data.startedAt?.toMillis?.() || 0;

    if (startedAt && now - startedAt < WINDOW_MS && data.attempts >= MAX_ATTEMPTS) {
      throw new HttpsError('resource-exhausted', 'Demasiados intentos. Intenta más tarde.');
    }

    transaction.set(ref, {
      startedAt: startedAt && now - startedAt < WINDOW_MS
        ? data.startedAt
        : Timestamp.fromMillis(now),
      attempts: startedAt && now - startedAt < WINDOW_MS ? (data.attempts || 0) + 1 : 1
    });
  });

  return ref;
}

exports.authenticateUsername = onCall({ maxInstances: 20 }, async request => {
  const username = String(request.data?.username || '').trim().toLowerCase();
  const password = String(request.data?.password || '');

  if (!/^[a-z0-9._@-]{1,64}$/.test(username) || !password || password.length > 256) {
    throw new HttpsError('unauthenticated', 'Usuario o contraseña incorrectos.');
  }

  const attemptRef = await checkRateLimit(username, request.rawRequest?.ip);

  const registryRef = db.collection('user_registry').doc(username);
  const registrySnapshot = await registryRef.get();
  if (!registrySnapshot.exists) {
    throw new HttpsError('unauthenticated', 'Usuario o contraseña incorrectos.');
  }

  const registry = registrySnapshot.data();
  if (registry.active === false) {
    throw new HttpsError('unauthenticated', 'Usuario o contraseña incorrectos.');
  }

  const passwordHash = hash(password);
  const storedHash = String(registry.passwordHash || '');
  const legacyPasswordHash = storedHash.startsWith('legacy_');
  const scryptPasswordHash = storedHash.startsWith('scrypt$');
  const valid = registry.passwordHash
    ? (legacyPasswordHash
      ? safeEqual(storedHash, legacyHash(password))
      : scryptPasswordHash
        ? verifyPasswordScrypt(password, storedHash)
        : safeEqual(storedHash, passwordHash))
    : safeEqual(registry.password, password);

  if (!valid) {
    throw new HttpsError('unauthenticated', 'Usuario o contraseña incorrectos.');
  }

  await attemptRef.delete();

  if (!registry.passwordHash || legacyPasswordHash || !scryptPasswordHash) {
    const upgraded = hashPasswordScrypt(password);
    await registryRef.update({
      passwordHash: upgraded.passwordHash,
      salt: upgraded.salt,
      password: FieldValue.delete()
    });
  }

  const email = String(registry.internalEmail || (username.includes('@') ? username : `${username}@dalse.local`)).trim().toLowerCase();
  const displayName = String(registry.displayName || username).slice(0, 120);
  const matchingUsers = await db.collection('users').where('email', '==', email).get();
  const existingUserData = matchingUsers.docs.map(doc => doc.data());

  const existingProfile = existingUserData.find(data => Boolean(data.uid)) || existingUserData[0];
  if (existingProfile?.active === false) {
    throw new HttpsError('unauthenticated', 'Usuario o contraseña incorrectos.');
  }
  const storedRole = existingProfile?.role || registry.role;
  const role = ['admin', 'editor', 'user'].includes(String(storedRole).toLowerCase())
    ? String(storedRole).toLowerCase()
    : 'user';

  let authUser;
  try {
    authUser = await auth.getUserByEmail(email);
    if (authUser.disabled) {
      throw new HttpsError('unauthenticated', 'Usuario o contraseña incorrectos.');
    }
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    if (error.code !== 'auth/user-not-found') throw error;
    try {
      authUser = await auth.createUser({ email, password, displayName, disabled: false });
    } catch (createError) {
      if (createError.code !== 'auth/email-already-exists') throw createError;
      authUser = await auth.getUserByEmail(email);
    }
  }

  const userRef = db.collection('users').doc(authUser.uid);
  await userRef.set({
    uid: authUser.uid,
    email,
    username,
    displayName,
    role,
    active: existingProfile?.active ?? true,
    ...(existingProfile?.privileges || registry.privileges ? { privileges: existingProfile?.privileges || registry.privileges } : {}),
    ...(existingProfile?.preferences || registry.preferences ? { preferences: existingProfile?.preferences || registry.preferences } : {}),
    ...(existingProfile?.createdAt ? { createdAt: existingProfile.createdAt } : {})
  }, { merge: true });

  for (const userDoc of matchingUsers.docs) {
    if (userDoc.id !== authUser.uid) await userDoc.ref.delete();
  }

  if (role === 'admin') {
    await db.collection('config').doc('system').set({
      hasAdmin: true,
      adminSetAt: FieldValue.serverTimestamp()
    }, { merge: true });
  }

  let customToken;
  try {
    customToken = await auth.createCustomToken(authUser.uid);
  } catch (tokenError) {
    throw new HttpsError('internal', 'No se pudo generar la sesión. Verifica que Auth esté habilitado en Firebase. Detalle: ' + (tokenError.message || tokenError.code));
  }

  return { customToken };
});

exports.deleteManagedUser = onCall({ maxInstances: 10 }, async request => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
  }

  const adminProfile = await db.collection('users').doc(request.auth.uid).get();
  if (!adminProfile.exists) {
    throw new HttpsError('permission-denied', 'Solo un administrador puede eliminar usuarios.');
  }
  const adminData = adminProfile.data();
  if (String(adminData.role || '').toLowerCase() !== 'admin' || adminData.active === false) {
    throw new HttpsError('permission-denied', 'Solo un administrador puede eliminar usuarios.');
  }

  const targetUid = String(request.data?.uid || '');
  if (!targetUid) {
    throw new HttpsError('invalid-argument', 'Falta el uid del usuario.');
  }
  if (targetUid === request.auth.uid) {
    throw new HttpsError('invalid-argument', 'No puedes eliminar tu propia cuenta.');
  }

  try {
    await auth.deleteUser(targetUid);
  } catch (deleteError) {
    if (deleteError.code !== 'auth/user-not-found') {
      throw new HttpsError('internal', 'No se pudo eliminar la cuenta: ' + (deleteError.message || deleteError.code));
    }
  }

  return { ok: true };
});

exports.createManagedUser = onCall({ maxInstances: 10 }, async request => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
  }

  const adminProfile = await db.collection('users').doc(request.auth.uid).get();
  if (!adminProfile.exists) {
    throw new HttpsError('permission-denied', 'Solo un administrador puede crear usuarios.');
  }
  const adminData = adminProfile.data();
  const adminRole = String(adminData.role || '').toLowerCase();
  if (adminRole !== 'admin' || adminData.active === false) {
    throw new HttpsError('permission-denied', 'Solo un administrador puede crear usuarios.');
  }

  const displayName = String(request.data?.displayName || '').trim().slice(0, 120);
  const username = String(request.data?.username || '').trim().toLowerCase();
  const password = String(request.data?.password || '');
  const role = String(request.data?.role || 'user').toLowerCase();

  if (!displayName) {
    throw new HttpsError('invalid-argument', 'El nombre es obligatorio.');
  }
  if (!/^[a-z0-9._@-]{1,64}$/.test(username)) {
    throw new HttpsError('invalid-argument', 'El usuario solo admite minúsculas, números, punto, guion, guion bajo y arroba (sin acentos ni espacios).');
  }
  if (password.length < 6 || password.length > 256) {
    throw new HttpsError('invalid-argument', 'La contraseña debe tener entre 6 y 256 caracteres.');
  }
  if (!['admin', 'editor', 'user'].includes(role)) {
    throw new HttpsError('invalid-argument', 'Rol no válido.');
  }

  const privileges = sanitizePrivileges(request.data?.privileges);
  const preferences = sanitizePreferences(request.data?.preferences);

  const registryRef = db.collection('user_registry').doc(username);
  const registrySnapshot = await registryRef.get();
  if (registrySnapshot.exists) {
    throw new HttpsError('already-exists', 'Ese nombre de usuario ya existe.');
  }

  const internalEmail = username.includes('@') ? username : `${username}@dalse.local`;
  const matchingUsers = await db.collection('users').where('email', '==', internalEmail).get();
  if (!matchingUsers.empty) {
    throw new HttpsError('already-exists', 'Ese nombre de usuario ya existe.');
  }

  const secret = hashPasswordScrypt(password);

  let authUser;
  try {
    authUser = await auth.createUser({ email: internalEmail, password, displayName, disabled: false });
  } catch (createError) {
    if (createError.code === 'auth/email-already-exists') {
      throw new HttpsError('already-exists', 'Ese nombre de usuario ya existe.');
    }
    throw new HttpsError('internal', 'No se pudo crear la cuenta: ' + (createError.message || createError.code));
  }

  await registryRef.set({
    username,
    uid: authUser.uid,
    passwordHash: secret.passwordHash,
    salt: secret.salt,
    displayName,
    role,
    privileges,
    createdAt: FieldValue.serverTimestamp(),
    active: true,
    internalEmail
  });

  await db.collection('users').doc(authUser.uid).set({
    uid: authUser.uid,
    displayName,
    username,
    email: internalEmail,
    role,
    privileges,
    preferences,
    active: true,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: request.auth.uid
  });

  return { username, role, uid: authUser.uid };
});

const SV_OFFSET_MS = -6 * 60 * 60 * 1000;

function dayKeySV(ts) {
  const d = new Date((ts && ts.toMillis ? ts.toMillis() : Number(ts)) + SV_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dayBoundsSV(dateKey) {
  const p = dateKey.split('-').map(Number);
  const startMs = Date.UTC(p[0], p[1] - 1, p[2], 6, 0, 0, 0);
  return {
    start: Timestamp.fromMillis(startMs),
    end: Timestamp.fromMillis(startMs + 86400000 - 1)
  };
}

function eachDay(start, end) {
  const out = [];
  let cur = start;
  let guard = 0;
  while (cur <= end && guard++ < 800) {
    out.push(cur);
    const p = cur.split('-').map(Number);
    cur = new Date(Date.UTC(p[0], p[1] - 1, p[2] + 1)).toISOString().slice(0, 10);
  }
  return out;
}

function signedAmt(r, field) {
  if (!r || r.anulado === true) return 0;
  const v = Number(r[field]) || 0;
  return r.doc === 'NC' ? -Math.abs(v) : v;
}

function emptyBucket() {
  return {
    stats: { total: 0, totalCount: 0, contado: 0, contadoCount: 0, credito: 0, creditoCount: 0, dalse: 0, dalseCount: 0, incede: 0, incedeCount: 0 },
    operational: { pending: 0, delivered: 0 },
    dims: { carrier: {}, vendedor: {}, zona: {}, cliente: {}, empresa: {}, municipio: {} },
    matriz: {},
    recordCount: 0
  };
}

function addToDim(map, key, m, isContado, isCredito, isNc) {
  if (!map[key]) map[key] = { monto: 0, count: 0, contado: 0, credito: 0 };
  map[key].monto += m;
  if (!isNc) map[key].count++;
  if (isContado) map[key].contado += m;
  else if (isCredito) map[key].credito += m;
}

function accumulate(bucket, r) {
  const m = signedAmt(r, 'venta');
  const isNc = r.doc === 'NC';
  const cond = String(r.condicionPago || '').toLowerCase().trim();
  const isContado = cond === 'contado';
  const isCredito = cond === 'credito' || cond === 'crédito';
  const emp = String(r.empresa || '').toUpperCase().trim();
  const ent = String(r.entrega || 'Sin asignar').toUpperCase().trim() || 'SIN ASIGNAR';
  const vendedor = String(r.vendedor || 'Sin vendedor').trim() || 'Sin vendedor';
  const zona = String(r.departamento || r.zona || 'Sin departamento').trim() || 'Sin departamento';
  const cliente = String(r.cliente || 'Sin cliente').trim() || 'Sin cliente';
  const empresa = String(r.empresa || 'Sin empresa').trim() || 'Sin empresa';
  const municipio = String(r.municipio || 'Sin municipio').trim() || 'Sin municipio';

  bucket.recordCount++;
  if (!isNc) {
    if (r.entregado === true) bucket.operational.delivered++;
    else bucket.operational.pending++;
  }

  const s = bucket.stats;
  s.total += m;
  if (!isNc) s.totalCount++;
  if (isContado) { s.contado += m; if (!isNc) s.contadoCount++; }
  else if (isCredito) { s.credito += m; if (!isNc) s.creditoCount++; }
  if (emp === 'DALSE') { s.dalse += m; if (!isNc) s.dalseCount++; }
  if (emp === 'INCEDE') { s.incede += m; if (!isNc) s.incedeCount++; }

  addToDim(bucket.dims.carrier, ent, m, isContado, isCredito, isNc);
  addToDim(bucket.dims.vendedor, vendedor, m, isContado, isCredito, isNc);
  addToDim(bucket.dims.zona, zona, m, isContado, isCredito, isNc);
  addToDim(bucket.dims.cliente, cliente, m, isContado, isCredito, isNc);
  addToDim(bucket.dims.empresa, empresa, m, isContado, isCredito, isNc);
  addToDim(bucket.dims.municipio, municipio, m, isContado, isCredito, isNc);

  if (!bucket.matriz[vendedor]) bucket.matriz[vendedor] = {};
  if (!bucket.matriz[vendedor][zona]) bucket.matriz[vendedor][zona] = { monto: 0, count: 0, contado: 0, credito: 0 };
  const cell = bucket.matriz[vendedor][zona];
  cell.monto += m;
  if (!isNc) cell.count++;
  if (isContado) cell.contado += m;
  else if (isCredito) cell.credito += m;
}

function mergeBucket(target, src) {
  const ts = target.stats;
  const ss = src.stats;
  Object.keys(ss).forEach(k => { ts[k] = (ts[k] || 0) + (ss[k] || 0); });
  target.operational.pending += src.operational.pending || 0;
  target.operational.delivered += src.operational.delivered || 0;
  target.recordCount += src.recordCount || 0;
  ['carrier', 'vendedor', 'zona', 'cliente', 'empresa', 'municipio'].forEach(dim => {
    const sm = (src.dims && src.dims[dim]) || {};
    if (!target.dims[dim]) target.dims[dim] = {};
    Object.keys(sm).forEach(k => {
      const t = target.dims[dim];
      if (!t[k]) t[k] = { monto: 0, count: 0, contado: 0, credito: 0 };
      t[k].monto += sm[k].monto || 0;
      t[k].count += sm[k].count || 0;
      t[k].contado += sm[k].contado || 0;
      t[k].credito += sm[k].credito || 0;
    });
  });
  Object.keys(src.matriz || {}).forEach(v => {
    if (!target.matriz[v]) target.matriz[v] = {};
    Object.keys(src.matriz[v]).forEach(z => {
      const sc = src.matriz[v][z];
      if (!target.matriz[v][z]) target.matriz[v][z] = { monto: 0, count: 0, contado: 0, credito: 0 };
      const tc = target.matriz[v][z];
      tc.monto += sc.monto || 0;
      tc.count += sc.count || 0;
      tc.contado += sc.contado || 0;
      tc.credito += sc.credito || 0;
    });
  });
}

function dayDocFromBucket(bucket, dayKey) {
  return {
    fecha: dayKey,
    stale: false,
    computedAt: FieldValue.serverTimestamp(),
    stats: bucket.stats,
    operational: bucket.operational,
    dims: bucket.dims,
    matriz: bucket.matriz,
    recordCount: bucket.recordCount
  };
}

exports.markDailySummaryStale = onDocumentWritten('interlogic/{recordId}', async event => {
  const after = event.data && event.data.after;
  const before = event.data && event.data.before;
  const data = (after && after.data()) || (before && before.data());
  if (!data || !data.fecha) return;
  const key = dayKeySV(data.fecha);
  await db.collection('resumen_diario').doc(key).set({
    fecha: key,
    stale: true,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
});

exports.getDailySummaries = onCall({ maxInstances: 10, timeoutSeconds: 300, memory: '512MB' }, async request => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
  }
  const start = String(request.data && request.data.start || '');
  const end = String(request.data && request.data.end || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
    throw new HttpsError('invalid-argument', 'Rango de fechas inválido.');
  }
  const days = eachDay(start, end);
  if (days.length > 400) {
    throw new HttpsError('invalid-argument', 'Rango máximo 400 días.');
  }

  const existing = {};
  const snap = await db.collection('resumen_diario')
    .where('fecha', '>=', start)
    .where('fecha', '<=', end)
    .get();
  snap.forEach(doc => { existing[doc.id] = doc.data(); });

  const needed = days.filter(d => {
    const s = existing[d];
    return !s || s.stale === true || typeof s.stats?.total !== 'number';
  });

  if (needed.length) {
    const byDay = {};
    needed.forEach(d => { byDay[d] = emptyBucket(); });
    let chunkStart = needed[0];
    while (chunkStart <= needed[needed.length - 1]) {
      const p = chunkStart.split('-').map(Number);
      const chunkEndDate = new Date(Date.UTC(p[0], p[1], 0));
      const chunkEnd = chunkEndDate.toISOString().slice(0, 10) < needed[needed.length - 1]
        ? chunkEndDate.toISOString().slice(0, 10)
        : needed[needed.length - 1];
      const c0 = dayBoundsSV(chunkStart);
      const c1 = dayBoundsSV(chunkEnd);
      const spanSnap = await db.collection('interlogic')
        .where('fecha', '>=', c0.start)
        .where('fecha', '<=', c1.end)
        .get();
      spanSnap.forEach(doc => {
        const r = doc.data();
        if (r.anulado === true || !r.fecha) return;
        const dk = dayKeySV(r.fecha);
        if (byDay[dk]) accumulate(byDay[dk], r);
      });
      const np = chunkEnd.split('-').map(Number);
      chunkStart = new Date(Date.UTC(np[0], np[1] - 1, np[2] + 1)).toISOString().slice(0, 10);
    }
    const batch = db.batch();
    let n = 0;
    for (const day of needed) {
      batch.set(db.collection('resumen_diario').doc(day), dayDocFromBucket(byDay[day], day));
      n++;
      if (n === 400) { await batch.commit(); n = 0; }
    }
    if (n > 0) await batch.commit();

    const snap2 = await db.collection('resumen_diario')
      .where('fecha', '>=', start)
      .where('fecha', '<=', end)
      .get();
    snap2.forEach(doc => { existing[doc.id] = doc.data(); });
  }

  const result = days.map(d => {
    const s = existing[d];
    if (s && typeof s.stats?.total === 'number') return s;
    return { fecha: d, stale: false, stats: emptyBucket().stats, operational: emptyBucket().operational, dims: emptyBucket().dims, matriz: {}, recordCount: 0 };
  });

  const merged = emptyBucket();
  const daily = {};
  for (const s of result) {
    mergeBucket(merged, s);
    daily[s.fecha] = {
      label: s.fecha,
      total: s.stats.total,
      totalCount: s.stats.totalCount,
      contado: s.stats.contado,
      contadoCount: s.stats.contadoCount,
      credito: s.stats.credito,
      creditoCount: s.stats.creditoCount,
      dalse: s.stats.dalse,
      incede: s.stats.incede
    };
  }

  return {
    stats: merged.stats,
    operational: merged.operational,
    dims: merged.dims,
    matriz: merged.matriz,
    recordCount: merged.recordCount,
    daily,
    dayCount: days.length
  };
});
