const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const read = file => process.argv.includes('--baseline')
    ? execFileSync('git', ['show', 'HEAD:' + file], { cwd: root, encoding: 'utf8' })
    : fs.readFileSync(path.join(root, file), 'utf8');
const deferred = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
};
const flush = () => new Promise(resolve => setImmediate(resolve));
const snapshot = id => ({ size: 1, docs: [{ id, data: () => ({}) }] });

function load(file, extras = {}) {
    const context = vm.createContext({
        window: {}, console, setTimeout, clearTimeout,
        document: { getElementById: () => null },
        ...extras
    });
    vm.runInContext(read(file), context);
    return context;
}

const DASHBOARD_PARTS = ['core.js', 'kpis.js', 'analytics.js', 'stats.js', 'detail.js', 'format.js'];
function loadDashboard(extras = {}) {
    const context = vm.createContext({
        window: { addEventListener() {}, innerWidth: 1280 },
        console, setTimeout, clearTimeout,
        MutationObserver: class { observe() {} disconnect() {} },
        document: {
            getElementById: () => null,
            createElement: () => ({ style: {}, appendChild() {} }),
            querySelector: () => null,
            querySelectorAll: () => [],
            body: { appendChild() {} },
            head: { appendChild() {} }
        },
        ...extras
    });
    vm.runInContext(read('public/js/utils.js'), context, { filename: 'utils.js' });
    for (const part of DASHBOARD_PARTS) {
        vm.runInContext(read('public/js/dashboard/' + part), context, { filename: part });
    }
    return context;
}

test('El período anterior incluye días completos y consecutivos', () => {
    const { Dashboard } = loadDashboard().window;
    for (const days of [1, 7, 30]) {
        const start = new Date(2026, 8, 10);
        const end = new Date(2026, 8, 10 + days - 1, 23, 59, 59, 999);
        const prev = Dashboard.getPrevPeriod(start, end);
        assert.equal(prev.fin.getTime(), start.getTime() - 1);
        assert.equal(prev.fin - prev.inicio, end - start);
        assert.equal(prev.inicio.getHours(), 0);
        assert.equal(prev.fin.getHours(), 23);
    }
});

// Reloj de pruebas: el código aplaza fetchPrevPeriod (50ms) y los renders
// (60ms) con setTimeout; aquí los timers se disparan a mano y en orden.
function fakeClock() {
    const timers = [];
    let seq = 0;
    return {
        setTimeout(fn, ms) { timers.push({ id: ++seq, fn, ms: ms || 0 }); return seq; },
        clearTimeout(id) { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); },
        run() {
            const batch = timers.splice(0);
            batch.sort((a, b) => a.ms - b.ms);
            for (const t of batch) t.fn();
        }
    };
}

function dashboardData() {
    const reads = [], listeners = [];
    const db = { collection: () => {
        const query = {
            where: () => query, orderBy: () => query, limit: () => query,
            onSnapshot: callback => { listeners.push(callback); return () => {}; },
            get: () => { const job = deferred(); reads.push(job); return job.promise; }
        };
        return query;
    } };
    const clock = fakeClock();
    const { Dashboard } = loadDashboard({
        firebase: { firestore: () => db },
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout
    }).window;
    Dashboard.init();
    Dashboard.computeAndRender = () => {};
    Dashboard.updateDeltas = () => {};
    return { Dashboard, reads, listeners, clock };
}

test('Varias actualizaciones consultan el período anterior una sola vez', async () => {
    const { Dashboard, reads, listeners, clock } = dashboardData();
    Dashboard.subscribeToData();
    for (let i = 0; i < 5; i++) listeners[0](snapshot(String(i)));
    clock.run();
    assert.equal(reads.length, 1);
    reads[0].resolve(snapshot('previous'));
    await flush();
    assert.equal(Dashboard.prevRecords[0].id, 'previous');
});

test('Una respuesta antigua no sobrescribe el período al volver al mismo rango', async () => {
    const { Dashboard, reads, listeners, clock } = dashboardData();
    Dashboard.subscribeToData();
    listeners[0](snapshot('current'));
    clock.run();
    Dashboard.subscribeToData();
    listeners[1](snapshot('new-current'));
    clock.run();
    reads[1].resolve(snapshot('new-previous'));
    await flush();
    reads[0].resolve(snapshot('old-previous'));
    await flush();
    assert.equal(Dashboard.prevRecords[0].id, 'new-previous');
});

