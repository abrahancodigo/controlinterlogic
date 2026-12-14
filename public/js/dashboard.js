// Tope del listener en tiempo real (solo día actual). Cada doc = 1 lectura
// Firestore + 1 lectura extra por usuario conectado por cada escritura.
// Períodos históricos NO usan listener: se cargan con get() (cacheable, sin fan-out).
const DASHBOARD_MAX_RECORDS = 800;
// Tarjetas de ranking que se pintan de verdad (el resto se calcula pero no se
// construye en el DOM: con rangos largos eran miles de tarjetas ocultas).
const DASH_CARDS_TOP = 5;
const DASH_CARDS_MAX = 50;
const DASH_DAY_CARDS_MAX = 120;
const DASH_CHART_BARS_MAX = 20;
// Un rango ya descargado se reutiliza este tiempo: volver a un rango anterior,
// cambiar filtros de dimensión o reabrir el módulo no cuesta lecturas.
const DASH_RANGE_CACHE_TTL = 600000;
const DASH_PREV_MAX_RECORDS = 10000;
const DASH_MAX_RECORDS = 25000;
const DASH_SUMMARY_MIN_DAYS = 45;

const Dashboard = {
    records: [],
    prevRecords: [],
    fechaInicio: null,
    fechaFin: null,
    unsubscribe: null,
    charts: {},
    chartInit: false,
    themeObserver: null,
    dimFilters: { vendedor: '', empresa: '', zona: '', municipio: '', cliente: '', condicion: '' },
    metas: {},
    comisiones: {},
    _configLoaded: false,
    _agg: null,
    _riesgo: null,
    _summaryMode: false,
    _summary: null,
    _detailRecordsLoaded: false,
    _trendKey: null,
    _trendMonths: null,
    _rangeCache: {},
    _rangeDebounce: null,
    _metaMonthKey: '',
    _metaMonthKeySel: '',
    _chartPalette: [
        '#4F46E5', '#F43F5E', '#10B981', '#F59E0B', '#06B6D4',
        '#EC4899', '#84CC16', '#8B5CF6', '#F97316', '#14B8A6',
        '#EF4444', '#0EA5E9', '#A855F7', '#22C55E', '#EAB308'
    ],
    _chartBrandColors: { DALSE: '#8B5CF6', INTERLOGISTIC: '#3B82F6', XPRESS: '#EF4444', INCEDE: '#F59E0B' },

    init() {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        this.fechaInicio = new Date(today);
        this.fechaFin = new Date(today);
        this.fechaFin.setHours(23, 59, 59, 999);
    },

    /* ── Period helpers ── */
    getPeriodDates(period) {
        return getPeriodDates(period);
    },

    getPrevPeriod(inicio, fin) {
        const dur = fin.getTime() - inicio.getTime() + 1;
        return {
            inicio: new Date(inicio.getTime() - dur),
            fin: new Date(inicio.getTime() - 1)
        };
    },

    /* ── Main render ── */
    async render() {
        const area = document.getElementById('content-area');
        if (!area) return;
        const renderToken = this._renderToken = {};
        this.init();
        const modAvailable = key => window.ModuleRegistry ? ModuleRegistry.has(key) : true;

        const dateInicio = formatDateForInput(this.fechaInicio);
        const dateFin = formatDateForInput(this.fechaFin);
        const todayLabel = this.formatDateFull(new Date());
        // Saludo dinámico según hora — toque humano tipo app nativa
        area.innerHTML = `
<div class="dash">
    <section class="mobile-home" aria-label="Tu operación">
        <div class="mobile-home-heading"><p class="mf-eyebrow">TU OPERACIÓN, A MANO</p><h1>Todo listo para avanzar.</h1><p>Revisa tus entregas y organiza el siguiente paso.</p></div>
        <div class="mobile-work-grid">
            ${modAvailable('interlogic') ? `<button type="button" class="mobile-work-card" data-home-action="pending"><span class="mobile-work-icon">${this._kpiIcon('credito')}</span><strong id="home-pending">—</strong><span>Pendientes de entrega</span><small>Ver registros <span aria-hidden="true">↗</span></small></button>` : ''}
            ${modAvailable('interlogic') ? `<button type="button" class="mobile-work-card delivered" data-home-action="delivered"><span class="mobile-work-icon">${this._kpiIcon('dalse')}</span><strong id="home-delivered">—</strong><span>Entregadas</span><small>Consultar detalle <span aria-hidden="true">↗</span></small></button>` : ''}
        </div>
        <p class="mobile-scope" id="home-scope">Cargando el período seleccionado…</p>
        <div class="mobile-home-actions">
            ${window.permissions?.canCreate && modAvailable('interlogic') ? '<button type="button" class="btn btn-primary" data-home-action="new">+ Nuevo registro</button>' : ''}
            ${modAvailable('problemas') ? '<button type="button" class="mobile-incident-link" data-home-action="problems">Revisar incidencias <span aria-hidden="true">→</span></button>' : ''}
        </div>
    </section>
    <div class="dash-topbar">
        <div class="dash-topbar-title">
            <h1>Resumen de ventas</h1>
            <p id="dash-range-label">${todayLabel}</p>
        </div>
        <div class="dash-topbar-controls">
            <div class="dash-period-chips" id="dash-period-chips">
                <button class="dash-chip active" data-period="today">Hoy</button>
                <button class="dash-chip" data-period="week">Semana</button>
                <button class="dash-chip" data-period="month">Mes</button>
                <button class="dash-chip" data-period="quarter">Trimestre</button>
                <button class="dash-chip" data-period="custom">Personalizado</button>
            </div>
            <div class="dash-date-pill">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                <label class="dash-date-field"><span>Desde</span><input type="date" id="dash-date-inicio" value="${dateInicio}" class="dash-pill-input"></label>
                        <span class="dash-pill-sep">→</span>
                         <label class="dash-date-field"><span>Hasta</span><input type="date" id="dash-date-fin" value="${dateFin}" class="dash-pill-input"></label>
                    </div>
                    <button class="dash-export-btn" id="dash-export-btn" title="Exportar Dashboard">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    </button>
                </div>
            </div>

            <div class="dash-filters" id="dash-filters"></div>

            <div id="dash-insights" class="dash-insights" aria-live="polite"></div>

    <div class="dash-kpi-grid" id="dash-kpi-grid"></div>

    <div id="dash-truncated-warn" style="display:none;margin:0 0 16px;padding:10px 14px;border-radius:10px;background:#fff7ed;border:1px solid #fed7aa;color:#b45309;font-size:0.85rem;font-weight:600;">
        ⚠️ El día supera los 800 registros: estos totales muestran solo los 800 más recientes. Elige un rango de fechas (o “Personalizado”) para cargar el día completo.
    </div>

    <button type="button" class="mobile-analysis-toggle" data-home-action="analysis" aria-expanded="false" aria-controls="mobile-sales-analysis">Ver análisis de ventas <span aria-hidden="true">↗</span></button>

    <div id="mobile-sales-analysis" class="mobile-sales-analysis">
    <div class="dash-tabs" role="tablist" aria-label="Dimensiones del dashboard">
        <button class="dash-tab active" role="tab" aria-selected="true" data-tab="resumen">Resumen</button>
        <button class="dash-tab" role="tab" aria-selected="false" data-tab="vendedor">Vendedor</button>
        <button class="dash-tab" role="tab" data-tab="zona">Departamento</button>
        <button class="dash-tab" role="tab" data-tab="entregador">Entregador</button>
        <button class="dash-tab" role="tab" data-tab="matriz">Matriz</button>
        <button class="dash-tab" role="tab" data-tab="dia">Por día</button>
        <button class="dash-tab" role="tab" data-tab="tendencia">Tendencia</button>
        <button class="dash-tab" role="tab" data-tab="cliente">Cliente</button>
        <button class="dash-tab" role="tab" data-tab="empresa">Empresa</button>
        <button class="dash-tab" role="tab" data-tab="municipio">Municipio</button>
    </div>

    <div class="dash-tabpanels">
    <div class="dash-tabpanel" data-panel="resumen">
    <div class="dash-charts-row" style="margin-top:16px;">
        <div class="dash-chart-card">
            <div class="dash-chart-header"><h3>Contado vs Crédito</h3><span class="dash-chart-total" id="dash-donut-chart-total"></span></div>
            <div class="dash-chart-body" id="dash-donut-chart"></div>
        </div>
        <div class="dash-chart-card">
            <div class="dash-chart-header"><h3>Dalse vs Incede</h3><span class="dash-chart-total" id="dash-incede-chart-total"></span></div>
            <div class="dash-chart-body" id="dash-incede-chart"></div>
        </div>
    </div>
    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/></svg>
            <h2 class="dash-section-title">Detalle completo del periodo</h2>
            <span class="dash-section-badge" id="dash-resumen-count"></span>
            <span style="flex:1;"></span>
            <button class="dash-acum-btn dash-export-tab" data-export="resumen">📥 Excel (detalle)</button>
        </div>
    </div>
    </div>
    <div class="dash-tabpanel" data-panel="vendedor" hidden>
    <div class="dash-charts-row" style="margin-top:16px;">
        <div class="dash-chart-card">
            <div class="dash-chart-header"><h3>Ventas por Vendedor</h3><span class="dash-chart-total" id="dash-vendedor-chart-total"></span></div>
            <div class="dash-chart-body" id="dash-vendedor-chart"></div>
        </div>
        <div class="dash-chart-card">
            <div class="dash-chart-header"><h3>Participación por Vendedor</h3><span class="dash-chart-total" id="dash-acum-chart-total"></span></div>
            <div class="dash-chart-body" style="display:flex;align-items:stretch;gap:24px;flex-wrap:wrap;">
                <div class="dash-acum-list-wrap" style="flex:0.6;min-width:220px;">
                    <div class="dash-acum-toolbar">
                        <button class="dash-acum-btn" id="dash-acum-select-all">Seleccionar Todos</button>
                        <button class="dash-acum-btn" id="dash-acum-deselect-all">Deseleccionar Todos</button>
                        <div class="dash-acum-total-wrap">
                            <span class="dash-acum-total-label">Total Acumulado</span>
                            <span class="dash-acum-total" id="dash-acum-total-value">$0</span>
                        </div>
                    </div>
                    <div class="dash-acum-list" id="dash-acum-list"></div>
                </div>
                <div style="flex:1.4;min-width:320px;max-width:546px;" id="dash-acum-chart"></div>
            </div>
        </div>
    </div>

    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            <h2 class="dash-section-title">Ranking de Vendedores</h2>
            <span class="dash-section-badge" id="dash-vendedor-resumen"></span>
            <span style="flex:1;"></span>
            <button class="dash-acum-btn" id="dash-metas-btn" style="display:none;">🎯 Metas</button>
            <button class="dash-acum-btn dash-export-tab" data-export="vendedor">📥 Excel</button>
            <button class="dash-acum-btn" id="dash-vendedor-toggle">Ver todos</button>
        </div>
        <div id="dash-vendedor-content">
            <div class="dash-vendedor-grid" id="dash-vendedor-grid"></div>
        </div>
    </div>
    </div>
    <div class="dash-tabpanel" data-panel="zona" hidden>
    <div class="dash-charts-row" style="margin-top:16px;">
        <div class="dash-chart-card dash-chart-full">
            <div class="dash-chart-header"><h3>Ventas por Departamento</h3><span class="dash-chart-total" id="dash-zona-chart-total"></span></div>
            <div class="dash-chart-body" id="dash-zona-chart"></div>
        </div>
    </div>

    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            <h2 class="dash-section-title">Ranking de Departamentos</h2>
            <span class="dash-section-badge" id="dash-zona-resumen"></span>
            <span style="flex:1;"></span>
            <button class="dash-acum-btn dash-export-tab" data-export="zona">📥 Excel</button>
            <button class="dash-acum-btn" id="dash-zona-toggle">Ver todos</button>
        </div>
        <div id="dash-zona-content">
            <div class="dash-zona-grid" id="dash-zona-grid"></div>
        </div>
    </div>
    </div>
    <div class="dash-tabpanel" data-panel="entregador" hidden>
    <div class="dash-charts-row" style="margin-top:16px;">
        <div class="dash-chart-card dash-chart-full" id="dash-bar-chart-card">
            <div class="dash-chart-header"><h3>Ventas por Entregador</h3><span class="dash-chart-total" id="dash-bar-chart-total"></span></div>
            <div class="dash-chart-body" id="dash-bar-chart"></div>
        </div>
    </div>

    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
            <h2 class="dash-section-title">Ranking de Entregadores</h2>
            <span style="flex:1;"></span>
            <button class="dash-acum-btn dash-export-tab" data-export="carrier">📥 Excel</button>
            <button class="dash-acum-btn" id="dash-carrier-toggle">Ver todos</button>
        </div>
        <div class="dash-carrier-grid" id="dash-carrier-stats"></div>
    </div>
    </div>
    <div class="dash-tabpanel" data-panel="matriz" hidden>
    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg>
            <h2 class="dash-section-title">Matriz Vendedor × Departamento</h2>
            <span class="dash-section-badge" id="dash-matriz-resumen"></span>
        </div>
        <div id="dash-matriz-content">
            <div class="dash-matrix-wrap">
                <table class="dash-table dash-matrix-table" id="dash-matrix-table">
                    <thead id="dash-matrix-thead"></thead>
                    <tbody id="dash-matrix-tbody"></tbody>
                </table>
            </div>
            <p class="dash-matrix-legend">
                <span class="dash-legend-dot dash-legend-dot-contado"></span>Contado
                <span class="dash-legend-dot dash-legend-dot-credito" style="margin-left:1rem;"></span>Crédito
                <span style="margin-left:1rem;color:var(--text-secondary);font-size:0.75rem;">Click en celda para filtrar x vendedor/zona</span>
            </p>
        </div>
    </div>
    </div>
    <div class="dash-tabpanel" data-panel="dia" hidden>
    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
            <h2 class="dash-section-title">Detalle por Día</h2>
            <span class="dash-section-badge" id="dash-dia-resumen"></span>
            <span style="flex:1;"></span>
            <button class="dash-acum-btn dash-export-tab" data-export="dia">📥 Excel</button>
        </div>
        <div class="dash-day-grid" id="dash-day-cards"></div>
    </div>
    </div>
    <div class="dash-tabpanel" data-panel="tendencia" hidden>
    <div class="dash-charts-row" style="margin-top:16px;">
        <div class="dash-chart-card dash-chart-full">
            <div class="dash-chart-header"><h3>Evolución mensual (últimos 6 meses)</h3><span class="dash-chart-total" id="dash-trend-total"></span></div>
            <div class="dash-chart-body" id="dash-trend-chart"></div>
        </div>
    </div>
    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>
            <h2 class="dash-section-title">Resumen mensual</h2>
            <span style="flex:1;"></span>
            <button class="dash-acum-btn dash-export-tab" data-export="tendencia">📥 Excel</button>
        </div>
        <div id="dash-trend-table"></div>
    </div>
    </div>
    <div class="dash-tabpanel" data-panel="cliente" hidden>
    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/></svg>
            <h2 class="dash-section-title">Top Clientes</h2>
            <span class="dash-section-badge" id="dash-cliente-resumen"></span>
            <span style="flex:1;"></span>
            <button class="dash-acum-btn dash-export-tab" data-export="cliente">📥 Excel</button>
            <button class="dash-acum-btn" id="dash-cliente-toggle">Ver todos</button>
        </div>
        <div id="dash-cliente-content">
            <div class="dash-zona-grid" id="dash-cliente-grid"></div>
        </div>
    </div>
    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
            <h2 class="dash-section-title">Clientes en riesgo</h2>
            <span class="dash-section-badge" id="dash-riesgo-resumen"></span>
        </div>
        <div id="dash-riesgo-content" class="dash-riesgo-grid"></div>
    </div>
    </div>
    <div class="dash-tabpanel" data-panel="empresa" hidden>
    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/></svg>
            <h2 class="dash-section-title">Ventas por Empresa</h2>
            <span class="dash-section-badge" id="dash-empresa-resumen"></span>
            <span style="flex:1;"></span>
            <button class="dash-acum-btn dash-export-tab" data-export="empresa">📥 Excel</button>
            <button class="dash-acum-btn" id="dash-empresa-toggle">Ver todos</button>
        </div>
        <div id="dash-empresa-content">
            <div class="dash-zona-grid" id="dash-empresa-grid"></div>
        </div>
    </div>
    </div>
    <div class="dash-tabpanel" data-panel="municipio" hidden>
    <div class="dash-section" style="margin-top:16px;">
        <div class="dash-section-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            <h2 class="dash-section-title">Ventas por Municipio</h2>
            <span class="dash-section-badge" id="dash-municipio-resumen"></span>
            <span style="flex:1;"></span>
            <button class="dash-acum-btn dash-export-tab" data-export="municipio">📥 Excel</button>
            <button class="dash-acum-btn" id="dash-municipio-toggle">Ver todos</button>
        </div>
        <div id="dash-municipio-content">
            <div class="dash-zona-grid" id="dash-municipio-grid"></div>
        </div>
    </div>
    </div>
    </div>

    </div>
    <!-- Pill flotante: total siempre a la vista, tap = volver arriba -->
    <button class="dash-float-pill" id="dash-float-pill" aria-label="Volver arriba">
        <span class="dash-float-pill-icon">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>
        </span>
        <span class="dash-float-pill-total" id="dash-float-pill-total">$0.00</span>
        <span class="dash-float-pill-count" id="dash-float-pill-count">0 ent.</span>
    </button>
</div>`;

        document.querySelectorAll('.dash-tabpanel').forEach(panel => { panel.hidden = false; });
        this.setupEvents();
        this._renderDimFilters();
        this._loadDashboardConfig();
        document.querySelector('.dash')?.classList.add('dash-ready');
        this.subscribeToData();
        this.initCharts().then(() => {
            if (this._renderToken === renderToken && this.chartInit) this._scheduleRender();
        }).catch(error => {
            if (this._renderToken !== renderToken) return;
            this._chartsLoading = false;
            console.error('[Dashboard] Charts error:', error);
            showToast('No se pudieron cargar los gráficos', 'warning');
        });
    },

    applyCustomDates() {
        const iv = document.getElementById('dash-date-inicio').value;
        const fv = document.getElementById('dash-date-fin').value;
        if (!iv || !fv) { showToast('Selecciona ambas fechas', 'error'); return; }
        if (iv > fv) { showToast('La fecha inicial no puede ser posterior a la final', 'error'); return; }
        const inicio = new Date(iv + 'T00:00:00');
        const fin = new Date(fv + 'T23:59:59.999');
        document.querySelectorAll('.dash-chip').forEach(c => c.classList.toggle('active', c.dataset.period === 'custom'));
        document.querySelector('.dash')?.classList.add('dash-custom-dates');
        if (this.fechaInicio.getTime() === inicio.getTime() && this.fechaFin.getTime() === fin.getTime()) return;
        /* "Desde" y "Hasta" disparan dos change seguidos: espera a que el usuario
           termine y descarga una sola vez (antes eran dos rangos completos). */
        clearTimeout(this._rangeDebounce);
        this._rangeDebounce = setTimeout(() => {
            this._rangeDebounce = null;
            this.fechaInicio = inicio;
            this.fechaFin = fin;
            this.subscribeToData();
        }, 400);
    },

    /* ── Events ── */
    setupEvents() {
        document.querySelectorAll('.dash-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                document.querySelectorAll('.dash-chip').forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                const period = chip.dataset.period;
                document.querySelector('.dash')?.classList.toggle('dash-custom-dates', period === 'custom');
                if (period === 'custom') return;
                clearTimeout(this._rangeDebounce);
                this._rangeDebounce = null;
                const d = this.getPeriodDates(period);
                this.fechaInicio = d.inicio;
                this.fechaFin = d.fin;
                document.getElementById('dash-date-inicio').value = formatDateForInput(d.inicio);
                document.getElementById('dash-date-fin').value = formatDateForInput(d.fin);
                this.subscribeToData();
            });
        });

        const exportBtn = document.getElementById('dash-export-btn');
        if (exportBtn) {
            exportBtn.addEventListener('click', () => this.exportDashboard());
        }

        /* ── Export por pestaña + botón Metas ── */
        const dashRoot = document.querySelector('.dash');
        if (dashRoot && !dashRoot.dataset.exportBound) {
            dashRoot.dataset.exportBound = '1';
            dashRoot.addEventListener('click', e => {
                const exp = e.target.closest('.dash-export-tab');
                if (exp) { this._exportTab(exp.dataset.export); return; }
                if (e.target.closest('#dash-metas-btn')) { this.showMetasModal(); }
            });
        }
        const perm = window.permissions || {};
        const metasBtn = document.getElementById('dash-metas-btn');
        if (metasBtn && perm.manageMetas !== false) metasBtn.style.display = '';
        if (perm.exportData === false) {
            document.querySelectorAll('.dash-export-tab, #dash-export-btn').forEach(b => { b.style.display = 'none'; });
        }

        /* ── KPI cards dinámicas ── */
        const kpiGrid = document.getElementById('dash-kpi-grid');
        if (kpiGrid) this._renderKpiGrid();

        /* ── Tabs + ranking toggles ── */
        this._setupTabs();
        this._setupRankToggles();
        this._updateRangeLabel();

        const area = document.getElementById('content-area');
        if (area && !this._dateChangeDelegated) {
            this._dateChangeDelegated = true;
            area.addEventListener('change', e => {
                if (e.target.id === 'dash-date-inicio' || e.target.id === 'dash-date-fin') this.applyCustomDates();
            });
        }
        if (area && !this._homeDelegated) {
            this._homeDelegated = true;
            area.addEventListener('click', async e => {
                const button = e.target.closest('[data-home-action]');
                if (!button || button.disabled) return;
                const action = button.dataset.homeAction;
                if (action === 'analysis') {
                    const open = document.querySelector('.dash')?.classList.toggle('dash-analysis-open');
                    button.setAttribute('aria-expanded', String(!!open));
                    button.innerHTML = (open ? 'Ocultar análisis de ventas' : 'Ver análisis de ventas') + ' <span aria-hidden="true">' + (open ? '−' : '↗') + '</span>';
                    requestAnimationFrame(() => this._resizeCharts(true));
                    return;
                }
                const start = formatDateForInput(this.fechaInicio), end = formatDateForInput(this.fechaFin);
                if (['pending', 'delivered', 'new'].includes(action)) {
                    button.disabled = true;
                    try {
                        if (window.Interlogic) {
                            Interlogic.filters.startDate = start;
                            Interlogic.filters.endDate = end;
                            Interlogic.filters.search = '';
                            Object.keys(Interlogic.filters).forEach(key => {
                                if (Array.isArray(Interlogic.filters[key])) Interlogic.filters[key] = [];
                            });
                            Interlogic.mobileStatus = action === 'new' ? 'all' : action;
                        }
                        await App.loadModule('interlogic');
                        if (action === 'new' && window.Interlogic && App.currentModule === 'interlogic') Interlogic.showMobileForm();
                    } finally { button.disabled = false; }
                } else if (action === 'problems') App.loadModule('problemas');
            });
        }

        /* ── Pill flotante: aparece al pasar los KPIs, tap = scroll to top ── */
        const floatPill = document.getElementById('dash-float-pill');
        if (floatPill) {
            floatPill.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
            if ('IntersectionObserver' in window) {
                const kpiGridEl = document.querySelector('.dash-kpi-grid');
                if (kpiGrid) {
                    if (this._pillIO) this._pillIO.disconnect();
                    this._pillIO = new IntersectionObserver(entries => {
                        entries.forEach(en => floatPill.classList.toggle('show', !en.isIntersecting && en.boundingClientRect.bottom <= 80));
                    }, { rootMargin: '-80px 0px 0px 0px', threshold: 0 });
                    this._pillIO.observe(kpiGridEl);
                }
            }
        }
    },

    /* ── Firestore subscriptions ── */
    // Tiempo real estricto solo para el día actual (vista por defecto).
    // Semana/mes/trimestre/personalizado → get() una sola vez: sin fan-out y
    // cacheable gracias a la persistencia offline.
    _isTodayPeriod() {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const i = new Date(this.fechaInicio); i.setHours(0, 0, 0, 0);
        const f = new Date(this.fechaFin); f.setHours(0, 0, 0, 0);
        return i.getTime() === today.getTime() && f.getTime() === today.getTime();
    },

    _scopeQuery(query) {
        const scope = window.permissions && window.permissions.entregaScope;
        return Array.isArray(scope) && scope.length ? query.where('entrega', 'in', scope) : query;
    },

    _rangeKey(inicio, fin) {
        const scope = (window.permissions && window.permissions.entregaScope) || [];
        return formatDateForInput(inicio) + '|' + formatDateForInput(fin) + '|' + scope.join(',');
    },

    _cacheGet(key) {
        const hit = this._rangeCache[key];
        if (!hit) return null;
        if (Date.now() - hit.at > DASH_RANGE_CACHE_TTL) { delete this._rangeCache[key]; return null; }
        return hit.records;
    },

    _cacheSet(key, records) {
        this._rangeCache[key] = { at: Date.now(), records };
        const keys = Object.keys(this._rangeCache);
        if (keys.length > 4) keys.slice(0, keys.length - 4).forEach(k => { delete this._rangeCache[k]; });
    },

    _canUseSummary() {
        if (Object.values(this.dimFilters || {}).some(Boolean)) return false;
        const scope = window.permissions && window.permissions.entregaScope;
        if (Array.isArray(scope) && scope.length) return false;
        const days = Math.round((this.fechaFin - this.fechaInicio) / 86400000) + 1;
        return days > DASH_SUMMARY_MIN_DAYS;
    },

    async _loadSummary(requestKey, rangeKey) {
        showFullLoadOverlay(true, 'Cargando resumen del rango…', 40);
        try {
            const fn = firebase.functions().httpsCallable('getDailySummaries');
            const start = formatDateForInput(this.fechaInicio);
            const end = formatDateForInput(this.fechaFin);
            const prev = this.getPrevPeriod(this.fechaInicio, this.fechaFin);
            const prevStart = formatDateForInput(prev.inicio);
            const prevEnd = formatDateForInput(prev.fin);
            const [curRes, prevRes] = await Promise.all([
                fn({ start, end }),
                fn({ start: prevStart, end: prevEnd }).catch(() => null)
            ]);
            if (this._prevRequestKey !== requestKey) return;
            this._summary = { cur: curRes.data, prev: prevRes && prevRes.data };
            this._summaryMode = true;
            this.records = [];
            this.prevRecords = [];
            this._truncated = false;
            this._detailRecordsLoaded = false;
            const warnEl = document.getElementById('dash-truncated-warn');
            if (warnEl) warnEl.style.display = 'none';
            this._scheduleRender();
        } catch (err) {
            console.error('[Dashboard] summary load error:', err);
            if (this._prevRequestKey !== requestKey) return;
            this._summaryMode = false;
            this._summary = null;
            const reason = (err && (err.code || err.message)) || 'error desconocido';
            showToast('Resumen no disponible (' + reason + '). Cargando registros…', 'warning');
            this._fetchRangeRecords(requestKey, rangeKey);
            return;
        }
        if (this._prevRequestKey === requestKey) showFullLoadOverlay(false);
    },

    _fetchRangeRecords(requestKey, rangeKey) {
        const baseQuery = this._scopeQuery(firebase.firestore().collection('interlogic'))
            .where('fecha', '>=', this.fechaInicio)
            .where('fecha', '<=', this.fechaFin)
            .orderBy('fecha', 'desc');
        showFullLoadOverlay(true, 'Descargando el rango…', 0);
        fetchAllChunked(baseQuery, {
            chunkSize: 2000,
            maxRecords: DASH_MAX_RECORDS,
            onProgress: total => showFullLoadOverlay(true, 'Descargando ' + total.toLocaleString('en-US') + ' registros…', Math.min(95, Math.round(total / 300)))
        })
            .then(all => {
                if (this._prevRequestKey !== requestKey) return;
                this._cacheSet(rangeKey, all);
                this.records = all.filter(r => r.anulado !== true);
                this._truncated = all.length >= DASH_MAX_RECORDS;
                const warnEl = document.getElementById('dash-truncated-warn');
                if (warnEl) warnEl.style.display = this._truncated ? 'block' : 'none';
                this._scheduleRender();
            })
            .catch(err => {
                console.error('[Dashboard] Firestore error:', err);
                if (this._prevRequestKey === requestKey) showFullLoadOverlay(false);
                showToast('Error al cargar datos', 'error');
            })
            .finally(() => { if (this._prevRequestKey === requestKey) showFullLoadOverlay(false); });
    },

    async _ensureRecords() {
        if (!this._summaryMode) return;
        if (this.records.length > 0) return;
        if (this._ensureRecordsPromise) return this._ensureRecordsPromise;
        const requestKey = this._prevRequestKey;
        const rangeKey = this._rangeKey(this.fechaInicio, this.fechaFin);
        this._ensureRecordsPromise = new Promise(resolve => {
            const baseQuery = this._scopeQuery(firebase.firestore().collection('interlogic'))
                .where('fecha', '>=', this.fechaInicio)
                .where('fecha', '<=', this.fechaFin)
                .orderBy('fecha', 'desc');
            fetchAllChunked(baseQuery, { chunkSize: 2000, maxRecords: DASH_MAX_RECORDS })
                .then(all => {
                    if (this._prevRequestKey === requestKey) {
                        this.records = all.filter(r => r.anulado !== true);
                        this._cacheSet(rangeKey, all);
                        this._detailRecordsLoaded = true;
                    }
                    resolve();
                })
                .catch(() => resolve())
                .finally(() => { this._ensureRecordsPromise = null; });
        });
        return this._ensureRecordsPromise;
    },

    subscribeToData() {
        if (this.unsubscribe) { this.unsubscribe(); this.unsubscribe = null; }
        const requestKey = this._prevRequestKey = {};
        this.prevRecords = [];
        this._trendKey = null;
        this._trendRawKey = null;
        this._summaryMode = false;
        this._summary = null;

        const rangeKey = this._rangeKey(this.fechaInicio, this.fechaFin);
        const cached = this._cacheGet(rangeKey);

        const finish = (docs, truncated) => {
            if (this._prevRequestKey !== requestKey) return;
            this.records = docs.filter(r => r.anulado !== true);
            this._truncated = truncated;
            const warnEl = document.getElementById('dash-truncated-warn');
            if (warnEl) warnEl.style.display = this._truncated ? 'block' : 'none';
            this._scheduleRender();
        };

        const onError = (err) => {
            console.error('[Dashboard] Firestore error:', err);
            if (this._prevRequestKey === requestKey) showFullLoadOverlay(false);
            showToast('Error al cargar datos', 'error');
        };

        if (cached) {
            finish(cached, false);
        } else if (this._isTodayPeriod()) {
            const baseQuery = this._scopeQuery(firebase.firestore().collection('interlogic'))
                .where('fecha', '>=', this.fechaInicio)
                .where('fecha', '<=', this.fechaFin)
                .orderBy('fecha', 'desc');
            this.unsubscribe = baseQuery.limit(DASHBOARD_MAX_RECORDS).onSnapshot(snap => {
                finish(snap.docs.map(d => ({ id: d.id, ...d.data() })), snap.size >= DASHBOARD_MAX_RECORDS);
            }, onError);
        } else if (this._canUseSummary()) {
            this._loadSummary(requestKey, rangeKey);
            return;
        } else {
            this._fetchRangeRecords(requestKey, rangeKey);
        }
        setTimeout(() => {
            if (this._prevRequestKey === requestKey && !this._summaryMode) this.fetchPrevPeriod();
        }, 50);
    },

    _renderNow() {
        this._populateDimFilters();
        this.computeAndRender();
        this.updateDeltas();
    },

    /* Coalesce: varias fuentes (datos del rango, periodo anterior, fin de los
       gráficos) piden render casi al mismo tiempo. Antes se hacían 2-3 renders
       completos del dashboard por carga. */
    _scheduleRender() {
        if (this._renderTimer) return;
        this._renderTimer = setTimeout(() => {
            this._renderTimer = null;
            this._renderNow();
        }, 60);
    },

    fetchPrevPeriod() {
        const requestKey = this._prevRequestKey;
        const prev = this.getPrevPeriod(this.fechaInicio, this.fechaFin);
        const prevKey = this._rangeKey(prev.inicio, prev.fin);
        const cached = this._cacheGet(prevKey);
        if (cached) {
            this.prevRecords = cached.filter(r => r.anulado !== true);
            this._scheduleRender();
            return;
        }
        fetchAllChunked(
            this._scopeQuery(firebase.firestore().collection('interlogic'))
                .where('fecha', '>=', prev.inicio)
                .where('fecha', '<=', prev.fin)
                .orderBy('fecha', 'desc'),
            { chunkSize: 2000, maxRecords: DASH_PREV_MAX_RECORDS }
        )
            .then(all => {
                if (this._prevRequestKey !== requestKey) return;
                this._cacheSet(prevKey, all);
                this.prevRecords = all.filter(r => r.anulado !== true);
                this._scheduleRender();
            })
            .catch(() => {});
    },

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
                    { name: 'Total', type: 'area', data: buckets.map(b => Math.round(b.total)) },
                    { name: 'Contado', data: buckets.map(b => Math.round(b.contado)) },
                    { name: 'Crédito', data: buckets.map(b => Math.round(b.credito)) }
                ]
            });
        }
        requestAnimationFrame(() => this._resizeCharts());
    },

    _renderTrendTable() {
        const box = document.getElementById('dash-trend-table');
        if (!box || !this._trendMonths) return;
        box.innerHTML = `<div class="table-container" style="overflow-x:auto;"><table class="data-table" style="font-size:0.85rem;">
            <thead><tr><th>Mes</th><th style="text-align:right;">Ventas</th><th style="text-align:right;">Entregas</th></tr></thead>
            <tbody>${this._trendMonths.map(b => `<tr><td>${b.label}</td><td style="text-align:right;">${this.formatMoney(b.total)}</td><td style="text-align:right;">${b.count}</td></tr>`).join('')}</tbody>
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
                chart: { background: 'transparent', type: 'line', fontFamily: 'Inter, sans-serif', height: 380, toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: true, speed: 950, dynamicAnimation: { enabled: true, speed: 550 } }, dropShadow: { enabled: true, top: 6, left: 0, blur: 12, color: theme === 'dark' ? '#000000' : '#7c3aed', opacity: theme === 'dark' ? 0.45 : 0.20 } },
                series: [
                    { name: 'Total', type: 'area', data: [] },
                    { name: 'Contado', data: [] },
                    { name: 'Crédito', data: [] }
                ],
                colors: ['#4F46E5', '#22C55E', '#F59E0B'],
                fill: { type: 'gradient', gradient: { shade: 'dark', type: 'vertical', opacityFrom: 0.52, opacityTo: 0.04, stops: [0, 92] } },
                stroke: { curve: 'smooth', width: [4, 2.5, 2.5], lineCap: 'round' },
                markers: { size: 0, strokeWidth: 2, strokeColors: theme === 'dark' ? '#0f172a' : '#ffffff', hover: { size: 6, sizeOffset: 2 } },
                xaxis: { categories: [], labels: { style: { colors: mutedColor, fontFamily: 'Inter, sans-serif' } } },
                yaxis: { labels: { formatter: v => '$' + Number(v || 0).toLocaleString('en-US'), style: { colors: labelColor, fontFamily: 'Inter, sans-serif' } } },
                grid: { borderColor: theme === 'dark' ? '#334155' : '#e2e8f0', strokeDashArray: 6, padding: { left: 10, right: 14 } },
                legend: { position: 'top', horizontalAlign: 'right', labels: { colors: labelColor }, fontFamily: 'Inter, sans-serif', fontWeight: 600, markers: { size: 7, strokeWidth: 0, offsetX: -2 } },
                dataLabels: { enabled: false },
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
        const _handleChartResize = _debounce(() => { this._resizeCharts(); }, 120);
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

    /* ── Helpers ── */
    formatDateFull(date) {
        const days = ['Domingo', 'Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado'];
        const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        return `${days[date.getDay()]} ${date.getDate()} de ${months[date.getMonth()]}`;
    },

    formatDateShort(date) {
        const days = ['Dom', 'Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab'];
        const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
        return `${days[date.getDay()]} ${date.getDate()} ${months[date.getMonth()]}`;
    },

    formatMonthShort(m) {
        return ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'][m] || '';
    },

    /* Helper: actualiza el badge de total de un chart */
    _setChartTotal(elementId, total, count) {
        const el = document.getElementById(elementId);
        if (!el) return;
        const money = this._moneyFull(total);
        if (count && count > 0) {
            el.innerHTML = '<span class="dash-chart-total-money">' + money + '</span><span class="dash-chart-total-count">' + count + ' entrega' + (count !== 1 ? 's' : '') + '</span>';
        } else {
            el.innerHTML = '<span class="dash-chart-total-money">' + money + '</span>';
        }
    },

    /* Un solo Intl.NumberFormat reutilizado: toLocaleString con opciones crea
       un formateador nuevo en cada llamada (era el mayor costo del render). */
    _numFmt: null,
    _fmt() {
        if (!this._numFmt) this._numFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return this._numFmt;
    },
    _moneyFull(v) {
        const n = Number(v) || 0;
        return (n < 0 ? '-$' : '$') + this._fmt().format(Math.abs(n));
    },
    formatMoney(amount) {
        return this._moneyFull(amount);
    },

    formatNumber(num) {
        return this._fmt().format(Number(num) || 0);
    },

    /* ── Helpers: ajustar tipografía de KPI si el monto es largo ── */
    _fitKpiValues() {
        if (window.innerWidth > 768) return;
        document.querySelectorAll('.dash-kpi-value').forEach(el => {
            const len = (el.dataset.raw != null ? this.formatMoney(el.dataset.raw) : (el.textContent || '')).length;
            el.setAttribute('data-long', len > 11 ? 'true' : 'false');
        });
        // Scroll hint: marca contenedores que realmente pueden hacer scroll
        requestAnimationFrame(() => {
            document.querySelectorAll('.dash-matrix-wrap, .dash-table-wrap, .dash-table-card-wrap').forEach(w => {
                const canScroll = w.scrollWidth > w.clientWidth + 4;
                w.classList.toggle('is-scrollable', canScroll);
            });
        });
    },

    /* ── Cleanup ── */
    destroy() {
        this._renderToken = null;
        this._prevRequestKey = null;
        clearTimeout(this._rangeDebounce);
        this._rangeDebounce = null;
        showFullLoadOverlay(false);
        clearTimeout(this._renderTimer);
        this._renderTimer = null;
        this._renderPending = false;
        if (this.unsubscribe) { this.unsubscribe(); this.unsubscribe = null; }
        if (this.themeObserver) { this.themeObserver.disconnect(); this.themeObserver = null; }
        if (this._dashRO) { try{ this._dashRO.disconnect(); }catch(e){} this._dashRO = null; }
        if (this._pillIO) { try{ this._pillIO.disconnect(); }catch(e){} this._pillIO = null; }
        if (this._handleChartResize) {
            window.removeEventListener('orientationchange', this._handleChartResize);
            window.removeEventListener('resize', this._handleChartResize);
            this._handleChartResize = null;
        }
        Object.values(this.charts).forEach(c => { if (c && typeof c.destroy === 'function') c.destroy(); });
        this.charts = {};
        this.chartInit = false;
        this._chartsLoading = false;
        this._acumInit = false;
        this.acumSelectedVendors = new Set();
        this.records = [];
        this.prevRecords = [];
        window.Dashboard._vendedorChartNames = null;
        window.Dashboard._zonaChartNames = null;
        window.Dashboard.barTotal = 0;
    }
};

window.Dashboard = Dashboard;

if (window.ModuleRegistry) {
    ModuleRegistry.register({
        key: 'dashboard',
        label: 'Dashboard',
        render: () => Dashboard.render(),
        cleanup: () => Dashboard.destroy()
    });
}
