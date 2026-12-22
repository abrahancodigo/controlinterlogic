// ===================================
// Dashboard - Risk, trends, exports & charts
// ===================================

Object.assign(Dashboard, {
    /* ── Clientes en riesgo (churn) ── */
    _computeRiesgo() {
        const data = this._riesgoData || { curRiesgo: {}, prevRiesgo: {} };
        const curCli = data.curRiesgo;
        const prevCli = data.prevRiesgo;
        const enRiesgo = Object.keys(prevCli).filter(c => !(c in curCli)).map(c => ({ name: c, monto: prevCli[c] })).sort((a, b) => b.monto - a.monto);
        const nuevos = Object.keys(curCli).filter(c => !(c in prevCli)).map(c => ({ name: c, monto: curCli[c] })).sort((a, b) => b.monto - a.monto);
        this._riesgo = { enRiesgo, nuevos };
        this._renderRiesgo();
    },

    _renderRiesgo() {
        const box = document.getElementById('dash-riesgo-content');
        if (!box) return;
        const badge = document.getElementById('dash-riesgo-resumen');
        const r = this._riesgo || { enRiesgo: [], nuevos: [] };
        const hasPrev = this._summaryMode ? !!(this._summary && this._summary.prev) : (this.prevRecords || []).length > 0;
        if (badge) badge.textContent = hasPrev ? (r.enRiesgo.length + ' en riesgo') : 'sin periodo previo';
        if (!hasPrev) { box.innerHTML = '<p class="dash-riesgo-empty">Selecciona un rango con periodo anterior para detectar clientes que dejaron de comprar.</p>'; return; }
        if (r.enRiesgo.length === 0 && r.nuevos.length === 0) { box.innerHTML = '<p class="dash-riesgo-empty">Sin cambios: los clientes del periodo anterior siguen comprando.</p>'; return; }
        const risk = r.enRiesgo.slice(0, 12).map(c => `<div class="dash-riesgo-item"><span class="dash-riesgo-name">${this._escapeHtml(c.name)}</span><span class="dash-riesgo-amt down">${this.formatMoney(c.monto)}</span></div>`).join('');
        const news = r.nuevos.slice(0, 12).map(c => `<div class="dash-riesgo-item"><span class="dash-riesgo-name">${this._escapeHtml(c.name)}</span><span class="dash-riesgo-amt up">+${this.formatMoney(c.monto)}</span></div>`).join('');
        box.innerHTML = `<div class="dash-riesgo-col">
            <div class="dash-riesgo-col-title down">Dejaron de comprar (${r.enRiesgo.length})</div>
            ${risk || '<p class="dash-riesgo-empty">Ninguno</p>'}
        </div>
        <div class="dash-riesgo-col">
            <div class="dash-riesgo-col-title up">Clientes nuevos (${r.nuevos.length})</div>
            ${news || '<p class="dash-riesgo-empty">Ninguno</p>'}
        </div>`;
    },

    /* ── Evolución mensual (tendencia) ── */
    async _loadMonthlyTrend() {
        const key = formatDateForInput(this.fechaFin) + '|' + JSON.stringify(this.dimFilters);
        if (this._trendKey === key) { this._renderTrendTable(); return; }
        const box = document.getElementById('dash-trend-chart');
        if (box) box.innerHTML = '';
        const months = 6;
        const end = new Date(this.fechaFin);
        const start = new Date(end.getFullYear(), end.getMonth() - (months - 1), 1, 0, 0, 0);
        const rangeKey = formatDateForInput(start) + '|' + formatDateForInput(end);
        try {
            if (this._summaryMode && this._summary && this._summary.cur && this._summary.cur.daily) {
                const daily = this._summary.cur.daily;
                const buckets = [];
                for (let i = 0; i < months; i++) {
                    const d = new Date(end.getFullYear(), end.getMonth() - (months - 1) + i, 1);
                    buckets.push({ key: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), label: this.formatMonthShort(d.getMonth()) + " '" + String(d.getFullYear()).slice(2), total: 0, count: 0, contado: 0, credito: 0 });
                }
                const map = {};
                buckets.forEach(b => { map[b.key] = b; });
                Object.keys(daily).forEach(dk => {
                    const parts = dk.split('-').map(Number);
                    const k = parts[0] + '-' + String(parts[1]).padStart(2, '0');
                    const b = map[k];
                    if (!b) return;
                    const d = daily[dk];
                    b.total += d.total || 0;
                    b.count += d.totalCount || 0;
                    b.contado += d.contado || 0;
                    b.credito += d.credito || 0;
                });
                this._trendKey = key;
                this._trendMonths = buckets;
                this._renderTrend(buckets);
                this._renderTrendTable();
                return;
            }
            // Los 6 meses se leen una sola vez; cambiar filtros de dimensión solo
            // re-filtra en memoria en vez de volver a descargar el rango.
            if (this._trendRawKey !== rangeKey) {
                /* Si la ventana de 6 meses ya está dentro del rango cargado, se
                   reutiliza: abrir la pestaña Tendencia no cuesta lecturas. */
                const covered = (this.records || []).length > 0 && this.fechaInicio <= start && this.fechaFin >= end;
                const trendKey = this._rangeKey(start, end);
                const cached = covered ? null : this._cacheGet(trendKey);
                if (covered) {
                    this._trendRaw = this.records;
                } else if (cached) {
                    this._trendRaw = cached.filter(r => r.anulado !== true);
                } else {
                    const base = this._scopeQuery(firebase.firestore().collection('interlogic'))
                        .where('fecha', '>=', start)
                        .where('fecha', '<=', end)
                        .orderBy('fecha', 'desc');
                    const all = await fetchAllChunked(base, { chunkSize: 2000 });
                    this._cacheSet(trendKey, all);
                    this._trendRaw = all.filter(r => r.anulado !== true);
                }
                this._trendRawKey = rangeKey;
            }
            let recs = this._applyDimFilters(this._trendRaw || []);
            const buckets = [];
            for (let i = 0; i < months; i++) {
                const d = new Date(end.getFullYear(), end.getMonth() - (months - 1) + i, 1);
                buckets.push({ key: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), label: this.formatMonthShort(d.getMonth()) + " '" + String(d.getFullYear()).slice(2), total: 0, count: 0, contado: 0, credito: 0 });
            }
            const map = {};
            buckets.forEach(b => { map[b.key] = b; });
            recs.forEach(r => {
                const d = r.fecha && r.fecha.toDate ? r.fecha.toDate() : null;
                if (!d) return;
                const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
                const b = map[k];
                if (!b) return;
                const m = signedAmount(r, 'venta');
                b.total += m; b.count++;
                const c = (r.condicionPago || '').toLowerCase().trim();
                if (c === 'contado') b.contado += m;
                else if (c === 'credito' || c === 'crédito') b.credito += m;
            });
            this._trendKey = key;
            this._trendMonths = buckets;
            this._renderTrend(buckets);
            this._renderTrendTable();
        } catch (err) {
            console.error('[Dashboard] trend error:', err);
            if (box) box.innerHTML = '<p class="dash-riesgo-empty">No se pudo cargar la tendencia.</p>';
        }
    },

    _renderTrend(buckets) {
        const total = buckets.reduce((a, b) => a + b.total, 0);
        const tt = document.getElementById('dash-trend-total');
        if (tt) tt.textContent = this.formatMoney(total);
        if (this.charts.trend) {
            this.charts.trend.updateOptions({
                xaxis: { categories: buckets.map(b => b.label) },
                series: [
                    { name: 'Total', type: 'column', data: buckets.map(b => Math.round(b.total)) },
                    { name: 'Contado', type: 'line', data: buckets.map(b => Math.round(b.contado)) },
                    { name: 'Crédito', type: 'line', data: buckets.map(b => Math.round(b.credito)) }
                ]
            });
        }
        requestAnimationFrame(() => {
            this._resizeCharts();
            this._renderTrendLabels();
        });
        setTimeout(() => {
            this._renderTrendLabels();
        }, 750);
    },

    _renderTrendLabels() {
        const el = document.getElementById('dash-trend-chart');
        const chart = this.charts && this.charts.trend;
        if (!el || !chart || !chart.w) return;
        const g = chart.w.globals;
        const svg = el.querySelector('.apexcharts-svg');
        const inner = svg && svg.querySelector('.apexcharts-inner');
        if (!svg || !inner || !g || !g.series || !g.series.length) return;
        const prev = inner.querySelector('.trend-labels');
        if (prev) prev.remove();
        const gridEl = el.querySelector('.apexcharts-grid');
        const innerRect = inner.getBoundingClientRect();
        if (!gridEl) return;
        const gridRect = gridEl.getBoundingClientRect();
        const isMobile = window.innerWidth <= 768;
        const names = ['Total Grl', 'Contado', 'Crédito'];
        const colors = ['#4338CA', '#15803D', '#B45309'];
        const fs = isMobile ? 10 : 11;
        const ph = isMobile ? 20 : 16;
        const pad = 3;
        const gridW = gridRect.width, gridH = gridRect.height;
        const offX = gridRect.left - innerRect.left, offY = gridRect.top - innerRect.top;
        const n = g.series[0] ? g.series[0].length : 0;
        if (!n || !gridW || !gridH) return;
        const minY = (Array.isArray(g.minYArr) ? g.minYArr[0] : g.minYArr) || 0;
        const yr = Array.isArray(g.yRange) ? g.yRange[0] : g.yRange;
        if (!yr) return;
        const py = v => gridH - (v - minY) * (gridH / yr);
        const catW = gridW / n;
        const xs = [];
        for (let i = 0; i < n; i++) xs.push(catW * (i + 0.5));
        const canvas = document.createElement('canvas').getContext('2d');
        canvas.font = '800 ' + fs + 'px Inter, sans-serif';
        const measure = t => Math.ceil(canvas.measureText(t).width) + 8;
        const labels = [];
        for (let i = 0; i < n; i++) {
            const group = [];
            for (let s = 0; s < 3; s++) {
                const v = g.series[s] ? g.series[s][i] : null;
                if (v == null) continue;
                const text = names[s] + ' $' + Math.round(v).toLocaleString('en-US');
                group.push({ month: i, s, v, py: py(v), text, w: measure(text), color: colors[s], cx: xs[i], top: 0 });
            }
            group.sort((a, b) => a.py - b.py);
            let y = Math.max(1, group[0].py - ph - 5);
            for (const l of group) { l.top = y; y += ph + pad; }
            const bottom = y - pad;
            if (bottom > gridH - 1) {
                const shift = bottom - (gridH - 1);
                for (const l of group) l.top = Math.max(1, l.top - shift);
            }
            labels.push(...group);
        }
        const ov = (a, b) => a.cx - a.w / 2 < b.cx + b.w / 2 + pad && a.cx + a.w / 2 + pad > b.cx - b.w / 2 && a.top < b.top + ph + pad && a.top + ph + pad > b.top;
        for (let pass = 0; pass < 80; pass++) {
            let moved = false;
            for (let a = 0; a < labels.length; a++) {
                for (let b = a + 1; b < labels.length; b++) {
                    const A = labels[a], B = labels[b];
                    if (!ov(A, B) || A.month === B.month) continue;
                    const dA = Math.abs(A.cx - xs[A.month]), dB = Math.abs(B.cx - xs[B.month]);
                    const mover = dA < dB ? B : (dB < dA ? A : (A.cx >= B.cx ? A : B));
                    const other = mover === A ? B : A;
                    const dir = mover.cx >= other.cx ? 1 : -1;
                    const lo = mover.w / 2 + 2, hi = gridW - mover.w / 2 - 2;
                    const next = Math.max(lo, Math.min(hi, mover.cx + dir * 4));
                    if (next === mover.cx) continue;
                    mover.cx = next;
                    moved = true;
                }
            }
            if (!moved) break;
        }
        const NS = 'http://www.w3.org/2000/svg';
        const layer = document.createElementNS(NS, 'g');
        layer.setAttribute('class', 'trend-labels');
        for (const l of labels) {
            const rx = Math.round(offX + l.cx - l.w / 2), ry = Math.round(offY + l.top);
            const rect = document.createElementNS(NS, 'rect');
            rect.setAttribute('x', rx); rect.setAttribute('y', ry);
            rect.setAttribute('width', l.w); rect.setAttribute('height', ph);
            rect.setAttribute('rx', 5); rect.setAttribute('fill', l.color);
            layer.appendChild(rect);
            const text = document.createElementNS(NS, 'text');
            text.setAttribute('x', Math.round(offX + l.cx)); text.setAttribute('y', ry + ph - (isMobile ? 6 : 4));
            text.setAttribute('text-anchor', 'middle'); text.setAttribute('fill', '#fff');
            text.setAttribute('font-family', 'Inter, sans-serif'); text.setAttribute('font-size', fs + 'px'); text.setAttribute('font-weight', '800');
            text.textContent = l.text;
            layer.appendChild(text);
        }
        inner.appendChild(layer);
    },

    _renderTrendTable() {
        const box = document.getElementById('dash-trend-table');
        if (!box || !this._trendMonths) return;
        box.innerHTML = `<div class="table-container" style="overflow-x:auto;"><table class="data-table" style="font-size:0.85rem;">
            <thead><tr><th>Mes</th><th style="text-align:right;">Ventas</th><th style="text-align:right;">Contado</th><th style="text-align:right;">Crédito</th><th style="text-align:right;">Entregas</th></tr></thead>
            <tbody>${this._trendMonths.map(b => `<tr><td>${b.label}</td><td style="text-align:right;">${this.formatMoney(b.total)}</td><td style="text-align:right;">${this.formatMoney(b.contado)}</td><td style="text-align:right;">${this.formatMoney(b.credito)}</td><td style="text-align:right;">${b.count}</td></tr>`).join('')}</tbody>
        </table></div>`;
    },

    /* ── Exportar tab por tab ── */
    _exportTab(key) {
        const a = this._agg || {};
        if (key === 'resumen') {
            this._ensureRecords().then(() => {
                const base = this._activeRecords && this._activeRecords.length ? this._activeRecords : this.records;
                this.exportDetailToExcel(base, 'Detalle periodo');
            });
            return;
        }
        if (key === 'dia') return this._exportDaily(a.daily);
        if (key === 'tendencia') return this._exportTrend();
        const titles = { vendedor: 'Vendedores', zona: 'Departamentos', carrier: 'Entregadores', cliente: 'Clientes', empresa: 'Empresas', municipio: 'Municipios' };
        const map = a[key];
        if (!map) { showToast('No hay datos para exportar', 'info'); return; }
        this._exportStats(map, titles[key] || key);
    },

    _exportStats(map, title) {
        const rows = Object.entries(map).sort((x, y) => y[1].monto - x[1].monto).map(([name, d]) => ({
            'Nombre': name,
            'Ventas': d.monto,
            'Entregas': d.count,
            'Contado': d.contado,
            'Crédito': d.credito
        }));
        this._writeXlsx(rows, title, 'Resumen');
    },

    _exportDaily(daily) {
        if (!daily) { showToast('No hay datos para exportar', 'info'); return; }
        const rows = Object.keys(daily).sort().map(k => {
            const d = daily[k];
            return {
                'Día': d.label,
                'Ventas': d.total,
                'Entregas': d.totalCount,
                'Contado': d.contado,
                'Crédito': d.credito,
                'Dalse': d.dalse,
                'Incede': d.incede
            };
        });
        this._writeXlsx(rows, 'Por día', 'Por día');
    },

    _exportTrend() {
        if (!this._trendMonths) { showToast('Abre la pestaña Tendencia primero', 'info'); return; }
        const rows = this._trendMonths.map(b => ({
            'Mes': b.label,
            'Ventas': b.total,
            'Entregas': b.count,
            'Contado': b.contado,
            'Crédito': b.credito
        }));
        this._writeXlsx(rows, 'Tendencia mensual', 'Tendencia');
    },

    async _writeXlsx(rows, title, sheetName) {
        try { await ensureLib('xlsx'); } catch (e) { showToast('Excel no disponible (sin conexión al CDN)', 'error'); return; }
        if (!rows.length) { showToast('No hay datos para exportar', 'info'); return; }
        try {
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.json_to_sheet(rows);
            ws['!cols'] = Object.keys(rows[0]).map(k => ({ wch: Math.max(k.length, ...rows.map(r => String(r[k] == null ? '' : r[k]).length)) + 2 }));
            XLSX.utils.book_append_sheet(wb, ws, sheetName || 'Datos');
            const fechaStr = formatDateForInput(this.fechaInicio) + '_' + formatDateForInput(this.fechaFin);
            XLSX.writeFile(wb, `${String(title).replace(/[^a-zA-Z0-9]/g, '_')}_${fechaStr}.xlsx`);
            showToast('Excel exportado exitosamente', 'success');
        } catch (err) {
            console.error('[Dashboard] Export tab error:', err);
            showToast('Error al exportar Excel', 'error');
        }
    },

    _dimDeltas: { vendedor: {}, zona: {}, carrier: {} },

    updateKpiCards(s) {
        const e = id => document.getElementById(id);
        const sub = (id, v) => { const n = e(id); if (n) n.textContent = v; };
        document.querySelectorAll('.dash-kpi-loading').forEach(card => card.classList.remove('dash-kpi-loading'));

        this._animateMoney(e('dash-total-monto'), s.total);
        this._animateMoney(e('dash-contado-monto'), s.contado);
        this._animateMoney(e('dash-credito-monto'), s.credito);
        this._animateMoney(e('dash-dalse-monto'), s.dalse);
        this._animateMoney(e('dash-incede-monto'), s.incede);
        // Ajuste mobile: si el monto es muy largo, la CSS lo reduce vía [data-long]
        if (window.innerWidth <= 768) requestAnimationFrame(() => this._fitKpiValues());

        if (e('dash-total-count')) e('dash-total-count').textContent = `${s.totalCount} entrega${s.totalCount !== 1 ? 's' : ''}`;
        if (e('dash-contado-count')) e('dash-contado-count').textContent = `${s.contadoCount} entrega${s.contadoCount !== 1 ? 's' : ''}`;
        if (e('dash-credito-count')) e('dash-credito-count').textContent = `${s.creditoCount} entrega${s.creditoCount !== 1 ? 's' : ''}`;
        if (e('dash-dalse-count')) e('dash-dalse-count').textContent = s.dalseCount === 0 ? 'Sin entregas' : `${s.dalseCount} entrega${s.dalseCount !== 1 ? 's' : ''}`;
        if (e('dash-incede-count')) e('dash-incede-count').textContent = s.incedeCount === 0 ? 'Sin entregas' : `${s.incedeCount} entrega${s.incedeCount !== 1 ? 's' : ''}`;

        sub('dash-total-sub', '');
        sub('dash-contado-sub', s.total > 0 ? ((s.contado / s.total) * 100).toFixed(0) + '% del total' : '');
        sub('dash-credito-sub', s.total > 0 ? ((s.credito / s.total) * 100).toFixed(0) + '% del total' : '');
        sub('dash-dalse-sub', s.total > 0 ? ((s.dalse / s.total) * 100).toFixed(0) + '% del total' : '');
        sub('dash-incede-sub', s.total > 0 ? ((s.incede / s.total) * 100).toFixed(0) + '% del total' : '');

        const dalseCard = document.querySelector('.dash-kpi-icon-dalse')?.closest('.dash-kpi-card');
        if (dalseCard) {
            if (s.dalseCount === 0) dalseCard.classList.add('dash-kpi-empty');
            else dalseCard.classList.remove('dash-kpi-empty');
        }
        const incedeCard = document.querySelector('.dash-kpi-icon-incede')?.closest('.dash-kpi-card');
        if (incedeCard) {
            if (s.incedeCount === 0) incedeCard.classList.add('dash-kpi-empty');
            else incedeCard.classList.remove('dash-kpi-empty');
        }

    },

    /* ── Update deltas ── */
    updateDeltas() {
        const cur = (this._totalsCache && this._totalsCache.cur) || this.computeTotals(this._applyDimFilters(this.records));
        const prev = (this._totalsCache && this._totalsCache.prev) || this.computeTotals(this._applyDimFilters(this.prevRecords));

        const deltaEls = {
            total: 'dash-total-delta',
            contado: 'dash-contado-delta',
            credito: 'dash-credito-delta',
            dalse: 'dash-dalse-delta',
            incede: 'dash-incede-delta'
        };

        Object.entries(deltaEls).forEach(([key, id]) => {
            const el = document.getElementById(id);
            if (!el) return;
            const c = cur[key] || 0;
            const p = prev[key] || 0;
            if (p === 0) {
                el.innerHTML = '<span class="dash-delta-neutral">—</span>';
                return;
            }
            const pct = ((c - p) / Math.abs(p) * 100);
            const arrow = pct >= 0 ? '▲' : '▼';
            const cls = pct >= 0 ? 'dash-delta-up' : 'dash-delta-down';
            el.innerHTML = `<span class="${cls}">${arrow} ${Math.abs(pct).toFixed(1)}%</span>`;
        });
    },

    computeTotals(records) {
        let total = 0, contado = 0, credito = 0, dalse = 0, incede = 0;
        records.forEach(r => {
            const m = signedAmount(r, 'venta');
            const cond = (r.condicionPago || '').toLowerCase().trim();
            const ent = (r.entrega || '').toUpperCase().trim();
            total += m;
            if (cond === 'contado') contado += m;
            else if (cond === 'credito' || cond === 'crédito') credito += m;
            if ((r.empresa || '').toUpperCase().trim() === 'DALSE') dalse += m;
            if ((r.empresa || '').toUpperCase().trim() === 'INCEDE') incede += m;
        });
        return { total, contado, credito, dalse, incede };
    },

    /* ── ApexCharts init & update ── */
    getChartTheme() {
        const t = document.documentElement.getAttribute('data-theme');
        return t === 'dark' ? 'dark' : 'light';
    },

    getChartColors() {
        const theme = this.getChartTheme();
        return {
            theme,
            labelColor: theme === 'dark' ? '#e2e8f0' : '#0f172a',
            mutedColor: theme === 'dark' ? '#94a3b8' : '#64748b',
            gridColor: theme === 'dark' ? '#334155' : '#e2e8f0',
            strokeColor: theme === 'dark' ? '#0f172a' : '#ffffff'
        };
    },

    /* Re-aplica los colores de tema a todos los charts vivos.
       Los colores de etiquetas/ejes/leyendas se calculan una sola
       vez en initCharts; sin esto, al cambiar el tema quedaban
       etiquetas oscuras sobre tarjetas oscuras (o viceversa)
       hasta recargar la página. */
    applyChartTheme() {
        const { theme, labelColor, mutedColor, gridColor, strokeColor } = this.getChartColors();
        Object.entries(this.charts).forEach(([k, c]) => {
            if (!c) return;
            const opts = { theme: { mode: theme }, grid: { borderColor: gridColor } };
            if (k === 'donut' || k === 'incede') {
                opts.plotOptions = { pie: { donut: { labels: {
                    name: { color: mutedColor },
                    value: { color: labelColor },
                    total: { color: mutedColor }
                } } } };
                opts.legend = { labels: { colors: labelColor } };
                opts.stroke = { colors: [strokeColor] };
            } else if (k === 'acum') {
                opts.legend = { labels: { colors: labelColor } };
            } else if (k === 'bar') {
                opts.xaxis = { labels: { style: { colors: labelColor } } };
                opts.yaxis = { labels: { style: { colors: mutedColor } } };
                opts.dataLabels = { style: { colors: [labelColor] } };
            } else if (k === 'vendedor' || k === 'zona') {
                opts.yaxis = { labels: { style: { colors: labelColor } } };
                opts.dataLabels = { style: { colors: [labelColor] } };
            }
            c.updateOptions(opts);
        });
    },

    async initCharts() {
        if (this.chartInit || this._chartsLoading) return;
        this._chartsLoading = true;
        const renderToken = this._renderToken;
        try { await ensureLib('apexcharts'); } catch (e) { this._chartsLoading = false; showToast('Gráficos no disponibles (sin conexión al CDN)', 'warning'); return; }
        if (this._renderToken !== renderToken) return;
        const theme = this.getChartTheme();
        const labelColor = theme === 'dark' ? '#e2e8f0' : '#0f172a';
        const mutedColor = theme === 'dark' ? '#94a3b8' : '#64748b';

        const donutOptions = {
            chart: { background: 'transparent', type: 'donut', fontFamily: 'Inter, sans-serif', height: 380, sparkline: { enabled: false }, animations: { enabled: true, speed: 900, animateGradually: { enabled: true, delay: 120 } }, dropShadow: { enabled: true, top: 10, left: 0, blur: 18, color: theme === 'dark' ? '#000000' : '#7c3aed', opacity: theme === 'dark' ? 0.38 : 0.15 }, events: { dataPointSelection: (e, c, config) => { const idx = config.dataPointIndex; if (idx === 0) this.showDetailModal('contado'); else if (idx === 1) this.showDetailModal('credito'); } } },
            series: [0, 0],
            labels: ['Contado', 'Crédito'],
            colors: ['#22C55E', '#F59E0B'],
            fill: { type: 'gradient', gradient: { shade: 'dark', type: 'diagonal2', gradientToColors: ['#10B981', '#F97316'], opacityFrom: 1, opacityTo: 0.9, stops: [0, 100] } },
            plotOptions: {
                pie: {
                    customScale: 1.04,
                    donut: {
                        size: '74%',
                        labels: {
                            show: true,
                            name: { show: true, fontSize: '14px', fontWeight: 700, fontFamily: 'Inter, sans-serif', color: mutedColor },
                            value: { show: true, fontSize: '22px', fontWeight: 800, fontFamily: 'Inter, sans-serif', color: labelColor, formatter: v => '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
                            total: { show: true, label: 'Total', fontSize: '13px', fontWeight: 700, fontFamily: 'Inter, sans-serif', color: mutedColor, formatter: () => '$0' }
                        }
                    }
                }
            },
            stroke: { width: 5, colors: [theme === 'dark' ? '#0f172a' : '#ffffff'] },
            states: {
                hover: {
                    filter: {
                        type: 'lighten',
                        value: 0.08
                    }
                }
            },
            dataLabels: { enabled: true, formatter: v => v.toFixed(1) + '%', style: { fontSize: '14px', fontWeight: 700, fontFamily: 'Inter, sans-serif' }, dropShadow: { enabled: true, top: 1, left: 0, blur: 3, color: '#000000', opacity: 0.28 } },
            legend: { position: 'bottom', fontSize: '14px', fontWeight: 600, fontFamily: 'Inter, sans-serif', labels: { colors: labelColor }, markers: { size: 8, strokeWidth: 0 } },
            tooltip: { y: { formatter: v => '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }, style: { fontSize: '13px', fontFamily: 'Inter, sans-serif' } },
            theme: { mode: theme },
            responsive: [{ breakpoint: 768, options: { chart: { height: 320 }, legend: { position: 'bottom', fontSize: '13px' }, dataLabels: { style: { fontSize: '12px' } } } }]
        };

        const barOptions = {
            chart: { background: 'transparent', type: 'bar', fontFamily: 'Inter, sans-serif', toolbar: { show: false }, height: 448, animations: { enabled: true, easing: 'easeout', speed: 750, animateGradually: { enabled: true, delay: 70 } }, events: { dataPointSelection: (e, c, config) => { const idx = config.dataPointIndex; const names = window.Dashboard?._barChartNames || []; if (names[idx]) this.showCarrierDetailModal(names[idx]); } } },
            series: [{ name: 'Ventas', data: [] }],
            xaxis: { categories: [], axisBorder: { show: false }, axisTicks: { show: false }, labels: { style: { fontSize: '14px', fontWeight: 700, fontFamily: 'Inter, sans-serif', colors: labelColor } }, crosshairs: { show: false } },
            yaxis: { labels: { formatter: v => v >= 1000 ? '$' + (v / 1000).toFixed(1) + 'k' : '$' + Math.round(v), style: { fontSize: '13px', fontFamily: 'Inter, sans-serif', colors: mutedColor } } },
            colors: this._chartPalette.slice(0, 10),
            plotOptions: {
                bar: {
                    borderRadius: 16,
                    borderRadiusApplication: 'end',
                    columnWidth: '52%',
                    distributed: true,
                    dataLabels: { position: 'top', maxItems: 8 },
                    colors: {
                        backgroundBarColors: [theme === 'dark' ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.10)'],
                        backgroundBarOpacity: 1,
                        backgroundBarRadius: 14
                    }
                }
            },
            fill: { type: 'solid' },
            dataLabels: {
                enabled: true,
                formatter: function(val) {
                    const total = window.Dashboard?.barTotal || 0;
                    const pct = total > 0 ? ((val / total) * 100).toFixed(1) : 0;
                    return '$' + Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '\n' + pct + '%';
                },
                style: { fontSize: '13px', fontWeight: 800, fontFamily: 'Inter, sans-serif', colors: [labelColor] },
                offsetY: -22,
                dropShadow: { enabled: true, top: 1, left: 0, blur: 3, color: '#000000', opacity: 0.30 }
            },
            tooltip: {
                custom: ({ series, seriesIndex, dataPointIndex, w }) => {
                    const val = series[seriesIndex][dataPointIndex];
                    const name = (w.globals.categories || [])[dataPointIndex] || '';
                    const total = window.Dashboard?.barTotal || 0;
                    const pct = total > 0 ? ((val / total) * 100).toFixed(1) : '0';
                    const color = (w.globals.colors || [])[dataPointIndex] || '#7c3aed';
                    return '<div class="dash-bar-tip">' +
                        '<div class="dash-bar-tip-head"><span class="dash-bar-tip-dot" style="background:' + color + '"></span><div class="dash-bar-tip-name">' + name + '</div></div>' +
                        '<div class="dash-bar-tip-val">$' + Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</div>' +
                        '<div class="dash-bar-tip-track"><span style="width:' + pct + '%;background:' + color + '"></span></div>' +
                        '<div class="dash-bar-tip-pct">' + pct + '% del total</div>' +
                        '</div>';
                }
            },
            grid: { borderColor: theme === 'dark' ? '#334155' : '#e2e8f0', strokeDashArray: 5, padding: { top: 40, left: 8, right: 8, bottom: 0 } },
            dropShadow: { enabled: true, top: 4, left: 0, blur: 8, color: '#000000', opacity: 0.12 },
            states: {
                hover: { filter: { type: 'lighten', value: 0.06 } },
                active: { filter: { type: 'lighten', value: 0.04 } }
            },
            theme: { mode: theme },
            responsive: [{ breakpoint: 768, options: { dataLabels: { enabled: false, style: { fontSize: '12px' } } } }]
        };

        const donutEl = document.getElementById('dash-donut-chart');
        const incedeEl = document.getElementById('dash-incede-chart');
        const barEl = document.getElementById('dash-bar-chart');

        if (donutEl) this.charts.donut = new ApexCharts(donutEl, donutOptions);

        /* ── Dalse vs Incede chart (donut) ── */
        if (incedeEl) {
            const incedeOptions = {
                chart: { background: 'transparent', type: 'donut', fontFamily: 'Inter, sans-serif', height: 380, sparkline: { enabled: false }, animations: { enabled: true, speed: 900, animateGradually: { enabled: true, delay: 120 } }, dropShadow: { enabled: true, top: 10, left: 0, blur: 18, color: theme === 'dark' ? '#000000' : '#06b6d4', opacity: theme === 'dark' ? 0.38 : 0.15 }, events: { dataPointSelection: (e, c, config) => { const idx = config.dataPointIndex; if (idx === 0) this.showDetailModal('dalse'); else if (idx === 1) this.showIncedeDetailModal(); } } },
                series: [0, 0],
                labels: ['Dalse', 'Incede'],
                colors: ['#8B5CF6', '#F59E0B'],
                fill: { type: 'gradient', gradient: { shade: 'dark', type: 'diagonal2', gradientToColors: ['#7C3AED', '#F97316'], opacityFrom: 1, opacityTo: 0.9, stops: [0, 100] } },
                plotOptions: {
                    pie: {
                        customScale: 1.04,
                        donut: {
                            size: '74%',
                            labels: {
                                show: true,
                                name: { show: true, fontSize: '14px', fontWeight: 700, fontFamily: 'Inter, sans-serif', color: mutedColor },
                                value: { show: true, fontSize: '22px', fontWeight: 800, fontFamily: 'Inter, sans-serif', color: labelColor, formatter: v => '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
                                total: { show: true, label: 'Total', fontSize: '13px', fontWeight: 700, fontFamily: 'Inter, sans-serif', color: mutedColor, formatter: () => '$0' }
                            }
                        }
                    }
                },
            stroke: { width: 5, colors: [theme === 'dark' ? '#0f172a' : '#ffffff'] },
            states: {
                hover: {
                    filter: {
                        type: 'lighten',
                        value: 0.08
                    }
                }
            },
                dataLabels: { enabled: true, formatter: v => v.toFixed(1) + '%', style: { fontSize: '14px', fontWeight: 700, fontFamily: 'Inter, sans-serif' }, dropShadow: { enabled: true, top: 1, left: 0, blur: 3, color: '#000000', opacity: 0.28 } },
                legend: { position: 'bottom', fontSize: '14px', fontWeight: 600, fontFamily: 'Inter, sans-serif', labels: { colors: labelColor }, markers: { size: 8, strokeWidth: 0 } },
                tooltip: { y: { formatter: v => '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }, style: { fontSize: '13px', fontFamily: 'Inter, sans-serif' } },
                theme: { mode: theme },
                responsive: [{ breakpoint: 768, options: { chart: { height: 320 }, legend: { position: 'bottom', fontSize: '13px' }, dataLabels: { style: { fontSize: '12px' } } } }]
            };
            this.charts.incede = new ApexCharts(incedeEl, incedeOptions);
        }

        if (barEl) this.charts.bar = new ApexCharts(barEl, barOptions);

        /* ── Vendedor chart (horizontal bar, top 10) ── */
        const vendedorEl = document.getElementById('dash-vendedor-chart');
        if (vendedorEl) {
            const vendedorOptions = {
                chart: { background: 'transparent', type: 'bar', fontFamily: 'Inter, sans-serif', toolbar: { show: false }, events: { dataPointSelection: (e, c, config) => { const idx = config.dataPointIndex; const names = window.Dashboard?._vendedorChartNames || []; if (names[idx]) this.showVendedorDetailModal(names[idx]); } } },
                series: [{ name: 'Ventas', data: [] }],
                plotOptions: {
                    bar: {
                        borderRadius: 12,
                        borderRadiusApplication: 'end',
                        horizontal: true,
                        barHeight: '58%',
                        distributed: true,
                        colors: {
                            backgroundBarColors: [theme === 'dark' ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.09)'],
                            backgroundBarOpacity: 1,
                            backgroundBarRadius: 12
                        },
                        dataLabels: { position: 'top', maxItems: 10 }
                    }
                },
                xaxis: { categories: [], axisBorder: { show: false }, axisTicks: { show: false }, labels: { formatter: v => v >= 1000 ? '$' + (v / 1000).toFixed(1) + 'k' : '$' + Math.round(v), style: { fontSize: '13px', fontFamily: 'Inter, sans-serif' } } },
                yaxis: { labels: { style: { fontSize: '13px', fontWeight: 700, fontFamily: 'Inter, sans-serif', colors: labelColor } } },
                colors: this._chartPalette.slice(0, 10),
                fill: { type: 'solid' },
                dropShadow: { enabled: true, top: 4, left: 0, blur: 9, color: '#000000', opacity: theme === 'dark' ? 0.42 : 0.16 },
                dataLabels: {
                    enabled: true,
                    formatter: v => v > 0 ? '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '',
                    style: { fontSize: '12px', fontWeight: 700, fontFamily: 'Inter, sans-serif', colors: [labelColor] },
                    offsetX: 6,
                    dropShadow: { enabled: false }
                },
                tooltip: { y: { formatter: v => '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) } },
                grid: { borderColor: theme === 'dark' ? '#334155' : '#e2e8f0', strokeDashArray: 4, padding: { right: 80, left: 10 } },
                theme: { mode: theme },
                responsive: [{ breakpoint: 768, options: { chart: { height: 380 }, dataLabels: { style: { fontSize: '11px' } } } }]
            };
            this.charts.vendedor = new ApexCharts(vendedorEl, vendedorOptions);
        }

        /* ── Zona chart (horizontal bar, top 10) ── */
        const zonaEl = document.getElementById('dash-zona-chart');
        if (zonaEl) {
            const zonaOptions = {
                chart: { background: 'transparent', type: 'bar', fontFamily: 'Inter, sans-serif', toolbar: { show: false }, events: { dataPointSelection: (e, c, config) => { const idx = config.dataPointIndex; const names = window.Dashboard?._zonaChartNames || []; if (names[idx]) this.showZonaDetailModal(names[idx]); } } },
                series: [{ name: 'Ventas', data: [] }],
                plotOptions: {
                    bar: {
                        borderRadius: 12,
                        borderRadiusApplication: 'end',
                        horizontal: true,
                        barHeight: '58%',
                        distributed: true,
                        colors: {
                            backgroundBarColors: [theme === 'dark' ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.09)'],
                            backgroundBarOpacity: 1,
                            backgroundBarRadius: 12
                        },
                        dataLabels: { position: 'top', maxItems: 10 }
                    }
                },
                xaxis: { categories: [], axisBorder: { show: false }, axisTicks: { show: false }, labels: { formatter: v => v >= 1000 ? '$' + (v / 1000).toFixed(1) + 'k' : '$' + Math.round(v), style: { fontSize: '13px', fontFamily: 'Inter, sans-serif' } } },
                yaxis: { labels: { style: { fontSize: '13px', fontWeight: 700, fontFamily: 'Inter, sans-serif', colors: labelColor } } },
                colors: this._chartPalette.slice(0, 10),
                fill: { type: 'solid' },
                dropShadow: { enabled: true, top: 4, left: 0, blur: 9, color: '#000000', opacity: theme === 'dark' ? 0.42 : 0.16 },
                dataLabels: {
                    enabled: true,
                    formatter: v => v > 0 ? '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '',
                    style: { fontSize: '12px', fontWeight: 700, fontFamily: 'Inter, sans-serif', colors: [labelColor] },
                    offsetX: 6,
                    dropShadow: { enabled: false }
                },
                tooltip: { y: { formatter: v => '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) } },
                grid: { borderColor: theme === 'dark' ? '#334155' : '#e2e8f0', strokeDashArray: 4, padding: { right: 80, left: 10 } },
                theme: { mode: theme },
                responsive: [{ breakpoint: 768, options: { chart: { height: 380 }, dataLabels: { style: { fontSize: '11px' } } } }]
            };
            this.charts.zona = new ApexCharts(zonaEl, zonaOptions);
        }

        /* ── Acumulado por Vendedor chart (pie) ── */
        const acumEl = document.getElementById('dash-acum-chart');
        if (acumEl) {
            const acumOptions = {
                chart: { background: 'transparent', type: 'pie', fontFamily: 'Inter, sans-serif', height: 494, toolbar: { show: false }, events: { dataPointSelection: (e, c, config) => { const idx = config.dataPointIndex; const names = window.Dashboard._acumChartNames || []; if (names[idx]) this.showVendedorDetailModal(names[idx]); } } },
                series: [],
                labels: [],
                colors: this._chartPalette.slice(),
                fill: { type: 'solid' },
                stroke: { width: 2, colors: [theme === 'dark' ? '#0f172a' : '#ffffff'] },
                dropShadow: { enabled: true, top: 8, left: 0, blur: 16, color: theme === 'dark' ? '#000000' : '#7c3aed', opacity: theme === 'dark' ? 0.42 : 0.18 },
                plotOptions: {
                    pie: {
                        expandOnClick: true,
                        dataLabels: { offset: -10, minAngleToShowLabel: 8 }
                    }
                },
                dataLabels: {
                    enabled: true,
                    formatter: (v, opts) => {
                        const series = opts.w.config.series;
                        const total = series.reduce((a, b) => a + b, 0);
                        return total > 0 ? ((series[opts.seriesIndex] / total) * 100).toFixed(1) + '%' : '0%';
                    },
                    style: { fontSize: '13px', fontWeight: 700, fontFamily: 'Inter, sans-serif' },
                    dropShadow: { enabled: false }
                },
                legend: {
                    position: 'bottom',
                    fontSize: '13px',
                    fontWeight: 700,
                    fontFamily: 'Inter, sans-serif',
                    labels: { colors: labelColor },
                    itemMargin: { horizontal: 10, vertical: 7 },
                    formatter: (name, opts) => name + ' · ' + this.formatMoney(opts.w.config.series[opts.seriesIndex] || 0)
                },
                tooltip: { y: { formatter: v => '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) } },
                theme: { mode: theme },
                responsive: [{ breakpoint: 768, options: { chart: { height: 300 }, legend: { fontSize: '11px' } } }]
            };
            this.charts.acum = new ApexCharts(acumEl, acumOptions);
        }

        /* ── Trend chart (evolución mensual) ── */
        const trendEl = document.getElementById('dash-trend-chart');
        if (trendEl) {
            const trendOptions = {
                chart: { background: 'transparent', type: 'line', fontFamily: 'Inter, sans-serif', height: window.innerWidth <= 768 ? 460 : 420, toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: true, speed: 950, dynamicAnimation: { enabled: true, speed: 550 } }, dropShadow: { enabled: true, top: 6, left: 0, blur: 12, color: theme === 'dark' ? '#000000' : '#7c3aed', opacity: theme === 'dark' ? 0.45 : 0.20 } },
                series: [
                    { name: 'Total', type: 'column', data: [] },
                    { name: 'Contado', type: 'line', data: [] },
                    { name: 'Crédito', type: 'line', data: [] }
                ],
                colors: ['#4F46E5', '#22C55E', '#F59E0B'],
                plotOptions: {
                    bar: {
                        borderRadius: 10,
                        borderRadiusApplication: 'end',
                        columnWidth: '52%',
                        dataLabels: { position: 'top' }
                    }
                },
                fill: { type: ['gradient', 'solid', 'solid'], gradient: { shade: 'dark', type: 'vertical', opacityFrom: 0.92, opacityTo: 0.55, stops: [0, 100] }, opacity: [0.92, 1, 1] },
                stroke: { curve: 'smooth', width: [0, 2.5, 2.5], lineCap: 'round' },
                markers: { size: [0, 4, 4], strokeWidth: 2, strokeColors: theme === 'dark' ? '#0f172a' : '#ffffff', hover: { size: 6, sizeOffset: 2 } },
                xaxis: { categories: [], labels: { style: { colors: mutedColor, fontFamily: 'Inter, sans-serif' } } },
                yaxis: { labels: { formatter: v => '$' + Number(v || 0).toLocaleString('en-US'), style: { colors: labelColor, fontFamily: 'Inter, sans-serif' } } },
                grid: { borderColor: theme === 'dark' ? '#334155' : '#e2e8f0', strokeDashArray: 6, padding: { top: 28, left: 10, right: 14 } },
                legend: { position: 'top', horizontalAlign: 'right', labels: { colors: labelColor }, fontFamily: 'Inter, sans-serif', fontWeight: 600, markers: { size: 7, strokeWidth: 0, offsetX: -2 } },
                dataLabels: {
                    enabled: false
                },
                tooltip: { y: { formatter: v => '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) } },
                theme: { mode: theme }
            };
            this.charts.trend = new ApexCharts(trendEl, trendOptions);
        }

        const renderJobs = Object.values(this.charts)
            .filter(c => c && typeof c.render === 'function')
            .map(c => c.render());
        await Promise.all(renderJobs);
        if (this._renderToken !== renderToken) return;

        this.chartInit = true;
        this._chartsLoading = false;

        // — Mobile resize handling: ResizeObserver + orientationchange
        const _debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
        const _handleChartResize = _debounce(() => {
            this._resizeCharts();
            setTimeout(() => this._renderTrendLabels(), 260);
        }, 120);
        if (window.ResizeObserver) {
            const roTarget = document.querySelector('.dash') || document.getElementById('content-area');
            if (roTarget) {
                this._dashRO = new ResizeObserver(_handleChartResize);
                this._dashRO.observe(roTarget);
            }
        }
        window.addEventListener('orientationchange', _handleChartResize, { passive: true });
        window.addEventListener('resize', _handleChartResize, { passive: true });
        this._handleChartResize = _handleChartResize;

        this.themeObserver = new MutationObserver(() => {
            this.applyChartTheme();
        });
        this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    },

    updateCharts(data) {
        if (!this.chartInit) return;

        if (data.donut) {
            const total = data.donut.contado + data.donut.credito;
            const count = (data.donut.contadoCount || 0) + (data.donut.creditoCount || 0);
            this._setChartTotal('dash-donut-chart-total', total, count);
            if (this.charts.donut) this.charts.donut.updateOptions({
                series: [data.donut.contado, data.donut.credito],
                plotOptions: {
                    pie: { donut: { labels: { total: { formatter: () => this._moneyFull(total) } } } }
                }
            });
        }

        if (data.incede) {
            const incedeTotal = data.incede.dalse + data.incede.incede;
            this._setChartTotal('dash-incede-chart-total', incedeTotal, (data.incede.dalseCount || 0) + (data.incede.incedeCount || 0));
            if (this.charts.incede) this.charts.incede.updateOptions({
                series: [data.incede.dalse, data.incede.incede],
                plotOptions: {
                    pie: { donut: { labels: { total: { formatter: () => this._moneyFull(incedeTotal) } } } }
                }
            });
        }

        if (data.bar && data.bar.data) {
            const total = data.bar.data.reduce((a, b) => a + b, 0);
            this._setChartTotal('dash-bar-chart-total', total, data.bar.count);
            if (this.charts.bar) {
            const rawMax = Math.max(...data.bar.data, 0);
            const target = rawMax * 1.15;
            const pow = Math.pow(10, Math.floor(Math.log10(target > 0 ? target : 1)));
            const step = [1, 2, 2.5, 5, 10].map(m => m * pow).find(c => c >= target) || pow * 10;
            const barMax = step;
            window.Dashboard.barTotal = total;
            window.Dashboard._barChartNames = data.bar.categories;
            const carrierColors = this._chartBrandColors;
            const palette = this._chartPalette;
            const barColors = data.bar.categories.map((n, i) => carrierColors[n] || palette[i % palette.length]);
            const barHeight = Math.max(448, data.bar.categories.length * 145);
            this.charts.bar.updateOptions({
                chart: { height: barHeight },
                colors: barColors,
                fill: { type: 'solid' },
                xaxis: { categories: data.bar.categories },
                yaxis: { min: 0, max: barMax || 10, tickAmount: 5, forceNiceScale: false },
                series: [{ data: data.bar.data }]
            });
            }
        }

        if (data.vendedor) {
            const vdata = data.vendedor.categories.map((name, i) => Math.round(data.vendedor.data[i]));
            const totalVendedor = vdata.reduce((a, b) => a + b, 0);
            this._setChartTotal('dash-vendedor-chart-total', totalVendedor, data.vendedor.count);
            window.Dashboard._vendedorChartNames = data.vendedor.categories;
            if (this.charts.vendedor) this.charts.vendedor.updateOptions({
                xaxis: { categories: data.vendedor.categories },
                series: [{ data: vdata }]
            });
        }

        if (data.zona) {
            const zdata = data.zona.categories.map((name, i) => Math.round(data.zona.data[i]));
            const totalZona = zdata.reduce((a, b) => a + b, 0);
            this._setChartTotal('dash-zona-chart-total', totalZona, data.zona.count);
            window.Dashboard._zonaChartNames = data.zona.categories;
            if (this.charts.zona) this.charts.zona.updateOptions({
                xaxis: { categories: data.zona.categories },
                series: [{ data: zdata }]
            });
        }
    },
});
