const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const DASHBOARD_PARTS = ['core.js', 'kpis.js', 'analytics.js', 'stats.js', 'detail.js', 'format.js'];

function loadDashboard() {
    const charts = [];
    const updates = [];
    class StubChart {
        constructor(el, options) {
            this.el = el;
            this.options = options;
            charts.push(this);
        }
        render() { return Promise.resolve(); }
        updateOptions(options) { updates.push(options); Object.assign(this.options, options); }
        resize() {}
        destroy() {}
    }
    const element = { textContent: '', innerHTML: '', style: {}, dataset: {}, clientWidth: 1200, classList: { add() {}, remove() {} } };
    const context = vm.createContext({
        window: { addEventListener() {}, innerWidth: 1280, ApexCharts: StubChart },
        ApexCharts: StubChart,
        console, setTimeout, clearTimeout,
        requestAnimationFrame: fn => fn(),
        MutationObserver: class { observe() {} disconnect() {} },
        document: {
            documentElement: { getAttribute: () => null },
            getElementById: () => element,
            createElement: () => ({ style: {}, appendChild() {} }),
            querySelector: () => null,
            querySelectorAll: () => [],
            body: { appendChild() {} },
            head: { appendChild() {} }
        }
    });
    vm.runInContext(fs.readFileSync(path.join(root, 'public/js/utils.js'), 'utf8'), context, { filename: 'utils.js' });
    for (const part of DASHBOARD_PARTS) {
        vm.runInContext(fs.readFileSync(path.join(root, 'public/js/dashboard', part), 'utf8'), context, { filename: part });
    }
    return { Dashboard: context.window.Dashboard, charts, updates, context };
}

const buckets = [
    { label: "Ene '26", total: 48200, contado: 18500, credito: 27100 },
    { label: "Feb '26", total: 55300, contado: 21300, credito: 31900 },
    { label: "Mar '26", total: 44700, contado: 16200, credito: 26800 }
];

const arr = value => Array.from(value);

