// ===================================
// Dashboard - Seller/zone stats, dim cards, accumulated & matrix
// ===================================

Object.assign(Dashboard, {
/* ── Vendedor stats ── */
    updateVendedorStats(vendedorStats, totalMonto) {
        const grid = document.getElementById('dash-vendedor-grid');
        const badge = document.getElementById('dash-vendedor-resumen');
        if (!grid) return;

        const vendedores = Object.entries(vendedorStats)
            .filter(([name]) => name && name !== 'Sin vendedor')
            .sort((a, b) => b[1].monto - a[1].monto);

        if (badge) badge.textContent = vendedores.length + ' vendedores';

        if (vendedores.length === 0) {
            grid.innerHTML = '<div class="dash-empty" style="grid-column:1/-1;"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.3;"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg><p>No hay datos de vendedores en este rango</p></div>';
            return;
        }

        const showAll = this._rankState.vendedor;
        const visible = vendedores.slice(0, showAll ? DASH_CARDS_MAX : DASH_CARDS_TOP);
        grid.innerHTML = visible.map(([name, d], index) => {
            const pct = totalMonto > 0 ? ((d.monto / totalMonto) * 100).toFixed(1) : '0';
            const ctPct = d.monto > 0 ? (d.contado / d.monto) * 100 : 0;
            const crPct = d.monto > 0 ? (d.credito / d.monto) * 100 : 0;
            const medal = index < 3 ? ['🥇', '🥈', '🥉'][index] : `<span class="dash-rank-num">${index + 1}</span>`;
            const avatarColors = ['#7c3aed', '#8b5cf6', '#a78bfa', '#6366f1', '#9333ea', '#3b82f6', '#06b6d4', '#10b981', '#f59e0b', '#ec4899'];
            const avatarColor = avatarColors[index % avatarColors.length];
            const initials = name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase() || name.substring(0, 2).toUpperCase();
            return `<div class="dash-vendedor-card" data-vendedor="${this._escapeAttr(name)}">
                <div class="dash-vendedor-rank">${medal}</div>
                <div class="dash-vendedor-card-inner">
                    <div class="dash-vendedor-card-top">
                        <div class="dash-vendedor-avatar" style="background:${avatarColor}"><span class="dash-vendedor-avatar-text">${initials}</span></div>
                        <div class="dash-vendedor-body">
                            <div class="dash-vendedor-name">${this._escapeHtml(name)}</div>
                            <div class="dash-vendedor-amount">${this.formatMoney(d.monto)}</div>
                            ${this._metaHtml(name, d.monto)}
                            ${this._comisionHtml(name, d.monto)}
                        </div>
                    </div>
                    <div class="dash-vendedor-meta">
                        <span class="dash-rank-metric"><strong>${d.count}</strong><small>Entregas</small></span>
                        <span class="dash-rank-metric"><strong>${pct}%</strong><small>Del total</small></span>
                        ${this._rankDeltaHtml(name, 'vendedor')}
                    </div>
                    <div class="dash-vendedor-bar-wrap">
                        <div class="dash-vendedor-bar">
                            <div class="dash-vendedor-bar-contado" style="width:${ctPct}%" title="Contado: ${this.formatMoney(d.contado)}"></div>
                            <div class="dash-vendedor-bar-credito" style="width:${crPct}%" title="Crédito: ${this.formatMoney(d.credito)}"></div>
                        </div>
                        <div class="dash-vendedor-bar-labels">
                            <span class="dash-vendedor-bar-label-contado"><span>Contado · ${ctPct.toFixed(0)}%</span><strong>${this.formatMoney(d.contado)}</strong></span>
                            <span class="dash-vendedor-bar-label-credito"><span>Crédito · ${crPct.toFixed(0)}%</span><strong>${this.formatMoney(d.credito)}</strong></span>
                        </div>
                    </div>
                </div>
            </div>`;
        }).join('') + this._rankMoreHint(vendedores.length, visible.length);

        if (!grid.dataset.cardBound) {
            grid.dataset.cardBound = '1';
            grid.addEventListener('click', e => {
                const card = e.target.closest('[data-vendedor]');
                if (card) this.showVendedorDetailModal(card.dataset.vendedor);
            });
        }

        const topVendedores = vendedores.slice(0, 10);
        if (this.charts.vendedor) {
            const chartData = topVendedores.map(([, d]) => d.monto);
            const chartNames = topVendedores.map(([name]) => name.length > 14 ? name.substring(0, 13) + '\u2026' : name);
            window.Dashboard._vendedorChartNames = topVendedores.map(([name]) => name);
            this.charts.vendedor.updateOptions({
                xaxis: { categories: chartNames },
                series: [{ data: chartData }]
            });
        }
    },

    /* ── Zona stats ── */
    updateZonaStats(zonaStats, totalMonto) {
        const grid = document.getElementById('dash-zona-grid');
        const badge = document.getElementById('dash-zona-resumen');
        if (!grid) return;

        const zonas = Object.entries(zonaStats)
            .filter(([name]) => name && name !== 'Sin departamento')
            .sort((a, b) => b[1].monto - a[1].monto);

        if (badge) badge.textContent = zonas.length + ' deptos.';

        if (zonas.length === 0) {
            grid.innerHTML = '<div class="dash-empty" style="grid-column:1/-1;"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.3;"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg><p>No hay datos de departamentos en este rango</p></div>';
            return;
        }

        const showAll = this._rankState.zona;
        const visible = zonas.slice(0, showAll ? DASH_CARDS_MAX : DASH_CARDS_TOP);
        grid.innerHTML = visible.map(([name, d], index) => {
            const pct = totalMonto > 0 ? ((d.monto / totalMonto) * 100).toFixed(1) : '0';
            const ctPct = d.monto > 0 ? (d.contado / d.monto) * 100 : 0;
            const crPct = d.monto > 0 ? (d.credito / d.monto) * 100 : 0;
            const medal = index < 3 ? ['🥇', '🥈', '🥉'][index] : `<span class="dash-rank-num">${index + 1}</span>`;
            const zonaColors = ['#0891b2', '#0ea5e9', '#06b6d4', '#0284c7', '#2563eb', '#6366f1', '#7c3aed', '#0d9488', '#059669', '#d946ef'];
            const zonaColor = zonaColors[index % zonaColors.length];
            return `<div class="dash-zona-card" data-zona="${this._escapeAttr(name)}">
                <div class="dash-zona-card-inner">
                    <div class="dash-zona-card-top">
                        <div class="dash-zona-icon-wrap"><span class="dash-rank-medal">${medal}</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:${zonaColor};"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg></div>
                        <div class="dash-zona-body">
                            <div class="dash-zona-name">${this._escapeHtml(name)}</div>
                            <div class="dash-zona-amount">${this.formatMoney(d.monto)}</div>
                        </div>
                    </div>
                    <div class="dash-zona-meta">
                        <span class="dash-rank-metric"><strong>${d.count}</strong><small>Entregas</small></span>
                        <span class="dash-rank-metric"><strong>${pct}%</strong><small>Del total</small></span>
                        ${this._rankDeltaHtml(name, 'zona')}
                    </div>
                    <div class="dash-zona-bar-wrap">
                        <div class="dash-zona-bar">
                            <div class="dash-zona-bar-contado" style="width:${ctPct}%" title="Contado: ${this.formatMoney(d.contado)}"></div>
                            <div class="dash-zona-bar-credito" style="width:${crPct}%" title="Crédito: ${this.formatMoney(d.credito)}"></div>
                        </div>
                        <div class="dash-zona-bar-labels">
                            <span class="dash-zona-bar-label-contado"><span>Contado · ${ctPct.toFixed(0)}%</span><strong>${this.formatMoney(d.contado)}</strong></span>
                            <span class="dash-zona-bar-label-credito"><span>Crédito · ${crPct.toFixed(0)}%</span><strong>${this.formatMoney(d.credito)}</strong></span>
                        </div>
                    </div>
                </div>
            </div>`;
        }).join('') + this._rankMoreHint(zonas.length, visible.length);

        if (!grid.dataset.cardBound) {
            grid.dataset.cardBound = '1';
            grid.addEventListener('click', e => {
                const card = e.target.closest('[data-zona]');
                if (card) this.showZonaDetailModal(card.dataset.zona);
            });
        }

        const topZonas = zonas.slice(0, 10);
        if (this.charts.zona) {
            const chartData = topZonas.map(([, d]) => d.monto);
            const chartNames = topZonas.map(([name]) => name.length > 14 ? name.substring(0, 13) + '\u2026' : name);
            window.Dashboard._zonaChartNames = topZonas.map(([name]) => name);
            this.charts.zona.updateOptions({
                xaxis: { categories: chartNames },
                series: [{ data: chartData }]
            });
        }
    },

    /* ── Dimension cards genéricas (Cliente / Empresa / Municipio) ── */
    _renderDimCards(gridId, badgeId, statsMap, totalMonto, dimKey) {
        const grid = document.getElementById(gridId);
        if (!grid) return;
        const badge = document.getElementById(badgeId);
        const rows = Object.entries(statsMap).sort((a, b) => b[1].monto - a[1].monto);
        const labels = { cliente: 'clientes', empresa: 'empresas', municipio: 'municipios' };
        if (badge) badge.textContent = rows.length + ' ' + (labels[dimKey] || 'registros');
        if (rows.length === 0) {
            grid.innerHTML = '<div class="dash-empty" style="grid-column:1/-1;"><p>No hay datos para estos filtros</p></div>';
            return;
        }
        const colors = ['#7c3aed', '#8b5cf6', '#a78bfa', '#6366f1', '#9333ea', '#3b82f6', '#06b6d4', '#10b981', '#f59e0b', '#ec4899'];
        const showAll = this._rankState[dimKey];
        const visible = rows.slice(0, showAll ? DASH_CARDS_MAX : DASH_CARDS_TOP);
        grid.innerHTML = visible.map(([name, d], index) => {
            const pct = totalMonto > 0 ? ((d.monto / totalMonto) * 100).toFixed(1) : '0';
            const ctPct = d.monto > 0 ? (d.contado / d.monto) * 100 : 0;
            const crPct = d.monto > 0 ? (d.credito / d.monto) * 100 : 0;
            const medal = index < 3 ? ['🥇', '🥈', '🥉'][index] : `<span class="dash-rank-num">${index + 1}</span>`;
            const color = colors[index % colors.length];
            return `<div class="dash-zona-card" data-dim-key="${dimKey}" data-dim-value="${this._escapeAttr(name)}">
                <div class="dash-zona-card-inner">
                    <div class="dash-zona-card-top">
                        <div class="dash-zona-icon-wrap"><span class="dash-rank-medal">${medal}</span><span class="dash-dim-dot" style="background:${color};"></span></div>
                        <div class="dash-zona-body">
                            <div class="dash-zona-name">${this._escapeHtml(name.length > 24 ? name.substring(0, 23) + '\u2026' : name)}</div>
                            <div class="dash-zona-amount">${this.formatMoney(d.monto)}</div>
                            <div class="dash-zona-meta"><span>${d.count} ent.</span><span class="dash-zona-sep">·</span><span>${pct}% del total</span></div>
                        </div>
                    </div>
                    <div class="dash-zona-bar-wrap">
                        <div class="dash-zona-bar">
                            <div class="dash-zona-bar-contado" style="width:${ctPct}%" title="Contado: ${this.formatMoney(d.contado)}"></div>
                            <div class="dash-zona-bar-credito" style="width:${crPct}%" title="Crédito: ${this.formatMoney(d.credito)}"></div>
                        </div>
                        <div class="dash-zona-bar-labels">
                            <span class="dash-zona-bar-label-contado">${this.formatMoney(d.contado)} contado</span>
                            <span class="dash-zona-bar-label-credito">${this.formatMoney(d.credito)} crédito</span>
                        </div>
                    </div>
                </div>
            </div>`;
        }).join('') + this._rankMoreHint(rows.length, visible.length);

        if (!grid.dataset.dimBound) {
            grid.dataset.dimBound = '1';
            grid.addEventListener('click', e => {
                const card = e.target.closest('[data-dim-key]');
                if (card) this.showDimValueDetail(card.dataset.dimKey, card.dataset.dimValue);
            });
        }
    },

    _rankMoreHint(total, shown) {
        if (total <= shown) return '';
        return '<div class="dash-rank-more" style="grid-column:1/-1;font-size:0.78rem;font-weight:600;color:#64748b;padding:0.25rem 0.1rem;">Mostrando ' + shown + ' de ' + total + (shown >= DASH_CARDS_MAX ? '' : ' · usa “Ver todos”') + '</div>';
    },

    showDimValueDetail(dimKey, value) {
        const labels = { cliente: 'Cliente', empresa: 'Empresa', municipio: 'Municipio' };
        this._ensureRecords().then(() => {
            const base = this._activeRecords && this._activeRecords.length ? this._activeRecords : this.records;
            const filtered = base.filter(r => this._dimRecordValue(r, dimKey) === value);
            this._renderDetailModal(filtered, (labels[dimKey] || dimKey) + ': ' + value, '#7c3aed');
        });
    },

    /* ── Acumulado por Vendedor (pie chart interactivo) ── */
    _acumInit: false,
    _acumHslToHex(h, s, l) {
        s /= 100; l /= 100;
        const k = function(n) { return (n + h / 30) % 12; };
        const a = s * Math.min(l, 1 - l);
        const f = function(n) { return l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); };
        const r = Math.round(f(0) * 255), g = Math.round(f(8) * 255), b = Math.round(f(4) * 255);
        return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
    },
    _getAcumColor(i) {
        return this._chartPalette[i % this._chartPalette.length];
    },

    updateAcumuladoVendedor(vendedorStats) {
        const list = document.getElementById('dash-acum-list');
        const totalEl = document.getElementById('dash-acum-total-value');
        if (!list) return;

        const vendedores = Object.entries(vendedorStats)
            .filter(([name]) => name && name !== 'Sin vendedor')
            .sort((a, b) => b[1].monto - a[1].monto);

        if (!this._acumInit) {
            this.acumSelectedVendors = new Set();
            this._acumInit = true;
        }

        const renderChips = () => {
            list.innerHTML = vendedores.map(([name, d], i) => {
                const color = this._getAcumColor(i);
                const active = this.acumSelectedVendors.has(name);
                return `<div class="dash-acum-chip${active ? ' active' : ''}" data-name="${this._escapeAttr(name)}" style="--chip-color:${color};">
                    <span class="dash-acum-chip-check"></span>
                    <span class="dash-acum-chip-name">${this._escapeHtml(name)}</span>
                    <span class="dash-acum-chip-amount">${this.formatMoney(d.monto)}</span>
                </div>`;
            }).join('');

            list.querySelectorAll('.dash-acum-chip').forEach(chip => {
                chip.addEventListener('click', () => {
                    const name = chip.dataset.name;
                    if (this.acumSelectedVendors.has(name)) {
                        this.acumSelectedVendors.delete(name);
                    } else {
                        this.acumSelectedVendors.add(name);
                    }
                    this._refreshAcumChart(vendedorStats);
                });
            });

            this._refreshAcumChart(vendedorStats);
        };

        const setupButtons = () => {
            const selectAll = document.getElementById('dash-acum-select-all');
            const deselectAll = document.getElementById('dash-acum-deselect-all');
            if (selectAll) {
                selectAll.onclick = () => {
                    vendedores.forEach(([name]) => this.acumSelectedVendors.add(name));
                    this._refreshAcumChart(vendedorStats);
                };
            }
            if (deselectAll) {
                deselectAll.onclick = () => {
                    this.acumSelectedVendors.clear();
                    this._refreshAcumChart(vendedorStats);
                };
            }
        };

        setupButtons();
        renderChips();
    },

    _refreshAcumChart(vendedorStats) {
        const vendedores = Object.entries(vendedorStats)
            .filter(([name]) => name && name !== 'Sin vendedor')
            .sort((a, b) => b[1].monto - a[1].monto);

        const selected = vendedores.filter(([name]) => this.acumSelectedVendors.has(name));

        const totalEl = document.getElementById('dash-acum-total-value');
        const chartTotalEl = document.getElementById('dash-acum-chart-total');

        const totalAcum = selected.reduce((sum, [, d]) => sum + d.monto, 0);
        const countAcum = selected.reduce((sum, [, d]) => sum + d.count, 0);

        if (totalEl) totalEl.textContent = this.formatMoney(totalAcum);
        if (chartTotalEl) {
            chartTotalEl.innerHTML = '<span class="dash-chart-total-money">' + this._moneyFull(totalAcum) + '</span><span class="dash-chart-total-count">' + countAcum + ' entrega' + (countAcum !== 1 ? 's' : '') + '</span>';
        }

        if (this.charts.acum) {
            const series = selected.map(([, d]) => Math.round(d.monto));
            const labels = selected.map(([name]) => name);
            window.Dashboard._acumChartNames = selected.map(([name]) => name);
            const colorMap = {};
            vendedores.forEach(function(entry, idx) { colorMap[entry[0]] = this._getAcumColor(idx); }, this);
            const colors = selected.map(function(entry) { return colorMap[entry[0]]; });

            if (series.length === 0) {
                this.charts.acum.updateSeries([1]);
                this.charts.acum.updateOptions({
                    labels: ['Sin selección'],
                    colors: ['#cbd5e1'],
                    dataLabels: { enabled: false },
                    plotOptions: { pie: { expandOnClick: false } }
                });
            } else {
                this.charts.acum.updateSeries(series);
                this.charts.acum.updateOptions({
                    labels: labels,
                    colors: colors,
                    dataLabels: {
                        enabled: true,
                        formatter: (v, opts) => {
                            const total = opts.w.config.series.reduce((a, b) => a + b, 0);
                            return total > 0 ? ((opts.w.config.series[opts.seriesIndex] / total) * 100).toFixed(1) + '%' : '0%';
                        },
                        style: { fontSize: '13px', fontWeight: 700, fontFamily: 'Inter, sans-serif' },
                        dropShadow: { enabled: false }
                    },
                    legend: {
                        formatter: (name, opts) => name + ' · ' + this.formatMoney(opts.w.config.series[opts.seriesIndex] || 0)
                    },
                    plotOptions: { pie: { expandOnClick: true } }
                });
            }
        }

        const list = document.getElementById('dash-acum-list');
        if (list) {
            list.querySelectorAll('.dash-acum-chip').forEach(chip => {
                const name = chip.dataset.name;
                if (this.acumSelectedVendors.has(name)) {
                    chip.classList.add('active');
                } else {
                    chip.classList.remove('active');
                }
            });
        }
    },

/* ── Matriz vendedor×zona ── */
    updateMatriz(matriz, vendedorStats, zonaStats) {
        const thead = document.getElementById('dash-matrix-thead');
        const tbody = document.getElementById('dash-matrix-tbody');
        const badge = document.getElementById('dash-matriz-resumen');
        if (!thead || !tbody) return;

        const topVendedores = Object.entries(vendedorStats)
            .filter(([name]) => name && name !== 'Sin vendedor')
            .sort((a, b) => b[1].monto - a[1].monto)
            .slice(0, 10)
            .map(([name]) => name);
        const topZonas = Object.entries(zonaStats)
            .filter(([name]) => name && name !== 'Sin departamento')
            .sort((a, b) => b[1].monto - a[1].monto)
            .slice(0, 8)
            .map(([name]) => name);

        if (badge) badge.textContent = topVendedores.length + ' × ' + topZonas.length;

        if (topVendedores.length === 0 || topZonas.length === 0) {
            thead.innerHTML = '';
            tbody.innerHTML = '<tr><td colspan="2" class="dash-empty" style="padding:2rem;text-align:center;">No hay datos suficientes para la matriz</td></tr>';
            return;
        }

        const allValues = [];
        topVendedores.forEach(v => topZonas.forEach(z => { const m = matriz[v]?.[z]?.monto || 0; if (m > 0) allValues.push(m); }));
        allValues.sort((a, b) => a - b);
        const n = allValues.length;
        const tercil1 = n > 2 ? allValues[Math.floor(n / 3)] : (allValues[0] || 0);
        const tercil2 = n > 2 ? allValues[Math.floor(2 * n / 3)] : (allValues[n - 1] || 0);

        thead.innerHTML = '<tr><th class="dash-matrix-corner">Vendedor / Dept.</th>' +
            topZonas.map(z => `<th class="dash-matrix-colheader" title="${this._escapeAttr(z)}">${this._escapeHtml(z)}</th>`).join('') +
            '<th class="dash-matrix-total">Total</th></tr>';

        let totalGlobal = 0;
        tbody.innerHTML = topVendedores.map(v => {
            let rowTotal = 0;
            const cells = topZonas.map(z => {
                const cell = matriz[v]?.[z] || { monto: 0, contado: 0, credito: 0, count: 0 };
                rowTotal += cell.monto;
                const hasData = cell.monto > 0;
                let heatClass = '';
                if (hasData) {
                    if (cell.monto >= tercil2) heatClass = 'heat-high';
                    else if (cell.monto >= tercil1) heatClass = 'heat-mid';
                    else heatClass = 'heat-low';
                }
                const cellContent = hasData
                    ? `<div class="dash-matrix-amount">$${this.formatNumber(cell.monto)}</div><div class="dash-matrix-split"><span class="dash-split-contado">$${this.formatNumber(cell.contado)}</span><span class="dash-split-credito">$${this.formatNumber(cell.credito)}</span></div><div class="dash-matrix-count">${cell.count} ent.</div>`
                    : '<div class="dash-matrix-empty">—</div>';
                return `<td class="dash-matrix-cell ${hasData ? 'dash-matrix-cell-active ' + heatClass : ''}" data-vendedor="${this._escapeAttr(v)}" data-zona="${this._escapeAttr(z)}">${cellContent}</td>`;
            }).join('');
            totalGlobal += rowTotal;
            return `<tr><td class="dash-matrix-rowheader">${this._escapeHtml(v)}</td>${cells}<td class="dash-matrix-row-total">$${this.formatNumber(rowTotal)}</td></tr>`;
        }).join('') + (() => {
            const totals = topZonas.map(z => { let t = 0; topVendedores.forEach(v => { t += (matriz[v]?.[z]?.monto || 0); }); return t; });
            return `<tr class="dash-matrix-total-row"><td class="dash-matrix-corner">Total</td>${totals.map(t => `<td class="dash-matrix-col-total">$${this.formatNumber(t)}</td>`).join('')}<td class="dash-matrix-grand-total">$${this.formatNumber(totalGlobal)}</td></tr>`;
        })();

        tbody.querySelectorAll('.dash-matrix-cell-active').forEach(cell => {
            cell.addEventListener('click', () => this.showVendedorZonaDetailModal(cell.dataset.vendedor, cell.dataset.zona));
        });

        // — Mobile fallback: genera cards para <480px (la tabla se oculta via CSS y se muestra .dash-matrix-cards)
        const wrap = document.querySelector('.dash-matrix-wrap');
        let cardsWrap = document.querySelector('.dash-matrix-cards');
        if (!cardsWrap && wrap) {
            cardsWrap = document.createElement('div');
            cardsWrap.className = 'dash-matrix-cards';
            wrap.parentNode.insertBefore(cardsWrap, wrap.nextSibling);
        }
        if (cardsWrap) {
            // Solo los top 6 combos con monto para no saturar móvil
            const combos = [];
            topVendedores.forEach(v => topZonas.forEach(z => {
                const cell = matriz[v]?.[z];
                if (cell && cell.monto > 0) combos.push({ v, z, d: cell });
            }));
            combos.sort((a,b) => b.d.monto - a.d.monto);
            const topCombos = combos.slice(0, 8);
            if (topCombos.length === 0) {
                cardsWrap.innerHTML = '<div class="dash-empty" style="padding:1.2rem;text-align:center;opacity:0.6;">Sin combinaciones en este rango</div>';
            } else {
                cardsWrap.innerHTML = topCombos.map(({v,z,d}) => `
                    <div class="dash-matrix-card" data-vendedor="${this._escapeAttr(v)}" data-zona="${this._escapeAttr(z)}">
                        <div class="dash-matrix-card-head">
                            <span class="dash-matrix-card-vendedor">${this._escapeHtml(v)}</span>
                            <span class="dash-matrix-card-total">${this.formatMoney(d.monto)}</span>
                        </div>
                        <div class="dash-matrix-card-depto">${this._escapeHtml(z)}</div>
                        <div class="dash-matrix-card-chips">
                            <div class="dash-matrix-chip dash-chip-contado">
                                <span class="dash-matrix-chip-dot"></span>
                                <span class="dash-matrix-chip-label">Contado</span>
                                <span class="dash-matrix-chip-value">${this.formatMoney(d.contado)}</span>
                            </div>
                            <div class="dash-matrix-chip dash-chip-credito">
                                <span class="dash-matrix-chip-dot"></span>
                                <span class="dash-matrix-chip-label">Crédito</span>
                                <span class="dash-matrix-chip-value">${this.formatMoney(d.credito)}</span>
                            </div>
                        </div>
                        <div class="dash-matrix-card-count">${d.count} entrega${d.count !== 1 ? 's' : ''}</div>
                    </div>
                `).join('');
                cardsWrap.querySelectorAll('.dash-matrix-card').forEach(c => {
                    c.addEventListener('click', () => this.showVendedorZonaDetailModal(c.dataset.vendedor, c.dataset.zona));
                    c.style.cursor = 'pointer';
                });
            }
        }
        // Marca contenedores scrollables para hint visual
        requestAnimationFrame(() => this._fitKpiValues());
    },
});
