// ===================================
// Dashboard - Core Module (state, render entry & data loading)
// ===================================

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
            <p class="dash-trend-hint" style="margin:0 0 8px;padding:0 16px;font-size:0.8rem;color:var(--text-secondary,#64748b);">Barras: Total mensual · Líneas: Contado y Crédito<span class="dash-trend-swipe"> · Desliza para ver más →</span></p>
            <div class="dash-trend-scroll">
                <div class="dash-chart-body" id="dash-trend-chart"></div>
            </div>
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
};

window.Dashboard = Dashboard;
