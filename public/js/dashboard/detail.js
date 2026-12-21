// ===================================
// Dashboard - Detail modals, daily table & exports
// ===================================

Object.assign(Dashboard, {
    /* ── Escape helpers ── */
    _escapeHtml(s) {
        if (s == null) return '';
        return sanitizeHTML(String(s));
    },
    _escapeAttr(s) {
        return String(s == null ? '' : s).replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },

    /* ── Detail modal: Vendedor ── */
    showVendedorDetailModal(vendedorName) {
        this._ensureRecords().then(() => {
            const filtered = this._applyDimFilters(this.records).filter(r => {
                const v = (r.vendedor || '').trim() || 'Sin vendedor';
                return v === vendedorName;
            });
            this._renderDetailModal(filtered, 'Vendedor: ' + vendedorName, '#6d28d9');
        });
    },

    /* ── Detail modal: Zona ── */
    showZonaDetailModal(zonaName) {
        this._ensureRecords().then(() => {
            const filtered = this._applyDimFilters(this.records).filter(r => {
                const z = (r.departamento || r.zona || '').trim() || 'Sin departamento';
                return z === zonaName;
            });
            this._renderDetailModal(filtered, 'Departamento: ' + zonaName, '#0369a1');
        });
    },

    /* ── Detail modal: Vendedor×Zona ── */
    showVendedorZonaDetailModal(vendedorName, zonaName) {
        this._ensureRecords().then(() => {
            const filtered = this._applyDimFilters(this.records).filter(r => {
                const v = (r.vendedor || '').trim() || 'Sin vendedor';
                const z = (r.departamento || r.zona || '').trim() || 'Sin departamento';
                return v === vendedorName && z === zonaName;
            });
            this._renderDetailModal(filtered, vendedorName + ' · ' + zonaName, '#7c3aed');
        });
    },

    /* ── Carrier stats ── */
    updateCarrierStats(carrierStats, totalMonto) {
        const container = document.getElementById('dash-carrier-stats');
        if (!container) return;

        const carriers = Object.entries(carrierStats).sort((a, b) => b[1].monto - a[1].monto);

        if (carriers.length === 0) {
            container.innerHTML = '<div class="dash-empty"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.3;"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg><p>No hay datos en el rango seleccionado</p></div>';
            return;
        }

        const cfg = {
            'DALSE': { cls: 'dash-carrier-avatar-dalse' },
            'INTERLOGISTIC': { cls: 'dash-carrier-avatar-interlogistic' },
            'XPRESS': { cls: 'dash-carrier-avatar-xpress' },
            'INCEDE': { cls: 'dash-carrier-avatar-incede' }
        };

        container.innerHTML = carriers.map(([name, d], index) => {
            const c = cfg[name] || { cls: 'dash-carrier-avatar-default' };
            const pct = totalMonto > 0 ? ((d.monto / totalMonto) * 100).toFixed(1) : 0;
            const ctPct = d.monto > 0 ? (d.contado / d.monto) * 100 : 0;
            const crPct = d.monto > 0 ? (d.credito / d.monto) * 100 : 0;
            const medal = index < 3 ? ['🥇', '🥈', '🥉'][index] : `<span class="dash-rank-num">${index + 1}</span>`;
            return `<div class="dash-carrier-card" data-carrier="${this._escapeAttr(name)}" style="${index >= 5 && !this._rankState.carrier ? 'display:none;' : ''}">
                <div class="dash-carrier-top">
                    <div class="dash-carrier-rank">${medal}</div>
                    <div class="dash-carrier-avatar ${c.cls}">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/></svg>
                    </div>
                    <div class="dash-carrier-body">
                        <div class="dash-carrier-name">${this._escapeHtml(name)}</div>
                        <div class="dash-carrier-amount">${this.formatMoney(d.monto)}</div>
                    </div>
                </div>
                <div class="dash-carrier-meta">
                    <span class="dash-rank-metric"><strong>${d.count}</strong><small>Entregas</small></span>
                    <span class="dash-rank-metric"><strong>${pct}%</strong><small>Del total</small></span>
                    ${this._rankDeltaHtml(name, 'carrier')}
                </div>
                <div class="dash-carrier-bar-wrap">
                    <div class="dash-carrier-bar">
                        <div class="dash-carrier-bar-contado" style="width:${ctPct}%"></div>
                        <div class="dash-carrier-bar-credito" style="width:${crPct}%"></div>
                    </div>
                    <div class="dash-carrier-breakdown">
                        <div class="dash-carrier-breakdown-item dash-carrier-breakdown-contado"><span>Contado</span><strong>${this.formatMoney(d.contado)}</strong><small>${ctPct.toFixed(0)}%</small></div>
                        <div class="dash-carrier-breakdown-item dash-carrier-breakdown-credito"><span>Crédito</span><strong>${this.formatMoney(d.credito)}</strong><small>${crPct.toFixed(0)}%</small></div>
                    </div>
                </div>
            </div>`;
        }).join('');
        if (!container.dataset.bound) {
            container.dataset.bound = '1';
            container.addEventListener('click', e => {
                const card = e.target.closest('[data-carrier]');
                if (card) this.showCarrierDetailModal(card.dataset.carrier);
            });
        }
    },

    /* ── Daily table (legacy, fusionada en day-cards) ── */
    updateDailyTable(dailyStats) {
        return;
    },

    /* ── Day cards ── */
    updateDayCards(dailyStats) {
        const container = document.getElementById('dash-day-cards');
        if (!container) return;

        const days = Object.entries(dailyStats).sort((a, b) => b[0].localeCompare(a[0]));

        if (days.length === 0) {
            container.innerHTML = '<div class="dash-empty"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.3;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg><p>No hay datos para mostrar</p></div>';
            return;
        }

        const bestKey = [...days].sort((a, b) => b[1].total - a[1].total)[0]?.[0];
        const visibleDays = days.slice(0, DASH_DAY_CARDS_MAX);
        container.innerHTML = visibleDays.map(([key, d]) => {
            const ctPct = d.total > 0 ? (d.contado / d.total) * 100 : 0;
            const crPct = d.total > 0 ? (d.credito / d.total) * 100 : 0;
            const isBest = key === bestKey && days.length > 1;
            const best = isBest ? '<span class="dash-day-best">Mejor día</span>' : '';
            return `<div class="dash-day-card${isBest ? ' dash-day-best-card' : ''}">
                <div class="dash-day-card-top">
                    <div class="dash-day-badge">
                        <span class="dash-day-badge-day">${key.split('-')[2]}</span>
                        <span class="dash-day-badge-month">${this.formatMonthShort(parseInt(key.split('-')[1]) - 1)}</span>
                    </div>
                    <div class="dash-day-info">
                        <div class="dash-day-label">${d.label} ${best}</div>
                        <div class="dash-day-total">${d.totalCount} entregas</div>
                    </div>
                    <div class="dash-day-total-main">${this.formatMoney(d.total)}</div>
                </div>
                <div class="dash-day-bar">
                    <div class="dash-day-bar-contado" style="width:${ctPct}%"></div>
                    <div class="dash-day-bar-credito" style="width:${crPct}%"></div>
                </div>
                <div class="dash-day-stats">
                    <div class="dash-day-stat dash-stat-contado">
                        <span class="dash-day-stat-label"><span class="dash-legend-dot dash-legend-dot-contado"></span>Contado</span>
                        <span class="dash-day-stat-amount">${this.formatMoney(d.contado)}</span>
                        <span class="dash-day-stat-count">${d.contadoCount} entregas · ${Math.round(ctPct)}%</span>
                    </div>
                    <div class="dash-day-stat dash-stat-credito">
                        <span class="dash-day-stat-label"><span class="dash-legend-dot dash-legend-dot-credito"></span>Crédito</span>
                        <span class="dash-day-stat-amount">${this.formatMoney(d.credito)}</span>
                        <span class="dash-day-stat-count">${d.creditoCount} entregas · ${Math.round(crPct)}%</span>
                    </div>
                </div>
            </div>`;
        }).join('') + (days.length > visibleDays.length ? '<div class="dash-rank-more" style="grid-column:1/-1;font-size:0.78rem;font-weight:600;color:#64748b;padding:0.25rem 0.1rem;">Mostrando los últimos ' + visibleDays.length + ' días de ' + days.length + '</div>' : '');
    },

    /* ── Detail Modal for KPI cards ── */
    showDetailModal(type) {
        this._ensureRecords().then(() => {
            let filtered = [];
            let title = '';
            let color = '';

            this._applyDimFilters(this.records).forEach(r => {
                const cond = (r.condicionPago || '').toLowerCase().trim();

                let match = false;
                if (type === 'total') { match = true; title = 'Total Ventas'; color = '#7c3aed'; }
                else if (type === 'contado') { match = (cond === 'contado'); title = 'Contado'; color = '#047857'; }
                else if (type === 'credito') { match = (cond === 'credito' || cond === 'crédito'); title = 'Crédito'; color = '#b45309'; }
                else if (type === 'dalse') { match = ((r.empresa || '').toUpperCase().trim() === 'DALSE'); title = 'Dalse'; color = '#0e7490'; }

                if (match) filtered.push(r);
            });

            this._renderDetailModal(filtered, title, color);
        });
    },

    /* ── Detail Modal: Incede ── */
    showIncedeDetailModal() {
        this._ensureRecords().then(() => {
            const filtered = this._applyDimFilters(this.records).filter(r => (r.empresa || '').toUpperCase().trim() === 'INCEDE');
            this._renderDetailModal(filtered, 'Incede', '#be123c');
        });
    },

    /* ── Detail Modal for carrier bars ── */
    showCarrierDetailModal(carrierName) {
        this._ensureRecords().then(() => {
            const target = String(carrierName || '').toUpperCase().trim();
            const filtered = this._applyDimFilters(this.records).filter(r => {
                const v = (r.entrega || '').toUpperCase().trim();
                if (target === 'SIN ASIGNAR') return v === '';
                return v === target;
            });
            const colors = { DALSE: '#8b5cf6', INTERLOGISTIC: '#3b82f6', XPRESS: '#ef4444', INCEDE: '#f59e0b' };
            const color = colors[target] || '#6b7280';
            const title = target === 'SIN ASIGNAR' ? 'Sin asignar' : carrierName;
            this._renderDetailModal(filtered, title, color, { allowEntregaEdit: true });
        });
    },

    /* Tras reasignar 'entrega' desde el modal, mueve los montos en el resumen
       en memoria para que las tarjetas y la gráfica se actualicen sin recargar. */
    _applyEntregaToSummary(affected, to) {
        const cur = this._summary && this._summary.cur;
        if (!cur || !cur.stats) return;
        const key = (v) => v || 'SIN ASIGNAR';
        (affected || []).forEach(a => {
            const from = key(a.from);
            const toK = key(to);
            if (from === toK) return;
            if (!cur.dims) cur.dims = {};
            if (!cur.dims.carrier) cur.dims.carrier = {};
            const dims = cur.dims.carrier;
            if (!dims[from]) dims[from] = { monto: 0, count: 0, contado: 0, credito: 0 };
            dims[from].monto -= a.monto;
            if (!a.isNc) dims[from].count = Math.max(0, dims[from].count - 1);
            if (!dims[toK]) dims[toK] = { monto: 0, count: 0, contado: 0, credito: 0 };
            dims[toK].monto += a.monto;
            if (!a.isNc) dims[toK].count += 1;
            if (dims[from].monto <= 0.005 && dims[from].count === 0) delete dims[from];
        });
    },

    /* ── Shared modal renderer (enhanced) ── */
    _renderDetailModal(filtered, title, color, opts) {
        const options = opts || {};
        const canEditEntrega = options.allowEntregaEdit === true && !!(window.permissions && window.permissions.canEdit) && !(window.permissions && window.permissions.readOnly);
        const esc = (s) => sanitizeHTML(String((s || s === 0) ? s : ''));

        const formatDt = (d) => {
            if (!d) return '—';
            const dt = d.toDate ? d.toDate() : new Date(d);
            return dt.toLocaleDateString('es-SV', { day: '2-digit', month: '2-digit', year: 'numeric' });
        };

        const formatDtInput = (d) => formatDateForInput(d);

        filtered.sort((a, b) => {
            const fa = a.fecha && typeof a.fecha.toDate === 'function' ? a.fecha.toDate() : new Date(0);
            const fb = b.fecha && typeof b.fecha.toDate === 'function' ? b.fecha.toDate() : new Date(0);
            return fb - fa;
        });

        const total = filtered.reduce((sum, r) => sum + signedAmount(r, 'venta'), 0);

        const existingBd = document.querySelector('.dash-detail-backdrop');
        if (existingBd) existingBd.remove();
        const existingM = document.querySelector('.dash-detail-modal');
        if (existingM) existingM.remove();

        const dateRange = `${formatDtInput(this.fechaInicio)} → ${formatDtInput(this.fechaFin)}`;

        const backdrop = document.createElement('div');
        backdrop.className = 'dash-detail-backdrop';

        const iconSvg = title === 'Total Ventas'
            ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="23" y2="6"/><path d="M12 1v6m0 0L1 6m11 16v-5l-4-2 4-2 4 2-4 2v5"/></svg>'
            : title === 'Contado'
            ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>'
            : title === 'Crédito'
            ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>'
            : '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>';

        const modal = document.createElement('div');
        modal.className = 'dash-detail-modal';
        modal.innerHTML = `
            <div class="dash-detail-modal-header" style="background:linear-gradient(135deg, ${color}, ${color}dd);">
                <div class="dash-detail-modal-title">
                    <div class="dash-detail-modal-title-icon">${iconSvg}</div>
                    <div>
                        <h2>${esc(title)}</h2>
                        <p>${filtered.length} registro${filtered.length !== 1 ? 's' : ''} · ${esc(dateRange)}</p>
                    </div>
                </div>
                <button class="dash-detail-modal-close" aria-label="Cerrar">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
            </div>
            <div class="dash-detail-summary">
                <div class="dash-detail-chip dash-chip-total">
                    <span class="dash-chip-label">Total</span>
                    <span class="dash-chip-value">${this.formatMoney(total)}</span>
                </div>
            </div>
            <div class="dash-detail-search">
                <svg class="dash-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input type="text" class="dash-search-input" placeholder="Buscar por cliente, guía o empresa..." aria-label="Buscar registros">
            </div>
            <div class="dash-detail-modal-body" style="min-height:180px;">
                ${canEditEntrega ? `<div class="dash-assign-bar">
                    <label class="dash-assign-check"><input type="checkbox" data-assign-all> <span>Todos</span></label>
                    <input type="text" class="dash-assign-input" list="dash-assign-suggestions" placeholder="Entregador (ej. XPRESS)…">
                    <datalist id="dash-assign-suggestions">${['DALSE', 'INTERLOGISTIC', 'XPRESS', 'INCEDE'].map(v => `<option value="${v}">`).join('')}</datalist>
                    <button type="button" class="dash-assign-apply" data-assign-apply disabled>Asignar seleccionados</button>
                    <span class="dash-assign-count" data-assign-count>0 seleccionados</span>
                </div>` : ''}
                <div class="dash-detail-table-wrap">
                    <table class="dash-detail-table">
                        <thead>
                            <tr>
                                ${canEditEntrega ? '<th class="dash-th-check"><input type="checkbox" data-assign-all-top></th>' : ''}
                                <th class="sortable" data-key="guia">Guía <span class="sort-arrow"></span></th>
                                <th class="sortable" data-key="empresa">Empresa <span class="sort-arrow"></span></th>
                                <th class="sortable" data-key="fecha">Fecha <span class="sort-arrow"></span></th>
                                <th class="sortable" data-key="cliente">Cliente <span class="sort-arrow"></span></th>
                                <th class="sortable" data-key="venta">Venta <span class="sort-arrow"></span></th>
                                <th class="sortable" data-key="condicionPago">Condición <span class="sort-arrow"></span></th>
                                <th class="sortable" data-key="entrega">Entrega <span class="sort-arrow"></span></th>
                            </tr>
                        </thead>
                        <tbody></tbody>
                    </table>
                </div>
            </div>
            <div class="dash-detail-modal-footer">
                <button class="dash-export-excel-btn" title="Exportar a Excel">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    Exportar Excel
                </button>
                <div class="dash-detail-footer-totals">
                    <span class="dash-detail-total-label">Total</span>
                    <span class="dash-detail-total-value">${this.formatMoney(total)}</span>
                </div>
            </div>
        `;

        document.body.appendChild(backdrop);
        document.body.appendChild(modal);

        requestAnimationFrame(() => {
            backdrop.classList.add('show');
            modal.classList.add('show');
            modal.querySelector('.dash-search-input')?.focus();
        });

        let sortKey = 'fecha';
        let sortDir = -1;
        let searchTerm = '';
        let rowLimit = 80;
        const ROW_PAGE = 120;

        const renderRows = () => {
            let data = [...filtered];

            if (searchTerm) {
                const t = searchTerm.toLowerCase();
                data = data.filter(r =>
                    (r.cliente || '').toLowerCase().includes(t) ||
                    (r.guia || '').toLowerCase().includes(t) ||
                    (r.empresa || '').toLowerCase().includes(t) ||
                    (r.departamento || '').toLowerCase().includes(t) ||
                    (r.entrega || '').toLowerCase().includes(t) ||
                    (r.docNum || '').toLowerCase().includes(t)
                );
            }

            data.sort((a, b) => {
                let va, vb;
                if (sortKey === 'fecha') {
                    const toMs = (d) => {
                        if (!d) return 0;
                        const dt = typeof d.toDate === 'function' ? d.toDate() : _parseDateValue(d);
                        return dt && !isNaN(dt.getTime()) ? dt.getTime() : 0;
                    };
                    va = toMs(a.fecha);
                    vb = toMs(b.fecha);
                } else if (sortKey === 'venta') {
                    va = parseFloat(a.venta) || 0;
                    vb = parseFloat(b.venta) || 0;
                } else {
                    va = (a[sortKey] || '').toString().toLowerCase();
                    vb = (b[sortKey] || '').toString().toLowerCase();
                }
                if (va < vb) return -1 * sortDir;
                if (va > vb) return 1 * sortDir;
                return 0;
            });

            /* Filas por tandas: en un rango largo cada fila trae su bloque de
               detalle y pintar 300 de golpe tardaba ~1s dejando el modal vacío. */
            const rowsToRender = data.slice(0, rowLimit);

            const tbody = modal.querySelector('tbody');
            if (!data.length) {
                tbody.innerHTML = '<tr><td colspan="7" class="dash-detail-empty" style="padding:28px;font-size:0.95rem;">Sin registros para «' + esc(title) + '» en este rango</td></tr>';
                modal.querySelector('.dash-detail-modal-title p').textContent = `0 registros · ${dateRange}`;
                return;
            }

            const shown = data.length;
            const totalCount = filtered.length;
            const countText = (shown < totalCount
                ? `${shown} de ${totalCount} registros · ${dateRange}`
                : `${totalCount} registro${totalCount !== 1 ? 's' : ''} · ${dateRange}`) +
                (shown > rowsToRender.length ? ` · viendo ${rowsToRender.length}` : '');
            modal.querySelector('.dash-detail-modal-title p').textContent = countText;

            tbody.innerHTML = rowsToRender.map(r => {
                const cond = (r.condicionPago || '').toLowerCase().trim();
                const isContado = cond === 'contado';
                const badgeCls = isContado ? 'dash-badge-contado' : (cond === 'credito' || cond === 'crédito' ? 'dash-badge-credito' : 'dash-badge-default');
                const condLabel = isContado ? 'Contado' : (cond === 'credito' || cond === 'crédito' ? 'Crédito' : (r.condicionPago || '—'));
                const entregaCell = canEditEntrega
                    ? `<td class="dash-editable-entrega" data-edit-entrega="${esc(r.id)}" title="Clic para asignar entregador"><span class="dash-badge-ent">${esc(r.entrega || 'Sin asignar')}</span></td>`
                    : `<td><span class="dash-badge-ent">${esc(r.entrega || '—')}</span></td>`;
                const checkCell = canEditEntrega ? `<td class="dash-td-check"><input type="checkbox" data-assign-row="${esc(r.id)}"></td>` : '';
                return `<tr class="dash-row-expandable" data-id="${esc(r.id)}">
                    ${checkCell}
                    <td>${esc(r.guia || '—')}</td>
                    <td><span class="dash-badge-empresa">${esc(r.empresa || '—')}</span></td>
                    <td>${formatDt(r.fecha)}</td>
                    <td>${esc(r.cliente || '—')}</td>
                    <td class="dash-modal-amount">${this.formatMoney(signedAmount(r, 'venta'))}</td>
                    <td><span class="dash-badge-cond ${badgeCls}">${esc(condLabel)}</span></td>
                    ${entregaCell}
                </tr>
                <tr class="dash-row-detail" data-parent="${esc(r.id)}" style="display:none;">
                    <td colspan="8">
                        <div class="dash-detail-inner">
                            <div class="dash-detail-grid">
                                ${r.direccion ? `<div class="dash-detail-field"><span class="dash-detail-label">Dirección</span><span class="dash-detail-value">${esc(r.direccion)}</span></div>` : ''}
                                ${r.departamento ? `<div class="dash-detail-field"><span class="dash-detail-label">Departamento</span><span class="dash-detail-value">${esc(r.departamento)}</span></div>` : ''}
                                ${r.municipio ? `<div class="dash-detail-field"><span class="dash-detail-label">Municipio</span><span class="dash-detail-value">${esc(r.municipio)}</span></div>` : ''}
                                ${r.doc ? `<div class="dash-detail-field"><span class="dash-detail-label">Documento</span><span class="dash-detail-value">${esc(r.doc)}${r.docNum ? ' #' + esc(r.docNum) : ''}</span></div>` : ''}
                                ${r.vendedor ? `<div class="dash-detail-field"><span class="dash-detail-label">Vendedor</span><span class="dash-detail-value">${esc(r.vendedor)}</span></div>` : ''}
                                ${r.bultos ? `<div class="dash-detail-field"><span class="dash-detail-label">Bultos</span><span class="dash-detail-value">${esc(r.bultos)}</span></div>` : ''}
                                ${r.cobrador ? `<div class="dash-detail-field"><span class="dash-detail-label">Cobrador</span><span class="dash-detail-value">${esc(r.cobrador)}</span></div>` : ''}
                                ${r.costoEnvio ? `<div class="dash-detail-field"><span class="dash-detail-label">Costo Envío</span><span class="dash-detail-value">${this.formatMoney(parseFloat(r.costoEnvio) || 0)}</span></div>` : ''}
                                ${r.encargado ? `<div class="dash-detail-field"><span class="dash-detail-label">Encargado</span><span class="dash-detail-value">${esc(r.encargado)}</span></div>` : ''}
                                ${r.telefono ? `<div class="dash-detail-field"><span class="dash-detail-label">Teléfono</span><span class="dash-detail-value">${esc(r.telefono)}</span></div>` : ''}
                                ${r.observations ? `<div class="dash-detail-field dash-detail-field-full"><span class="dash-detail-label">Observaciones</span><span class="dash-detail-value">${esc(r.observations)}</span></div>` : ''}
                            </div>
                        </div>
                    </td>
                </tr>`;
            }).join('') + (data.length > rowsToRender.length
                ? `<tr><td colspan="${canEditEntrega ? 8 : 7}" style="padding:14px;text-align:center;"><button type="button" class="btn btn-secondary" data-more-rows>Mostrar ${Math.min(ROW_PAGE, data.length - rowsToRender.length)} más (quedan ${data.length - rowsToRender.length} de ${data.length})</button></td></tr>`
                : '');

            /* Delegación: un listener para toda la tabla, no uno por fila. */
            if (!tbody.dataset.bound) {
                tbody.dataset.bound = '1';
                tbody.addEventListener('click', e => {
                    if (e.target.closest('[data-more-rows]')) {
                        rowLimit += ROW_PAGE;
                        safeRenderRows();
                        return;
                    }
                    if (e.target.closest('[data-assign-row]')) return;
                    const editCell = e.target.closest('[data-edit-entrega]');
                    if (editCell) {
                        startEntregaEdit(editCell);
                        return;
                    }
                    const row = e.target.closest('.dash-row-expandable');
                    if (!row) return;
                    const id = row.dataset.id;
                    const detailRow = tbody.querySelector(`.dash-row-detail[data-parent="${id}"]`);
                    if (!detailRow) return;
                    const isVisible = detailRow.style.display !== 'none';
                    tbody.querySelectorAll('.dash-row-detail').forEach(r => r.style.display = 'none');
                    tbody.querySelectorAll('.dash-row-expandable').forEach(r => r.classList.remove('expanded'));
                    if (!isVisible) {
                        detailRow.style.display = 'table-row';
                        row.classList.add('expanded');
                    }
                });
                tbody.addEventListener('change', e => {
                    if (e.target.closest('[data-assign-row]')) updateAssignCount();
                });
            }
            if (canEditEntrega) updateAssignCount();
        };

        /* ── Asignación de entregador (individual y masiva) ── */
        const selectedAssign = new Set();
        const rowIdsInView = () => [...modal.querySelectorAll('[data-assign-row]')].map(cb => cb.dataset.assignRow);
        const updateAssignCount = () => {
            const countEl = modal.querySelector('[data-assign-count]');
            const applyBtn = modal.querySelector('[data-assign-apply]');
            const allCbs = [...modal.querySelectorAll('[data-assign-row]')];
            allCbs.forEach(cb => { cb.checked = selectedAssign.has(cb.dataset.assignRow); });
            const allBoxes = [...modal.querySelectorAll('[data-assign-all], [data-assign-all-top]')];
            allBoxes.forEach(b => { b.checked = allCbs.length > 0 && allCbs.every(cb => selectedAssign.has(cb.dataset.assignRow)); });
            if (countEl) countEl.textContent = selectedAssign.size + ' seleccionado' + (selectedAssign.size === 1 ? '' : 's');
            if (applyBtn) applyBtn.disabled = selectedAssign.size === 0;
        };
        const setAllInView = (checked) => {
            (filtered || []).forEach(r => {
                if (checked) selectedAssign.add(r.id);
                else selectedAssign.delete(r.id);
            });
            updateAssignCount();
        };
        if (canEditEntrega) {
            modal.querySelectorAll('[data-assign-all], [data-assign-all-top]').forEach(box => {
                box.addEventListener('change', () => setAllInView(box.checked));
            });
        }
        const onAssignRowChange = (e) => {
            const cb = e.target.closest('[data-assign-row]');
            if (!cb) return;
            if (cb.checked) selectedAssign.add(cb.dataset.assignRow);
            else selectedAssign.delete(cb.dataset.assignRow);
            updateAssignCount();
        };
        modal.querySelector('.dash-detail-modal-body').addEventListener('change', onAssignRowChange);

        const persistEntrega = async (ids, value) => {
            const db = firebase.firestore();
            const data = { entrega: value, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
            if (ids.length === 1) {
                await db.collection('interlogic').doc(ids[0]).update(data);
                return;
            }
            for (let i = 0; i < ids.length; i += 400) {
                const batch = db.batch();
                ids.slice(i, i + 400).forEach(id => batch.update(db.collection('interlogic').doc(id), data));
                await batch.commit();
            }
        };

        const applyEntrega = async (ids, value) => {
            const clean = String(value || '').toUpperCase().trim();
            if (!ids.length) return;
            const applyBtn = modal.querySelector('[data-assign-apply]');
            const input = modal.querySelector('.dash-assign-input');
            if (applyBtn) { applyBtn.disabled = true; applyBtn.textContent = 'Guardando…'; }
            try {
                const idSet = new Set(ids);
                const affected = [];
                (this.records || []).forEach(r => {
                    if (idSet.has(r.id)) affected.push({
                        id: r.id,
                        from: (r.entrega || '').toUpperCase().trim(),
                        monto: signedAmount(r, 'venta'),
                        isNc: r.doc === 'NC'
                    });
                });
                await persistEntrega(ids, clean);
                filtered.forEach(r => { if (idSet.has(r.id)) r.entrega = clean; });
                const recMap = {};
                (this.records || []).forEach(r => { recMap[r.id] = r; });
                ids.forEach(id => { if (recMap[id]) recMap[id].entrega = clean; });
                this._applyEntregaToSummary(affected, clean);
                showToast(ids.length + ' registro' + (ids.length === 1 ? '' : 's') + ' → ' + (clean || 'sin asignar'), 'success');
                selectedAssign.clear();
                if (input) input.value = '';
                safeRenderRows();
                updateAssignCount();
                this._scheduleRender();
            } catch (err) {
                console.error('[Dashboard] assign entrega error:', err);
                showToast('No se pudo asignar: ' + (err && err.message ? err.message : err), 'error');
            } finally {
                if (applyBtn) { applyBtn.textContent = 'Asignar seleccionados'; applyBtn.disabled = selectedAssign.size === 0; }
            }
        };

        const assignApplyBtn = modal.querySelector('[data-assign-apply]');
        if (assignApplyBtn) {
            assignApplyBtn.addEventListener('click', () => {
                const input = modal.querySelector('.dash-assign-input');
                const value = (input && input.value || '').trim();
                if (!value) { showToast('Escribe el nombre del entregador', 'warning'); if (input) input.focus(); return; }
                applyEntrega([...selectedAssign], value);
            });
        }

        /* Editor en línea para una sola fila */
        let editBox = null;
        const closeEdit = () => { if (editBox) { editBox.remove(); editBox = null; } };
        const startEntregaEdit = (cell) => {
            const id = cell.dataset.editEntrega;
            const rec = filtered.find(r => r.id === id) || (this.records || []).find(r => r.id === id);
            const current = rec ? (rec.entrega || '') : '';
            closeEdit();
            const box = document.createElement('div');
            box.className = 'dash-entrega-editor';
            box.innerHTML = `<input type="text" class="dash-entrega-editor-input" list="dash-assign-suggestions" value="${this._escapeAttr(current)}" placeholder="Entregador…">
                <button type="button" class="dash-entrega-editor-save">✓</button>
                <button type="button" class="dash-entrega-editor-cancel">✕</button>`;
            cell.style.position = 'relative';
            cell.appendChild(box);
            editBox = box;
            const input = box.querySelector('input');
            input.focus(); input.select();
            const save = () => {
                const v = input.value.trim().toUpperCase();
                closeEdit();
                if (v === String(current).toUpperCase()) return;
                applyEntrega([id], v);
            };
            box.querySelector('.dash-entrega-editor-save').onclick = save;
            box.querySelector('.dash-entrega-editor-cancel').onclick = closeEdit;
            input.addEventListener('keydown', e => {
                if (e.key === 'Enter') { e.preventDefault(); save(); }
                if (e.key === 'Escape') closeEdit();
            });
            input.addEventListener('blur', () => setTimeout(() => { if (editBox === box) closeEdit(); }, 150));
        };

        /* Si el pintado falla, que se vea el motivo en el propio modal en vez
           de dejar la tabla vacía. */
        const safeRenderRows = () => {
            try { renderRows(); } catch (err) {
                console.error('[Dashboard] detail rows error:', err);
                const tb = modal.querySelector('tbody');
                if (tb) tb.innerHTML = '<tr><td colspan="7" class="dash-detail-empty" style="padding:24px;">No se pudieron mostrar las filas: ' + esc(err && err.message ? err.message : String(err)) + '</td></tr>';
            }
        };
        safeRenderRows();

        modal.querySelector('.dash-search-input').addEventListener('input', (e) => {
            searchTerm = e.target.value;
            rowLimit = 80;
            safeRenderRows();
        });

        modal.querySelectorAll('.sortable').forEach(th => {
            th.addEventListener('click', () => {
                const key = th.dataset.key;
                if (sortKey === key) {
                    sortDir *= -1;
                } else {
                    sortKey = key;
                    sortDir = 1;
                }
                modal.querySelectorAll('.sortable').forEach(s => s.classList.remove('sorted-asc', 'sorted-desc'));
                th.classList.add(sortDir === 1 ? 'sorted-asc' : 'sorted-desc');
                safeRenderRows();
            });
        });

        function escHandler(e) {
            if (e.key === 'Escape' && document.body.contains(modal)) {
                closeModal();
            }
        }
        const closeModal = () => {
            backdrop.classList.remove('show');
            modal.classList.remove('show');
            document.removeEventListener('keydown', escHandler);
            setTimeout(() => { backdrop.remove(); modal.remove(); }, 300);
        };

        modal.querySelector('.dash-detail-modal-close').addEventListener('click', closeModal);
        backdrop.addEventListener('click', closeModal);
        document.addEventListener('keydown', escHandler);

        modal.querySelector('.dash-export-excel-btn').addEventListener('click', () => {
            this.exportDetailToExcel(filtered, title);
        });
    },

    /* ── Export detail to Excel ── */
    async exportDetailToExcel(data, title) {
        showToast('Generando Excel...', 'info');

        const sorted = [...data].sort((a, b) => {
            const toMs = (d) => {
                if (!d) return 0;
                const dt = typeof d.toDate === 'function' ? d.toDate() : _parseDateValue(d);
                return dt && !isNaN(dt.getTime()) ? dt.getTime() : 0;
            };
            return toMs(b.fecha) - toMs(a.fecha);
        });

        const formatDt = (d) => {
            if (!d) return '';
            const dt = d.toDate ? d.toDate() : new Date(d);
            return dt.toLocaleDateString('es-SV', { day: '2-digit', month: '2-digit', year: 'numeric' });
        };

        const rows = sorted.map(r => ({
            'Guía': r.guia || '',
            'Empresa': r.empresa || '',
            'Fecha': formatDt(r.fecha),
            'Cliente': r.cliente || '',
            'Dirección': r.direccion || '',
            'Departamento': r.departamento || '',
            'Municipio': r.municipio || '',
            'Documento': r.doc || '',
            'Doc #': r.docNum || '',
            'Vendedor': r.vendedor || '',
            'Condición': r.condicionPago || '',
            'Venta': signedAmount(r, 'venta'),
            'Bultos': parseInt(r.bultos) || 0,
            'Cobrador': r.cobrador || '',
            'Costo Envío': parseFloat(r.costoEnvio) || 0,
            '% Costo': parseFloat(r.costoPorcentaje) || 0,
            'Entrega': r.entrega || '',
            'Cobra': r.cobra || '',
            'Encargado': r.encargado || '',
            'Teléfono': r.telefono || '',
            'Observaciones': r.observations || ''
        }));

        try { await ensureLib('xlsx'); } catch (e) { showToast('Excel no disponible (sin conexión al CDN)', 'error'); return; }
        try {
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.json_to_sheet(rows);

            const colWidths = Object.keys(rows[0] || {}).map(k => ({
                wch: Math.max(k.length, ...rows.map(r => String(r[k] || '').length)) + 2
            }));
            ws['!cols'] = colWidths;

            XLSX.utils.book_append_sheet(wb, ws, 'Detalle');

            const fechaStr = formatDateForInput(this.fechaInicio) + '_' + formatDateForInput(this.fechaFin);
            XLSX.writeFile(wb, `${title.replace(/[^a-zA-Z0-9]/g, '_')}_${fechaStr}.xlsx`);

            showToast('Excel exportado exitosamente', 'success');
        } catch (err) {
            console.error('[Dashboard] Export Excel error:', err);
            showToast('Error al exportar Excel', 'error');
        }
    },

    /* ── Export ── */
    async exportDashboard() {
        const el = document.querySelector('.dash');
        if (!el) return;
        try { await ensureLib('html2pdf'); } catch (e) { showToast('PDF no disponible (sin conexión al CDN)', 'error'); return; }

        showToast('Generando PDF...', 'info');

        /* clonamos el dashboard en un contenedor temporal con tema claro */
        const clone = el.cloneNode(true);
        clone.style.background = '#ffffff';
        clone.style.color = '#0f172a';
        clone.querySelectorAll('.dash-tabpanel').forEach(panel => {
            panel.hidden = false;
            panel.style.display = 'block';
        });
        clone.querySelectorAll('.dash-tabs, .dash-float-pill, .dash-acum-toolbar').forEach(node => node.remove());
        clone.querySelectorAll('[style*="display:none"], [style*="display: none"]').forEach(node => {
            if (node.classList.contains('dash-vendedor-card') || node.classList.contains('dash-zona-card') || node.classList.contains('dash-carrier-card')) node.style.display = '';
        });

        /* forzamos tema claro en el clon */
        clone.querySelectorAll('[class*="dash-"]').forEach(child => {
            child.style.setProperty('--bg-primary', '#ffffff');
            child.style.setProperty('--bg-secondary', '#f8fafc');
            child.style.setProperty('--text-primary', '#0f172a');
            child.style.setProperty('--text-secondary', '#64748b');
            child.style.setProperty('--border-color', '#e2e8f0');
        });

        const wrapper = document.createElement('div');
        wrapper.style.position = 'absolute';
        wrapper.style.left = '-9999px';
        wrapper.style.top = '0';
        wrapper.style.width = '800px';
        wrapper.style.background = '#ffffff';
        wrapper.appendChild(clone);
        document.body.appendChild(wrapper);

        const opt = {
            margin: 0.4,
            filename: `dashboard-ventas-${formatDateForInput(this.fechaInicio)}.pdf`,
            image: { type: 'jpeg', quality: 0.95 },
            html2canvas: {
                scale: 2,
                useCORS: true,
                backgroundColor: '#ffffff',
                windowWidth: 800,
                onclone: (doc) => {
                    doc.querySelectorAll('.dash-chip').forEach(el => el.style.display = 'none');
                    doc.querySelectorAll('.dash-period-chips, .dash-date-pill, .dash-export-btn').forEach(el => el.style.display = 'none');
                }
            },
            jsPDF: { unit: 'in', format: 'a4', orientation: 'portrait' }
        };

        html2pdf().set(opt).from(clone).save().then(() => {
            wrapper.remove();
        }).catch(() => {
            wrapper.remove();
            showToast('Error al generar PDF', 'error');
        });
    },
});