test('La gráfica de tendencia usa barras para Total y conserva las líneas de Contado y Crédito', async () => {
    const { Dashboard, updates } = loadDashboard();
    Dashboard._renderToken = {};
    await Dashboard.initCharts();
    assert.ok(Dashboard.charts.trend, 'chart de tendencia creado');
    const initial = Dashboard.charts.trend.options;
    assert.equal(initial.chart.type, 'line');
    assert.deepEqual(arr(initial.series.map(s => s.type)), ['column', 'line', 'line']);
    assert.deepEqual(arr(initial.series.map(s => s.name)), ['Total', 'Contado', 'Crédito']);
    assert.ok(initial.plotOptions && initial.plotOptions.bar, 'estilo de barras presente');
    assert.equal(initial.plotOptions.bar.dataLabels.position, 'top');
    assert.deepEqual(arr(initial.stroke.width), [0, 2.5, 2.5]);

    assert.equal(initial.dataLabels.enabled, true);
    assert.equal(initial.dataLabels.background.enabled, true);
    assert.equal(initial.dataLabels.offsetY, -7);
    assert.equal(initial.dataLabels.style.fontSize, '11px');
    assert.equal(initial.chart.height, 420);
    assert.deepEqual(arr(initial.dataLabels.style.colors), ['#4338CA', '#15803D', '#B45309']);
    assert.equal(initial.dataLabels.formatter(48200, { seriesIndex: 0 }), 'Total Grl $48,200');
    assert.equal(initial.dataLabels.formatter(18500, { seriesIndex: 1 }), 'Contado $18,500');
    assert.equal(initial.dataLabels.formatter(27100, { seriesIndex: 2 }), 'Crédito $27,100');

    // Red de seguridad del formatter: esconde la etiqueta de linea cuando su
    // punto queda a menos de minGap px del tope de la barra (o del otro monto).
    const fakeW = (series, gridHeight = 300, yRange = 80000) => ({ globals: { gridHeight, minYArr: [0], yRange: [yRange], series } });
    const series = [
        [48200, 55300, 44700, 61200, 58900, 67400],
        [18500, 21300, 16200, 24800, 22100, 27600],
        [27100, 31900, 26800, 33500, 34800, 37100]
    ];
    assert.equal(initial.dataLabels.formatter(27100, { seriesIndex: 2, dataPointIndex: 0, w: fakeW(series) }), 'Crédito $27,100');
    const adv = [[55300], [3100], [52200]];
    assert.equal(initial.dataLabels.formatter(52200, { seriesIndex: 2, dataPointIndex: 0, w: fakeW(adv) }), '');
    const eq = [[40000], [19800], [20200]];
    assert.equal(initial.dataLabels.formatter(20200, { seriesIndex: 2, dataPointIndex: 0, w: fakeW(eq) }), '');
    assert.equal(initial.dataLabels.formatter(19800, { seriesIndex: 1, dataPointIndex: 0, w: fakeW(eq) }), 'Contado $19,800');
    assert.equal(initial.dataLabels.formatter(55300, { seriesIndex: 0, dataPointIndex: 0, w: fakeW(adv) }), 'Total Grl $55,300');
    const holeD = [[58000], [7000], [51000]];
    assert.equal(initial.dataLabels.formatter(51000, { seriesIndex: 2, dataPointIndex: 0, w: fakeW(holeD) }), '');
    const clearD = [[55000], [15000], [40000]];
    assert.equal(initial.dataLabels.formatter(40000, { seriesIndex: 2, dataPointIndex: 0, w: fakeW(clearD) }), 'Crédito $40,000');
    const allCashD = [[60000], [58000], [2000]];
    assert.equal(initial.dataLabels.formatter(58000, { seriesIndex: 1, dataPointIndex: 0, w: fakeW(allCashD) }), '');
    assert.equal(initial.dataLabels.formatter(2000, { seriesIndex: 2, dataPointIndex: 0, w: fakeW(allCashD) }), 'Crédito $2,000');

    const { context } = loadDashboard();
    context.window.innerWidth = 390;
    await context.window.Dashboard.initCharts();
    const mobileLabels = context.window.Dashboard.charts.trend.options.dataLabels;
    assert.equal(mobileLabels.offsetY, -7);
    assert.equal(mobileLabels.style.fontSize, '10px');
    assert.equal(context.window.Dashboard.charts.trend.options.chart.height, 460);
    assert.deepEqual(arr(mobileLabels.formatter(48200, { seriesIndex: 0 })), ['Total Grl', '$48,200']);
    assert.deepEqual(arr(mobileLabels.formatter(18500, { seriesIndex: 1 })), ['Contado', '$18,500']);
    assert.deepEqual(arr(mobileLabels.formatter(27100, { seriesIndex: 2 })), ['Crédito', '$27,100']);
    assert.equal(mobileLabels.formatter(52200, { seriesIndex: 2, dataPointIndex: 0, w: fakeW(adv) }), '');
    const holeM = [[58000], [7000], [51000]];
    assert.equal(mobileLabels.formatter(51000, { seriesIndex: 2, dataPointIndex: 0, w: fakeW(holeM) }), '');
    assert.equal(mobileLabels.formatter(58000, { seriesIndex: 0, dataPointIndex: 0, w: fakeW(holeM) }), 'Total Grl');
    assert.equal(mobileLabels.formatter(55300, { seriesIndex: 0, dataPointIndex: 0, w: fakeW(adv) }), 'Total Grl');
    const clearM = [[55000], [16000], [39000]];
    assert.deepEqual(arr(mobileLabels.formatter(39000, { seriesIndex: 2, dataPointIndex: 0, w: fakeW(clearM) })), ['Crédito', '$39,000']);
    assert.deepEqual(arr(mobileLabels.formatter(55000, { seriesIndex: 0, dataPointIndex: 0, w: fakeW(clearM) })), ['Total Grl', '$55,000']);
    const midM = [[58000], [12000], [46000]];
    assert.equal(mobileLabels.formatter(58000, { seriesIndex: 0, dataPointIndex: 0, w: fakeW(midM) }), 'Total Grl');
    assert.deepEqual(arr(mobileLabels.formatter(46000, { seriesIndex: 2, dataPointIndex: 0, w: fakeW(midM) })), ['Crédito', '$46,000']);
    assert.deepEqual(arr(mobileLabels.formatter(12000, { seriesIndex: 1, dataPointIndex: 0, w: fakeW(midM) })), ['Contado', '$12,000']);

    Dashboard._renderTrend(buckets);
    const update = updates[updates.length - 1];
    assert.ok(update, 'updateOptions llamado');
    assert.deepEqual(arr(update.series.map(s => s.type)), ['column', 'line', 'line']);
    assert.deepEqual(arr(update.series.map(s => s.name)), ['Total', 'Contado', 'Crédito']);
    assert.deepEqual(arr(update.series[0].data), [48200, 55300, 44700]);
    assert.deepEqual(arr(update.series[1].data), [18500, 21300, 16200]);
    assert.deepEqual(arr(update.series[2].data), [27100, 31900, 26800]);
    assert.deepEqual(arr(update.xaxis.categories), ["Ene '26", "Feb '26", "Mar '26"]);
});
