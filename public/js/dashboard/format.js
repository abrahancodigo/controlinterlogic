// ===================================
// Dashboard - Formatting helpers, cleanup & module registration
// ===================================

Object.assign(Dashboard, {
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
});

if (window.ModuleRegistry) {
    ModuleRegistry.register({
        key: 'dashboard',
        label: 'Dashboard',
        render: () => Dashboard.render(),
        cleanup: () => Dashboard.destroy()
    });
}
