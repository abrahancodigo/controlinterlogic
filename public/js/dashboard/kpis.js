// ===================================
// Dashboard - KPIs, insights, tabs, panels & dimension filters
// ===================================

Object.assign(Dashboard, {
    /* ── KPI + Insights templates ── */
    _kpiIcon(name) {
        const c = 'width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
        if (name === 'total') return `<svg ${c}><path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`;
        if (name === 'contado') return `<svg ${c}><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>`;
        if (name === 'credito') return `<svg ${c}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;
        if (name === 'dalse') return `<svg ${c}><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>`;
        return `<svg ${c}><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.3 7 12 12 20.7 7"/><line x1="12" y1="22" x2="12" y2="12"/></svg>`;
    },

    _kpiDefs() {
        return [
            { key: 'total', label: 'Total Ventas' },
            { key: 'contado', label: 'Contado' },
            { key: 'credito', label: 'Crédito' },
            { key: 'dalse', label: 'Dalse' },
            { key: 'incede', label: 'Incede' }
        ];
    },

    _renderKpiGrid() {
        const grid = document.getElementById('dash-kpi-grid');
        if (!grid || grid.dataset.built) return;
        grid.dataset.built = '1';
        grid.innerHTML = this._kpiDefs().map(d => `
            <div class="dash-kpi-card dash-kpi-loading${d.key === 'total' ? ' dash-kpi-total-card' : ''}" data-kpi="${d.key}" style="cursor:pointer;">
                <div class="dash-kpi-head${d.key === 'total' ? ' dash-kpi-total-head' : ''}">
                    <div class="dash-kpi-icon dash-kpi-icon-${d.key}">${this._kpiIcon(d.key)}</div>
                    ${d.key === 'total' ? `<div class="dash-kpi-label dash-kpi-total-label">${d.label}</div>` : ''}
                    <div class="dash-kpi-delta" id="dash-${d.key}-delta"></div>
                </div>
                <div class="dash-kpi-body">
                    ${d.key !== 'total' ? `<div class="dash-kpi-label">${d.label}</div>` : ''}
                    <div class="dash-kpi-value${d.key === 'total' ? ' dash-kpi-total-value' : ''}" id="dash-${d.key}-monto">$0</div>
                    ${d.key === 'total'
                        ? `<div class="dash-kpi-total-details"><div class="dash-kpi-meta" id="dash-${d.key}-count">0 entregas</div><div class="dash-kpi-sub" id="dash-${d.key}-sub"></div></div>`
                        : `<div class="dash-kpi-meta" id="dash-${d.key}-count">0 entregas</div><div class="dash-kpi-sub" id="dash-${d.key}-sub"></div>`}
                </div>
            </div>`).join('');
        if (!grid.dataset.bound) {
            grid.dataset.bound = '1';
            grid.addEventListener('click', e => {
                const card = e.target.closest('[data-kpi]');
                if (!card) return;
                const k = card.dataset.kpi;
                if (k === 'incede') this.showIncedeDetailModal();
                else this.showDetailModal(k);
            });
        }
    },

    _periodLabel() {
        try { return this.formatDateShort(this.fechaInicio) + ' – ' + this.formatDateShort(this.fechaFin); } catch (e) { return ''; }
    },

    _updateRangeLabel() {
        const el = document.getElementById('dash-range-label');
        if (el && this.fechaInicio && this.fechaFin) el.textContent = this._periodLabel();
    },

    _insightIcon(name) {
        const c = 'width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
        if (name === 'flame') return `<svg ${c}><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>`;
        if (name === 'trend-up') return `<svg ${c}><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`;
        if (name === 'trend-down') return `<svg ${c}><polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/><polyline points="16 17 22 17 22 11"/></svg>`;
        if (name === 'trophy') return `<svg ${c}><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`;
        if (name === 'alert') return `<svg ${c}><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`;
        return `<svg ${c}><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>`;
    },

    renderInsights(ctx) {
        const box = document.getElementById('dash-insights');
        if (!box) return;
        const items = [];
        const best = Object.entries(ctx.dailyStats).sort((a, b) => b[1].total - a[1].total)[0];
        if (best) items.push({ icon: this._insightIcon('flame'), cls: 'up', title: 'Mejor día', text: best[1].label + ' · ' + this.formatMoney(best[1].total) });
        if (ctx.deltas && ctx.deltas.total != null) {
            const up = ctx.deltas.total >= 0;
            items.push({ icon: this._insightIcon(up ? 'trend-up' : 'trend-down'), cls: up ? 'up' : 'down', title: 'Vs anterior', text: (up ? '+' : '') + ctx.deltas.total.toFixed(1) + '%' });
        }
        const topV = Object.entries(ctx.vendedorStats).filter(([n]) => n && n !== 'Sin vendedor').sort((a, b) => b[1].monto - a[1].monto)[0];
        if (topV) items.push({ icon: this._insightIcon('trophy'), cls: 'info', title: 'Top vendedor', text: topV[0] + ' · ' + this.formatMoney(topV[1].monto) });
        const credShare = ctx.stats.total > 0 ? (ctx.stats.credito / ctx.stats.total) * 100 : 0;
        items.push({ icon: this._insightIcon(credShare >= 60 ? 'alert' : 'card'), cls: credShare >= 60 ? 'warn' : 'info', title: 'Crédito del total', text: credShare.toFixed(0) + '% del total' });
        box.innerHTML = items.map(i => '<div class="dash-insight dash-insight-' + i.cls + '"><span class="dash-insight-icon">' + i.icon + '</span><div><div class="dash-insight-title">' + i.title + '</div><div class="dash-insight-text">' + this._escapeHtml(i.text) + '</div></div></div>').join('');
    },

    _setupTabs() {
        const tabs = document.querySelectorAll('.dash-tab');
        const panels = document.querySelectorAll('.dash-tabpanel');
        if (!tabs.length) return;
        const active = document.querySelector('.dash-tab.active')?.dataset.tab || 'resumen';
        tabs.forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === active)));
        panels.forEach(p => { p.hidden = p.dataset.panel !== active; });
        tabs.forEach(t => {
            t.addEventListener('click', () => {
                tabs.forEach(x => { x.classList.remove('active'); x.setAttribute('aria-selected', 'false'); });
                t.classList.add('active');
                t.setAttribute('aria-selected', 'true');
                const name = t.dataset.tab;
                panels.forEach(p => { p.hidden = p.dataset.panel !== name; });
                if (name === 'tendencia') this._loadMonthlyTrend();
                else this._renderPanels();
                requestAnimationFrame(() => this._resizeCharts(true));
            });
            t.addEventListener('keydown', e => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.preventDefault();
                const list = [...tabs];
                const next = (list.indexOf(t) + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
                list[next].focus();
                list[next].click();
            });
        });
    },

    _resizeCharts(force) {
        /* updateOptions({}) forzaba un re-render completo de cada gráfico y el
           ResizeObserver lo realimentaba. Ahora solo reacciona a un cambio real
           de ancho. */
        const w = Math.round((document.getElementById('content-area') || {}).clientWidth || 0);
        if (!force && w === this._chartWidth) return;
        this._chartWidth = w;
        Object.values(this.charts).forEach(c => {
            if (!c) return;
            try { if (typeof c.resize === 'function') c.resize(); } catch (e) {}
        });
    },

    _rankState: { vendedor: false, zona: false, carrier: false, cliente: false, empresa: false, municipio: false },

    _setupRankToggles() {
        const map = [['dash-vendedor-toggle', 'vendedor'], ['dash-zona-toggle', 'zona'], ['dash-carrier-toggle', 'carrier'], ['dash-cliente-toggle', 'cliente'], ['dash-empresa-toggle', 'empresa'], ['dash-municipio-toggle', 'municipio']];
        map.forEach(([id, key]) => {
            const btn = document.getElementById(id);
            if (!btn || btn.dataset.bound) return;
            btn.dataset.bound = '1';
            btn.addEventListener('click', () => {
                this._rankState[key] = !this._rankState[key];
                btn.textContent = this._rankState[key] ? 'Ver menos' : 'Ver todos';
                this.computeAndRender();
            });
        });
    },

    _rankDeltaHtml(name, kind) {
        const d = (this._dimDeltas && this._dimDeltas[kind] && this._dimDeltas[kind][name]);
        if (d == null) return '';
        const up = d >= 0;
        return `<span class="dash-rank-delta ${up ? 'up' : 'down'}" title="Vs periodo anterior">${up ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}%</span>`;
    },

    _computeFromSummary() {
        const s = this._summary.cur;
        const p = this._summary.prev;
        const stats = Object.assign({ totalCount: 0, contadoCount: 0, creditoCount: 0, dalseCount: 0, incedeCount: 0 }, s.stats || {});
        const dims = (s.dims) || {};
        const carrierStats = dims.carrier || {};
        const vendedorStats = dims.vendedor || {};
        const zonaStats = dims.zona || {};
        const clienteStats = dims.cliente || {};
        const empresaStats = dims.empresa || {};
        const municipioStats = dims.municipio || {};
        const matriz = s.matriz || {};
        const dailyStats = {};
        Object.keys(s.daily || {}).forEach(dk => {
            const d = s.daily[dk];
            const parts = dk.split('-').map(Number);
            const fec = new Date(parts[0], parts[1] - 1, parts[2]);
            dailyStats[dk] = {
                label: this.formatDateShort(fec), total: d.total || 0, totalCount: d.totalCount || 0,
                contado: d.contado || 0, contadoCount: d.contadoCount || 0, credito: d.credito || 0, creditoCount: d.creditoCount || 0,
                dalse: d.dalse || 0, incede: d.incede || 0
            };
        });
        const operational = s.operational || { pending: 0, delivered: 0 };
        const pendingEl = document.getElementById('home-pending');
        const deliveredEl = document.getElementById('home-delivered');
        if (pendingEl) pendingEl.textContent = String(operational.pending || 0);
        if (deliveredEl) deliveredEl.textContent = String(operational.delivered || 0);
        const scope = document.getElementById('home-scope');
        if (scope) scope.textContent = 'Período: ' + this.formatDateShort(this.fechaInicio) + ' — ' + this.formatDateShort(this.fechaFin);
        this._activeRecords = [];

        const prevStats = (p && p.stats) || { total: 0, contado: 0, credito: 0, dalse: 0, incede: 0 };
        const prevDims = (p && p.dims) || {};
        const toMontoMap = obj => {
            const out = {};
            Object.keys(obj || {}).forEach(k => { out[k] = (obj[k] && obj[k].monto) || 0; });
            return out;
        };
        const prevV = toMontoMap(prevDims.vendedor);
        const prevZ = toMontoMap(prevDims.zona);
        const prevC = toMontoMap(prevDims.carrier);
        this._dimDeltas = {
            vendedor: this._dimPct(toMontoMap(vendedorStats), prevV),
            zona: this._dimPct(toMontoMap(zonaStats), prevZ),
            carrier: this._dimPct(toMontoMap(carrierStats), prevC)
        };
        const curRiesgo = {};
        Object.keys(clienteStats).forEach(k => { if (k && k !== 'Sin cliente') curRiesgo[k] = clienteStats[k].monto || 0; });
        const prevRiesgo = {};
        const prevCliente = prevDims.cliente || {};
        Object.keys(prevCliente).forEach(k => { if (k && k !== 'Sin cliente') prevRiesgo[k] = prevCliente[k].monto || 0; });
        this._riesgoData = { curRiesgo, prevRiesgo };
        this._totalsCache = {
            cur: { total: stats.total || 0, contado: stats.contado || 0, credito: stats.credito || 0, dalse: stats.dalse || 0, incede: stats.incede || 0 },
            prev: { total: prevStats.total || 0, contado: prevStats.contado || 0, credito: prevStats.credito || 0, dalse: prevStats.dalse || 0, incede: prevStats.incede || 0 }
        };

        const carrierNames = Object.entries(carrierStats)
            .sort((a, b) => (b[1].monto || 0) - (a[1].monto || 0))
            .map(([name]) => name);
        const carrierBarData = carrierNames.map(name => Math.round((carrierStats[name] && carrierStats[name].monto) || 0));

        this.updateKpiCards(stats);
        const vendedorNames = Object.entries(vendedorStats).sort((a, b) => (b[1].monto || 0) - (a[1].monto || 0)).map(([n]) => n);
        const zonaNames = Object.entries(zonaStats).sort((a, b) => (b[1].monto || 0) - (a[1].monto || 0)).map(([n]) => n);
        const topVendedorChart = vendedorNames.slice(0, 10);
        const topZonaChart = zonaNames.slice(0, 10);
        const topCarrierChart = carrierNames.slice(0, DASH_CHART_BARS_MAX);
        this.updateCharts({
            donut: { contado: Math.round(stats.contado || 0), credito: Math.round(stats.credito || 0), contadoCount: stats.contadoCount || 0, creditoCount: stats.creditoCount || 0 },
            incede: { dalse: Math.round(stats.dalse || 0), incede: Math.round(stats.incede || 0), dalseCount: stats.dalseCount || 0, incedeCount: stats.incedeCount || 0, total: stats.totalCount || 0 },
            bar: { categories: topCarrierChart, data: carrierBarData.slice(0, DASH_CHART_BARS_MAX), count: carrierNames.reduce((a, n) => a + ((carrierStats[n] && carrierStats[n].count) || 0), 0) },
            vendedor: { categories: topVendedorChart, data: topVendedorChart.map(n => Math.round(vendedorStats[n].monto || 0)), count: vendedorNames.reduce((a, n) => a + ((vendedorStats[n] && vendedorStats[n].count) || 0), 0) },
            zona: { categories: topZonaChart, data: topZonaChart.map(n => Math.round(zonaStats[n].monto || 0)), count: zonaNames.reduce((a, n) => a + ((zonaStats[n] && zonaStats[n].count) || 0), 0) }
        });
        this._agg = { vendedor: vendedorStats, zona: zonaStats, carrier: carrierStats, cliente: clienteStats, empresa: empresaStats, municipio: municipioStats, daily: dailyStats, matriz, stats };
        this._renderPanels();
        const badge = document.getElementById('dash-dia-resumen');
        if (badge) badge.textContent = Object.keys(dailyStats).length + ' días';
        this._metaMonthKey = this._monthKeyFromDate(this.fechaFin);
        this._metaMonthKeySel = this._metaMonthKey;
        const rb = document.getElementById('dash-resumen-count');
        if (rb) rb.textContent = (s.recordCount || 0) + ' registros';
        this._computeRiesgo();
        const cur = this._totalsCache.cur;
        const prev = this._totalsCache.prev;
        const pct = (c, pr) => pr !== 0 ? ((c - pr) / Math.abs(pr) * 100) : null;
        this.renderInsights({ stats, dailyStats, vendedorStats, zonaStats, carrierStats, deltas: { total: pct(cur.total, prev.total) } });
        this._updateRangeLabel();
        const pillTotal = document.getElementById('dash-float-pill-total');
        const pillCount = document.getElementById('dash-float-pill-count');
        if (pillTotal) pillTotal.textContent = this.formatMoney(stats.total || 0);
        if (pillCount) pillCount.textContent = `${stats.totalCount || 0} ent.`;
        this._fitKpiValues();
        const trendPanel = document.querySelector('.dash-tabpanel[data-panel="tendencia"]');
        if (trendPanel && trendPanel.hidden === false) this._loadMonthlyTrend();
        else this._trendKey = null;
    },

    computeAndRender() {
        if (this._summaryMode && this._summary) {
            this._computeFromSummary();
            return;
        }
        const operational = this.records.filter(r => r.anulado !== true && r.doc !== 'NC');
        const delivered = operational.filter(r => r.entregado === true).length;
        const pendingEl = document.getElementById('home-pending');
        const deliveredEl = document.getElementById('home-delivered');
        if (pendingEl) pendingEl.textContent = String(operational.length - delivered);
        if (deliveredEl) deliveredEl.textContent = String(delivered);
        const scope = document.getElementById('home-scope');
        if (scope) scope.textContent = (this._truncated ? 'Conteo parcial · ' : '') + 'Período: ' + this.formatDateShort(this.fechaInicio) + ' — ' + this.formatDateShort(this.fechaFin);
        const records = this._activeRecords = this._applyDimFilters(this.records);
        let stats = { total: 0, totalCount: 0, contado: 0, contadoCount: 0, credito: 0, creditoCount: 0, dalse: 0, dalseCount: 0, incede: 0, incedeCount: 0 };
        const carrierStats = {};
        const dailyStats = {};
        const vendedorStats = {};
        const zonaStats = {};
        const matriz = {};
        const clienteStats = {};
        const empresaStats = {};
        const municipioStats = {};

        records.forEach(r => {
            const m = signedAmount(r, 'venta');
            const isNc = r.doc === 'NC';
            const cond = (r.condicionPago || '').toLowerCase().trim();
            const isContado = cond === 'contado';
            const isCredito = cond === 'credito' || cond === 'crédito';
            const emp = (r.empresa || '').toUpperCase().trim();
            const ent = (r.entrega || 'Sin asignar').toUpperCase().trim();
            const vendedor = (r.vendedor || 'Sin vendedor').trim() || 'Sin vendedor';
            const zona = (r.departamento || r.zona || 'Sin departamento').trim() || 'Sin departamento';
            const fec = r.fecha ? r.fecha.toDate() : new Date();
            const dk = toDateKey(fec);
            const dl = this.formatDateShort(fec);

            stats.total += m;
            if (!isNc) stats.totalCount++;
            if (isContado) { stats.contado += m; if (!isNc) stats.contadoCount++; }
            else if (isCredito) { stats.credito += m; if (!isNc) stats.creditoCount++; }
            if (emp === 'DALSE') { stats.dalse += m; if (!isNc) stats.dalseCount++; }
            if (emp === 'INCEDE') { stats.incede += m; if (!isNc) stats.incedeCount++; }

            if (!carrierStats[ent]) carrierStats[ent] = { monto: 0, count: 0, contado: 0, credito: 0 };
            carrierStats[ent].monto += m;
            if (!isNc) carrierStats[ent].count++;
            if (isContado) carrierStats[ent].contado += m;
            else carrierStats[ent].credito += m;

            /* Vendedor aggregation */
            if (!vendedorStats[vendedor]) vendedorStats[vendedor] = { monto: 0, count: 0, contado: 0, credito: 0 };
            vendedorStats[vendedor].monto += m;
            if (!isNc) vendedorStats[vendedor].count++;
            if (isContado) vendedorStats[vendedor].contado += m;
            else if (isCredito) vendedorStats[vendedor].credito += m;

            /* Zona aggregation */
            if (!zonaStats[zona]) zonaStats[zona] = { monto: 0, count: 0, contado: 0, credito: 0 };
            zonaStats[zona].monto += m;
            if (!isNc) zonaStats[zona].count++;
            if (isContado) zonaStats[zona].contado += m;
            else if (isCredito) zonaStats[zona].credito += m;

            /* Matriz vendedor×zona */
            if (!matriz[vendedor]) matriz[vendedor] = {};
            if (!matriz[vendedor][zona]) matriz[vendedor][zona] = { monto: 0, count: 0, contado: 0, credito: 0 };
            matriz[vendedor][zona].monto += m;
            if (!isNc) matriz[vendedor][zona].count++;
            if (isContado) matriz[vendedor][zona].contado += m;
            else if (isCredito) matriz[vendedor][zona].credito += m;

            /* Cliente / Empresa / Municipio */
            const cli = (r.cliente || 'Sin cliente').trim() || 'Sin cliente';
            if (!clienteStats[cli]) clienteStats[cli] = { monto: 0, count: 0, contado: 0, credito: 0 };
            clienteStats[cli].monto += m; if (!isNc) clienteStats[cli].count++;
            if (isContado) clienteStats[cli].contado += m; else if (isCredito) clienteStats[cli].credito += m;

            const empN = (r.empresa || 'Sin empresa').trim() || 'Sin empresa';
            if (!empresaStats[empN]) empresaStats[empN] = { monto: 0, count: 0, contado: 0, credito: 0 };
            empresaStats[empN].monto += m; if (!isNc) empresaStats[empN].count++;
            if (isContado) empresaStats[empN].contado += m; else if (isCredito) empresaStats[empN].credito += m;

            const mun = (r.municipio || 'Sin municipio').trim() || 'Sin municipio';
            if (!municipioStats[mun]) municipioStats[mun] = { monto: 0, count: 0, contado: 0, credito: 0 };
            municipioStats[mun].monto += m; if (!isNc) municipioStats[mun].count++;
            if (isContado) municipioStats[mun].contado += m; else if (isCredito) municipioStats[mun].credito += m;

            if (!dailyStats[dk]) dailyStats[dk] = {
                label: dl, total: 0, totalCount: 0,
                contado: 0, contadoCount: 0, credito: 0, creditoCount: 0, dalse: 0, incede: 0
            };
            dailyStats[dk].total += m;
            if (!isNc) dailyStats[dk].totalCount++;
            if (isContado) { dailyStats[dk].contado += m; if (!isNc) dailyStats[dk].contadoCount++; }
            else if (isCredito) { dailyStats[dk].credito += m; if (!isNc) dailyStats[dk].creditoCount++; }
            if (emp === 'DALSE') dailyStats[dk].dalse += m;
            if (emp === 'INCEDE') dailyStats[dk].incede += m;
        });

        const curRiesgo = {};
        records.forEach(r => { const c = (r.cliente || '').trim(); if (c) curRiesgo[c] = (curRiesgo[c] || 0) + signedAmount(r, 'venta'); });
        const prevFiltered = this._applyDimFilters(this.prevRecords || []);
        const prevStats = { total: 0, contado: 0, credito: 0, dalse: 0, incede: 0 };
        const prevV = {}, prevZ = {}, prevC = {};
        const prevRiesgo = {};
        prevFiltered.forEach(r => {
            const m = signedAmount(r, 'venta');
            const cond = (r.condicionPago || '').toLowerCase().trim();
            const empP = (r.empresa || '').toUpperCase().trim();
            prevStats.total += m;
            if (cond === 'contado') prevStats.contado += m;
            else if (cond === 'credito' || cond === 'crédito') prevStats.credito += m;
            if (empP === 'DALSE') prevStats.dalse += m;
            if (empP === 'INCEDE') prevStats.incede += m;
            const vn = (r.vendedor || 'Sin vendedor').trim() || 'Sin vendedor';
            prevV[vn] = (prevV[vn] || 0) + m;
            const zn = (r.departamento || r.zona || 'Sin departamento').trim() || 'Sin departamento';
            prevZ[zn] = (prevZ[zn] || 0) + m;
            const cn = (r.entrega || 'Sin asignar').toUpperCase().trim();
            prevC[cn] = (prevC[cn] || 0) + m;
            const c = (r.cliente || '').trim();
            if (c) prevRiesgo[c] = (prevRiesgo[c] || 0) + m;
        });
        const toMontoMap = obj => {
            const out = {};
            Object.keys(obj).forEach(k => { out[k] = obj[k].monto; });
            return out;
        };
        this._dimDeltas = {
            vendedor: this._dimPct(toMontoMap(vendedorStats), prevV),
            zona: this._dimPct(toMontoMap(zonaStats), prevZ),
            carrier: this._dimPct(toMontoMap(carrierStats), prevC)
        };
        this._riesgoData = { curRiesgo, prevRiesgo };
        this._totalsCache = {
            cur: { total: stats.total, contado: stats.contado, credito: stats.credito, dalse: stats.dalse, incede: stats.incede },
            prev: prevStats
        };

        const carrierNames = Object.entries(carrierStats)
            .sort((a, b) => b[1].monto - a[1].monto)
            .map(([name]) => name);
        const carrierBarData = carrierNames.map(name =>
            Math.round((carrierStats[name] && carrierStats[name].monto) || 0)
        );

        this.updateKpiCards(stats);
        const vendedorNames = Object.entries(vendedorStats).sort((a, b) => b[1].monto - a[1].monto).map(([n]) => n);
        const zonaNames = Object.entries(zonaStats).sort((a, b) => b[1].monto - a[1].monto).map(([n]) => n);
        /* A los gráficos solo les llega lo que cabe en pantalla: ApexCharts con
           cientos de categorías bloqueaba el hilo y luego se sobreescribía. */
        const topVendedorChart = vendedorNames.slice(0, 10);
        const topZonaChart = zonaNames.slice(0, 10);
        const topCarrierChart = carrierNames.slice(0, DASH_CHART_BARS_MAX);
        this.updateCharts({
            donut: { contado: Math.round(stats.contado), credito: Math.round(stats.credito), contadoCount: stats.contadoCount, creditoCount: stats.creditoCount },
            incede: { dalse: Math.round(stats.dalse), incede: Math.round(stats.incede), dalseCount: stats.dalseCount, incedeCount: stats.incedeCount, total: stats.totalCount },
            bar: { categories: topCarrierChart, data: carrierBarData.slice(0, DASH_CHART_BARS_MAX), count: carrierNames.reduce((a, n) => a + ((carrierStats[n] && carrierStats[n].count) || 0), 0) },
            vendedor: { categories: topVendedorChart, data: topVendedorChart.map(n => Math.round(vendedorStats[n].monto)), count: vendedorNames.reduce((a, n) => a + ((vendedorStats[n] && vendedorStats[n].count) || 0), 0) },
            zona: { categories: topZonaChart, data: topZonaChart.map(n => Math.round(zonaStats[n].monto)), count: zonaNames.reduce((a, n) => a + ((zonaStats[n] && zonaStats[n].count) || 0), 0) }
        });
        /* Solo se pinta la pestaña visible: antes cada render construía las 10
           pestañas (decenas de miles de nodos ocultos) de golpe. */
        this._agg = { vendedor: vendedorStats, zona: zonaStats, carrier: carrierStats, cliente: clienteStats, empresa: empresaStats, municipio: municipioStats, daily: dailyStats, matriz, stats };
        this._renderPanels();
        const badge = document.getElementById('dash-dia-resumen');
        if (badge) badge.textContent = Object.keys(dailyStats).length + ' días';
        this._metaMonthKey = this._monthKeyFromDate(this.fechaFin);
        this._metaMonthKeySel = this._metaMonthKey;
        const rb = document.getElementById('dash-resumen-count');
        if (rb) rb.textContent = records.length + ' registros';
        this._computeRiesgo();
        const cur = this._totalsCache.cur;
        const prev = this._totalsCache.prev;
        const pct = (c, p) => p !== 0 ? ((c - p) / Math.abs(p) * 100) : null;
        this.renderInsights({ stats, dailyStats, vendedorStats, zonaStats, carrierStats, deltas: { total: pct(cur.total, prev.total) } });
        this._updateRangeLabel();
        // Pill flotante: total siempre visible al scrollear
        const pillTotal = document.getElementById('dash-float-pill-total');
        const pillCount = document.getElementById('dash-float-pill-count');
        if (pillTotal) pillTotal.textContent = this.formatMoney(stats.total);
        if (pillCount) pillCount.textContent = `${stats.totalCount} ent.`;
        // Mobile polish: ajusta tipografía larga y marca scrollables
        this._fitKpiValues();
        const trendPanel = document.querySelector('.dash-tabpanel[data-panel="tendencia"]');
        if (trendPanel && trendPanel.hidden === false) this._loadMonthlyTrend();
        else this._trendKey = null;
    },

    _activeTab() {
        const t = document.querySelector('.dash-tab.active');
        return t ? t.dataset.tab : 'resumen';
    },

    _renderPanels() {
        const a = this._agg;
        if (!a) return;
        const total = a.stats ? a.stats.total : 0;
        switch (this._activeTab()) {
            case 'vendedor':
                this.updateVendedorStats(a.vendedor, total);
                this.updateAcumuladoVendedor(a.vendedor);
                break;
            case 'zona':
                this.updateZonaStats(a.zona, total);
                break;
            case 'entregador':
                this.updateCarrierStats(a.carrier, total);
                break;
            case 'matriz':
                this.updateMatriz(a.matriz || {}, a.vendedor, a.zona);
                break;
            case 'dia':
                this.updateDayCards(a.daily);
                break;
            case 'cliente':
                this._renderDimCards('dash-cliente-grid', 'dash-cliente-resumen', a.cliente, total, 'cliente');
                break;
            case 'empresa':
                this._renderDimCards('dash-empresa-grid', 'dash-empresa-resumen', a.empresa, total, 'empresa');
                break;
            case 'municipio':
                this._renderDimCards('dash-municipio-grid', 'dash-municipio-resumen', a.municipio, total, 'municipio');
                break;
            default:
                break;
        }
    },

    /* ── Update KPI cards ── */
    _prefersReducedMotion() {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    },

    /* Count-up animado: de valor previo a nuevo, easeOutCubic, solo móvil */
    _animateMoney(el, target) {
        if (!el) return;
        const from = parseFloat(el.dataset.raw || '0');
        el.dataset.raw = String(target);
        const pop = () => { el.classList.add('dash-value-pop'); setTimeout(() => el.classList.remove('dash-value-pop'), 400); };
        const isMobile = window.innerWidth <= 768;
        if (isMobile && !this._prefersReducedMotion() && Math.abs(target - from) > 0.5) {
            const dur = 550;
            const t0 = performance.now();
            const ease = t => 1 - Math.pow(1 - t, 3);
            const step = now => {
                const p = Math.min(1, (now - t0) / dur);
                el.textContent = this.formatMoney(from + (target - from) * ease(p));
                if (p < 1) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
            pop();
        } else {
            el.textContent = this.formatMoney(target);
            pop();
        }
    },

    _dimName(r, kind) {
        if (kind === 'vendedor') return (r.vendedor || 'Sin vendedor').trim() || 'Sin vendedor';
        if (kind === 'zona') return (r.departamento || r.zona || 'Sin departamento').trim() || 'Sin departamento';
        return (r.entrega || 'Sin asignar').toUpperCase().trim();
    },

    _aggregateDim(records, kind) {
        const out = {};
        (records || []).forEach(r => {
            const n = this._dimName(r, kind);
            out[n] = (out[n] || 0) + signedAmount(r, 'venta');
        });
        return out;
    },

    _dimPct(cur, prev) {
        const d = {};
        Object.keys(cur).forEach(n => {
            const p = prev[n] || 0;
            d[n] = p !== 0 ? ((cur[n] - p) / Math.abs(p) * 100) : null;
        });
        return d;
    },

    /* ── Global dimension filters (cross-filter) ── */
    _dimFilterDefs() {
        return [
            { key: 'vendedor', label: 'Vendedor' },
            { key: 'empresa', label: 'Empresa' },
            { key: 'zona', label: 'Departamento' },
            { key: 'municipio', label: 'Municipio' },
            { key: 'cliente', label: 'Cliente' },
            { key: 'condicion', label: 'Condición' }
        ];
    },

    _dimRecordValue(r, key) {
        if (key === 'vendedor') return (r.vendedor || '').trim() || 'Sin vendedor';
        if (key === 'empresa') return (r.empresa || '').trim() || 'Sin empresa';
        if (key === 'zona') return (r.departamento || r.zona || '').trim() || 'Sin departamento';
        if (key === 'municipio') return (r.municipio || '').trim() || 'Sin municipio';
        if (key === 'cliente') return (r.cliente || '').trim() || 'Sin cliente';
        if (key === 'condicion') {
            const c = (r.condicionPago || '').toLowerCase().trim();
            return c === 'contado' ? 'Contado' : (c === 'credito' || c === 'crédito' ? 'Crédito' : '');
        }
        return '';
    },

    _renderDimFilters() {
        const box = document.getElementById('dash-filters');
        if (!box) return;
        const active = Object.values(this.dimFilters).filter(Boolean).length;
        const clearHtml = `<button class="dash-filter-clear" id="dash-filter-clear"${active ? '' : ' hidden'}>Limpiar filtros (${active})</button>`;
        if (box.querySelector('select[data-dim]')) {
            /* Los select ya existen: reescribir el bloque recargaba miles de
               <option> en cada cambio de filtro. Solo se refresca el botón. */
            const clearBtn = box.querySelector('#dash-filter-clear');
            if (clearBtn) clearBtn.outerHTML = clearHtml;
        } else {
            box.innerHTML = this._dimFilterDefs().map(d => `
            <label class="dash-filter">
                <span class="dash-filter-label">${d.label}</span>
                <select class="dash-filter-select" data-dim="${d.key}"><option value="">Todos</option></select>
            </label>`).join('') + clearHtml;
        }
        this._populateDimFilters();
        this._setupDimFilters();
    },

    _dimOptSets: null,

    _populateDimFilters() {
        const box = document.getElementById('dash-filters');
        if (!box) return;
        const defs = this._dimFilterDefs();
        const sig = (this._summaryMode ? 'sum' : (this.records || []).length) + '|' + formatDateForInput(this.fechaInicio) + '|' + formatDateForInput(this.fechaFin);
        if (!this._dimOptSets || this._dimOptSets.sig !== sig) {
            const vals = {};
            defs.forEach(d => { vals[d.key] = {}; });
            if (this._summaryMode && this._summary && this._summary.cur && this._summary.cur.dims) {
                const dm = this._summary.cur.dims;
                const dimKeyFor = { vendedor: 'vendedor', empresa: 'empresa', zona: 'zona', municipio: 'municipio', cliente: 'cliente' };
                defs.forEach(d => {
                    const src = dimKeyFor[d.key] && dm[dimKeyFor[d.key]];
                    if (src) Object.keys(src).forEach(k => { if (k) vals[d.key][k] = true; });
                });
                vals.condicion = { 'Contado': true, 'Crédito': true };
            } else {
                (this.records || []).forEach(r => {
                    defs.forEach(d => {
                        const v = this._dimRecordValue(r, d.key);
                        if (v) vals[d.key][v] = true;
                    });
                });
            }
            const lists = {};
            defs.forEach(d => { lists[d.key] = Object.keys(vals[d.key]).sort((a, b) => a.localeCompare(b)); });
            this._dimOptSets = { sig, vals, lists };
        }
        const sets = this._dimOptSets;
        defs.forEach(d => {
            const sel = box.querySelector(`select[data-dim="${d.key}"]`);
            if (!sel) return;
            const cur = this.dimFilters[d.key];
            const elemSig = sig + '|' + cur;
            if (sel.dataset.dimSig === elemSig) return;
            const list = sets.lists[d.key];
            const opts = ['<option value="">Todos</option>'];
            if (cur && !sets.vals[d.key][cur]) opts.push(`<option value="${this._escapeAttr(cur)}" selected>${this._escapeHtml(cur)}</option>`);
            opts.push(list.map(v =>
                `<option value="${this._escapeAttr(v)}"${v === cur ? ' selected' : ''}>${this._escapeHtml(v)}</option>`
            ).join(''));
            sel.innerHTML = opts.join('');
            sel.dataset.dimSig = elemSig;
        });
    },

    _setupDimFilters() {
        const box = document.getElementById('dash-filters');
        if (!box || box.dataset.bound) return;
        box.dataset.bound = '1';
        box.addEventListener('change', e => {
            const sel = e.target.closest('select[data-dim]');
            if (!sel) return;
            this.dimFilters[sel.dataset.dim] = sel.value;
            if (this._summaryMode) {
                this._summaryMode = false;
                this._summary = null;
                this._renderDimFilters();
                this.subscribeToData();
                return;
            }
            this._renderDimFilters();
            this.computeAndRender();
        });
        box.addEventListener('click', e => { if (e.target.closest('#dash-filter-clear')) this._clearDimFilters(); });
    },

    _clearDimFilters() {
        Object.keys(this.dimFilters).forEach(k => { this.dimFilters[k] = ''; });
        this._renderDimFilters();
        this.computeAndRender();
    },

    _applyDimFilters(records) {
        const f = this.dimFilters || {};
        if (!Object.values(f).some(Boolean)) return records || [];
        return (records || []).filter(r => this._dimFilterDefs().every(d => {
            const want = f[d.key];
            return !want || this._dimRecordValue(r, d.key) === want;
        }));
    },

    /* ── Dashboard config (metas + comisiones) ── */
    async _loadDashboardConfig() {
        try {
            const doc = await firebase.firestore().collection('config').doc('dashboard').get();
            const d = doc.exists ? doc.data() : {};
            let metas = d.metas || {};
            if (Object.keys(metas).some(k => typeof metas[k] === 'number')) {
                const flat = {};
                Object.keys(metas).forEach(k => { if (typeof metas[k] === 'number') flat[k] = metas[k]; });
                metas = {};
                metas[this._monthKeyFromDate(this.fechaFin)] = flat;
            }
            this.metas = metas;
            this.comisiones = d.comisiones || {};
        } catch (e) {
            console.warn('[Dashboard] config load error:', e);
            this.metas = this.metas || {};
            this.comisiones = this.comisiones || {};
        }
        this._configLoaded = true;
        if (this.records && this.records.length) this._scheduleRender();
    },

    _monthKeyFromDate(d) {
        if (!d) d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    },

    _metaHtml(name, monto) {
        const monthObj = (this.metas || {})[this._metaMonthKey] || {};
        const meta = Number(monthObj[name]) || 0;
        if (!meta) return '';
        const pctRaw = (monto / meta) * 100;
        const done = monto >= meta;
        return `<div class="dash-meta-block">
            <div class="dash-meta-block-row"><span>Meta ${this.formatMoney(meta)}</span><span class="${done ? 'done' : ''}">${pctRaw.toFixed(0)}%</span></div>
            <div class="dash-meta-block-bar"><div class="dash-meta-block-fill ${done ? 'done' : ''}" style="width:${Math.min(100, Math.max(0, pctRaw))}%"></div></div>
        </div>`;
    },

    _comisionHtml(name, monto) {
        const pct = Number((this.comisiones || {})[name]) || 0;
        if (!pct) return '';
        return `<div class="dash-comision-line">Comisión ${pct}%: <strong>${this.formatMoney(Math.round(monto * pct) / 100)}</strong></div>`;
    },

    showMetasModal() {
        if (window.permissions && window.permissions.manageMetas === false) {
            showToast('No tienes permisos para gestionar metas', 'error');
            return;
        }
        const vendors = [];
        const seen = {};
        const add = v => { v = (v || '').trim(); if (v && v !== 'Sin vendedor' && !seen[v]) { seen[v] = true; vendors.push(v); } };
        (this.records || []).forEach(r => add(this._dimRecordValue(r, 'vendedor')));
        Object.keys(this.comisiones || {}).forEach(add);
        Object.keys(this.metas || {}).forEach(mk => {
            const m = this.metas[mk];
            if (m && typeof m === 'object') Object.keys(m).forEach(add);
        });
        vendors.sort((a, b) => a.localeCompare(b));

        const monthKey = this._metaMonthKeySel || this._metaMonthKey;
        const rowsHtml = mk => vendors.length === 0
            ? '<p style="color:var(--text-tertiary);">No hay vendedores en este periodo.</p>'
            : vendors.map(v => `
                    <div class="dash-meta-edit-row" data-vendor="${this._escapeAttr(v)}">
                        <span class="dash-meta-edit-name">${this._escapeHtml(v)}</span>
                        <label class="dash-meta-edit-field"><span>Meta $</span><input type="number" min="0" step="1" class="dash-meta-input" data-meta value="${Number(((this.metas || {})[mk] || {})[v]) || ''}"></label>
                        <label class="dash-meta-edit-field"><span>Comisión %</span><input type="number" min="0" max="100" step="0.1" class="dash-meta-input" data-comision value="${Number((this.comisiones || {})[v]) || ''}"></label>
                    </div>`).join('');

        const existing = document.querySelector('.dash-metas-backdrop');
        if (existing) existing.remove();
        const backdrop = document.createElement('div');
        backdrop.className = 'modal-backdrop dash-metas-backdrop';
        const modal = document.createElement('div');
        modal.className = 'modal-content';
        modal.style.maxWidth = '560px';
        modal.style.maxHeight = '85vh';
        modal.style.overflowY = 'auto';
        modal.innerHTML = `
            <h2 style="margin:0 0 0.25rem;">🎯 Metas y comisiones</h2>
            <p style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:0.75rem;">Elige el mes para definir la meta mensual por vendedor. La comisión aplica por vendedor.</p>
            <div style="margin-bottom:0.75rem;display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                <label style="font-size:0.7rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-secondary);">Mes</label>
                <input type="month" id="dash-metas-month" value="${monthKey}" style="padding:6px 8px;border:1px solid var(--border-color);border-radius:8px;background:var(--bg-primary);color:var(--text-primary);font-family:var(--font-family);font-size:0.9rem;">
            </div>
            <div id="dash-metas-rows">${rowsHtml(monthKey)}</div>
            <div style="display:flex;gap:0.5rem;justify-content:flex-end;margin-top:1rem;">
                <button class="btn btn-secondary" id="dash-metas-cancel">Cancelar</button>
                <button class="btn btn-primary" id="dash-metas-save">Guardar</button>
            </div>`;
        document.body.appendChild(backdrop);
        backdrop.appendChild(modal);
        const close = () => { backdrop.remove(); };
        backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });

        const monthInput = modal.querySelector('#dash-metas-month');
        monthInput.addEventListener('change', () => {
            this._metaMonthKeySel = monthInput.value;
            modal.querySelector('#dash-metas-rows').innerHTML = rowsHtml(monthInput.value);
        });

        modal.querySelector('#dash-metas-cancel').addEventListener('click', close);
        modal.querySelector('#dash-metas-save').addEventListener('click', async () => {
            const mk = monthInput.value;
            if (!mk) { showToast('Selecciona un mes', 'error'); return; }
            const comisiones = {};
            const monthAmounts = {};
            modal.querySelectorAll('.dash-meta-edit-row').forEach(row => {
                const v = row.dataset.vendor;
                const mv = parseFloat(row.querySelector('[data-meta]').value);
                const cv = parseFloat(row.querySelector('[data-comision]').value);
                if (!isNaN(mv) && mv > 0) monthAmounts[v] = mv;
                if (!isNaN(cv) && cv > 0) comisiones[v] = cv;
            });
            const metas = Object.assign({}, this.metas || {});
            if (Object.keys(monthAmounts).length === 0) delete metas[mk];
            else metas[mk] = monthAmounts;
            try {
                await firebase.firestore().collection('config').doc('dashboard').set({ metas, comisiones, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
                this.metas = metas;
                this.comisiones = comisiones;
                this.computeAndRender();
                showToast('Metas guardadas', 'success');
                close();
            } catch (err) {
                showToast('Error al guardar: ' + err.message, 'error');
            }
        });
    },
});