test('Salir del Dashboard descarta respuestas pendientes', async () => {
    const { Dashboard, reads, listeners, clock } = dashboardData();
    Dashboard.subscribeToData();
    listeners[0](snapshot('current'));
    clock.run();
    Dashboard.destroy();
    reads[0].resolve(snapshot('late'));
    await flush();
    assert.equal(Dashboard.prevRecords.length, 0);
});

test('Salir durante la creación de gráficos no reactiva el Dashboard', async () => {
    const charts = deferred();
    const area = {
        style: {}, dataset: {}, innerHTML: '', textContent: '', hidden: false,
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        querySelector: () => null, querySelectorAll: () => [],
        appendChild() {}, remove() {}, addEventListener() {}
    };
    const { Dashboard } = loadDashboard({
        firebase: {
            firestore: () => ({ collection: () => ({ doc: () => ({ get: async () => ({ exists: false, data: () => ({}) }) }) }) })
        },
        document: {
            getElementById: () => area, querySelectorAll: () => [], querySelector: () => null,
            createElement: () => ({ style: {}, appendChild() {} }),
            body: { appendChild() {} }, head: { appendChild() {} }
        }
    }).window;
    let subscriptions = 0, schedules = 0;
    // chartInit = true: la única guardia contra re-render es el _renderToken.
    Dashboard.initCharts = () => { Dashboard.chartInit = true; return charts.promise; };
    Dashboard.setupEvents = () => {};
    Dashboard.subscribeToData = () => subscriptions++;
    Dashboard._scheduleRender = () => schedules++;
    const pending = Dashboard.render();
    Dashboard.destroy();
    charts.resolve();
    await pending;
    assert.equal(schedules, 0);
    assert.equal(subscriptions, 1);
});

function liquidationData() {
    const jobs = [];
    const db = { collection: name => {
        const query = { orderBy: () => query, limit: () => query, get: () => {
            const job = deferred();
            jobs.push({ name, ...job });
            return job.promise;
        } };
        return query;
    } };
    const { Liquidacion } = load('public/js/liquidacion.js', {
        firebase: { firestore: () => db }, getLocalDateString: () => '2026-09-10',
        document: { getElementById: () => ({}) }
    }).window;
    return { Liquidacion, jobs };
}

test('Liquidación inicia ambas lecturas sin esperar y tolera fallo parcial', { skip: 'el módulo liquidacion fue eliminado (ver AGENTS.md)' }, async () => {
    const { Liquidacion, jobs } = liquidationData();
    const pending = Liquidacion._loadBase();
    assert.equal(jobs.length, 2);
    jobs[0].reject(new Error('offline'));
    jobs[1].resolve(snapshot('liquidation'));
    await pending;
    assert.equal(Liquidacion.repartidores.length, 0);
    assert.equal(Liquidacion.liquidaciones[0].id, 'liquidation');
});

test('Salir de Liquidación durante una carga no recrea su pantalla ni sus listeners', { skip: 'el módulo liquidacion fue eliminado (ver AGENTS.md)' }, async () => {
    const { Liquidacion, jobs } = liquidationData();
    let renders = 0, subscriptions = 0;
    Liquidacion._loadLastActions = () => {};
    Liquidacion._renderShell = () => renders++;
    Liquidacion._subscribeAll = () => subscriptions++;
    const pending = Liquidacion.render();
    Liquidacion.cleanup();
    for (let i = 0; i < 2; i++) {
        jobs[i].resolve(snapshot('late'));
        await flush();
    }
    await pending;
    assert.equal(renders, 0);
    assert.equal(subscriptions, 0);
    assert.equal(Liquidacion.repartidores.length, 0);
});

test('Las dependencias mantienen su orden y el arranque espera DOMContentLoaded', () => {
    const html = read('public/index.html');
    const head = execFileSync('git', ['show', 'HEAD:public/index.html'], { cwd: root, encoding: 'utf8' });
    const FC = 'https://www.gstatic.com/firebasejs/10.7.1/firebase-functions-compat.js';
    const sources = text => [...text.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1].replace(/\?v=\d+$/, ''));
    const actualSources = sources(html);
    assert.ok(actualSources.indexOf(FC) > actualSources.indexOf('https://www.gstatic.com/firebasejs/10.7.1/firebase-storage-compat.js'));
    assert.deepEqual(actualSources.filter(src => src !== FC), sources(head).filter(src => src !== FC));
    for (const [tag, src] of html.matchAll(/<script[^>]+src="([^"]+)"[^>]*>/g)) {
        if (/^js\/(init|auth|login3d)\.js/.test(src)) assert.doesNotMatch(tag, /\bdefer\b/);
        else assert.match(tag, /\bdefer\b/);
    }
});
