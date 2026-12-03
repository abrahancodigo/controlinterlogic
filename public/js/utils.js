// ===================================
// Utility Functions
// ===================================

function normalizeClientName(value) {
    return String(value || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9\s]+/g, ' ')
        .replace(/\s+/g, ' ').trim();
}

function clientNameMatchScore(targetName, candidateName) {
    const targetNorm = normalizeClientName(targetName);
    const candidateNorm = normalizeClientName(candidateName);
    if (!targetNorm || !candidateNorm) return 0;
    if (targetNorm === candidateNorm) return 1000;
    const target = targetNorm.split(' ');
    const candidate = candidateNorm.split(' ');
    const small = target.length <= candidate.length ? target : candidate;
    const big = target.length <= candidate.length ? candidate : target;
    let prefix = 0;
    while (prefix < small.length && small[prefix] === big[prefix]) prefix++;
    if (prefix === small.length) return small.length;
    const contained = small.every(token => big.includes(token));
    if (contained) return small.length;
    let shared = 0;
    target.forEach(token => { if (candidate.includes(token)) shared++; });
    return shared >= 2 ? shared : 0;
}

function pickBestClientByName(targetName, list, nameOf) {
    const getName = typeof nameOf === 'function' ? nameOf : (client => client && (client.nombre || client.nombreNorm));
    let best = null;
    let bestScore = 0;
    let tied = false;
    (list || []).forEach(item => {
        const score = clientNameMatchScore(targetName, getName(item));
        if (score > bestScore) { best = item; bestScore = score; tied = false; }
        else if (score === bestScore && score > 0) { tied = true; }
    });
    if (!best || tied) return null;
    return bestScore >= 1 ? best : null;
}

function _parseDateValue(value) {
    if (value instanceof Date) return value;
    if (value && typeof value.toDate === 'function') return value.toDate();
    if (typeof value === 'string') {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
        if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }
    return new Date(value);
}

/**
 * Format a date to a readable string
 */
function formatDate(date, includeTime = true) {
    if (!date) return '';

    const d = _parseDateValue(date);

    const options = {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    };

    if (includeTime) {
        options.hour = '2-digit';
        options.minute = '2-digit';
    }

    return includeTime ? d.toLocaleString('es-ES', options) : d.toLocaleDateString('es-ES', options);
}

/**
 * Format a date to short format (DD/MM/YYYY)
 */
function formatDateShort(date) {
    if (!date) return '';
    const d = _parseDateValue(date);
    return d.toLocaleDateString('es-ES', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
}

/**
 * Format a date to YYYY-MM-DD for input fields
 * Uses LOCAL time (not UTC) — safe for El Salvador (UTC-6).
 */
function formatDateForInput(date) {
    if (!date) return '';

    const d = _parseDateValue(date);

    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
}

/**
 * Convert any date-like value into a YYYY-MM-DD day key using LOCAL time.
 * Use this for grouping records by day — NOT toISOString() which shifts
 * the day forward/back depending on timezone (problem in UTC-6 El Salvador).
 */
function toDateKey(date) {
    if (!date) return '';
    const d = _parseDateValue(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getPeriodDates(period) {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    let s = new Date(now), e = new Date(now);
    e.setHours(23, 59, 59, 999);
    if (period === 'week') {
        s.setDate(s.getDate() - s.getDay());
    } else if (period === 'month') {
        s.setDate(1);
    } else if (period === 'quarter') {
        s.setMonth(Math.floor(s.getMonth() / 3) * 3, 1);
    }
    return { inicio: s, fin: e };
}

/**
 * Format a number with commas for thousands separator
 */
function formatNumber(num, decimals = 0) {
    if (num === null || num === undefined || num === '') return '';
    const n = Number(num);
    if (isNaN(n)) return num;
    return n.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}

/**
 * Format a currency value in USD (El Salvador)
 * Example: formatCurrency(1250.37) → "$1,250.37"
 */
function formatCurrency(num) {
    if (num === null || num === undefined || num === '') return '$0.00';
    const n = Number(num);
    if (isNaN(n)) return '$0.00';
    return '$' + n.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

/**
 * Parse a value from an Excel cell into a number, tolerating currency formats
 * (US: "$1,250.37" / ES: "$1.250,37") and stray characters ($, %, spaces,
 * quotes, non-breaking spaces). Returns 0 if it cannot parse.
 */
function parseExcelNumber(val) {
    if (val === null || val === undefined || val === '') return 0;
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    let s = String(val).trim();
    if (!s) return 0;
    // Strip currency symbols, percent, spaces (including NBSP), quotes, "USD"
    s = s.replace(/[\$%\u00A0\u202F"'`]/g, '').replace(/USD/gi, '').trim();
    if (!s) return 0;
    const hasComma = s.indexOf(',') !== -1;
    const hasDot = s.indexOf('.') !== -1;
    if (hasComma && hasDot) {
        // Both separators present: the last one is the decimal separator.
        if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
            // ES format: "1.250,37" → remove dots, replace comma with dot
            s = s.replace(/\./g, '').replace(',', '.');
        } else {
            // US format: "1,250.37" → remove commas
            s = s.replace(/,/g, '');
        }
    } else if (hasComma) {
        // Only comma. Treat as decimal separator if 1-2 digits after it,
        // otherwise it's a thousands separator to drop.
        const parts = s.split(',');
        if (parts.length === 2 && parts[1].length <= 2) {
            s = parts[0] + '.' + parts[1];
        } else {
            s = s.replace(/,/g, '');
        }
    } else if (hasDot) {
        // Only dot. If multiple dots → thousands separators (ES): drop them.
        if (s.split('.').length > 2) {
            s = s.replace(/\./g, '');
        }
    }
    const n = Number(s);
    return isNaN(n) ? 0 : n;
}

/**
 * Show a toast notification
 */
function showToast(message, type = 'info', duration = 4000) {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        container.style.cssText = 'position:fixed;top:auto;bottom:20px;right:20px;z-index:9999;display:flex;flex-direction:column;gap:8px;pointer-events:none;';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    const icons = {
        success: '✓',
        error: '✕',
        info: 'ℹ',
        warning: '⚠'
    };

    toast.innerHTML = `
        <span class="toast-icon">${icons[type] || icons.info}</span>
        <span class="toast-message">${sanitizeHTML(message)}</span>
    `;

    container.appendChild(toast);

    // Auto remove after the requested duration (default 4s)
    const ttl = Number(duration) > 0 ? Number(duration) : 4000;
    setTimeout(() => {
        toast.style.animation = 'slideOutRight 0.3s ease-out';
        setTimeout(() => toast.remove(), 300);
    }, ttl);
}

/**
 * Validate email format
 */
function isValidEmail(email) {
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return re.test(email);
}

function sanitizeUrl(url) {
    if (!url) return '';
    try {
        const u = new URL(url, location.origin);
        if (['http:', 'https:'].includes(u.protocol)) return u.href;
        if (u.protocol === 'data:' && url.startsWith('data:image/')) return url;
    } catch {}
    return '';
}

function sanitizeHref(url) {
    if (!url) return '';
    try {
        const u = new URL(url, location.origin);
        if (['http:', 'https:'].includes(u.protocol)) return u.href;
    } catch {}
    return '#';
}

/**
 * Sanitize HTML to prevent XSS
 */
function sanitizeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>"']/g, c => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'));
}

/**
 * Debounce function for performance
 */
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

/**
 * Show loading state on button
 */
function setButtonLoading(button, loading) {
    if (loading) {
        if (!button.dataset.loading) {
            button.dataset.originalHtml = button.innerHTML;
            button.dataset.loading = '1';
        }
        button.disabled = true;
        button.innerHTML = '<span>Cargando...</span>';
    } else {
        button.disabled = false;
        if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
        delete button.dataset.originalHtml;
        delete button.dataset.loading;
    }
}



/**
 * Show a custom confirmation dialog
 */
function showConfirm(title, message = '') {
    return new Promise((resolve) => {
        const modal = document.createElement('div');
        modal.className = 'modal-backdrop';

        modal.innerHTML = `
            <div class="modal-content modal-confirm">
                <div class="icon">❓</div>
                <h2 style="margin-bottom: 0.5rem;">${sanitizeHTML(title)}</h2>
                <p style="color: var(--text-secondary); margin-bottom: 2rem;">${sanitizeHTML(message)}</p>
                <div style="display: flex; gap: 1rem; justify-content: center;">
                    <button class="btn btn-secondary" id="confirm-cancel">Cancelar</button>
                    <button class="btn btn-danger" id="confirm-ok">Confirmar</button>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        let onKeyDown;
        const handleAction = (result) => {
            if (onKeyDown) document.removeEventListener('keydown', onKeyDown);
            modal.remove();
            resolve(result);
        };
        onKeyDown = (e) => { if (e.key === 'Escape') handleAction(false); };
        document.addEventListener('keydown', onKeyDown);

        modal.querySelector('#confirm-cancel').onclick = () => handleAction(false);
        modal.querySelector('#confirm-ok').onclick = () => handleAction(true);

        // Close on background click
        modal.onclick = (e) => {
            if (e.target === modal) handleAction(false);
        };
    });
}

/**
 * Get current user from Firebase Auth
 */
function getCurrentUser() {
    return firebase.auth().currentUser;
}

/**
 * Get user data from Firestore
 */
async function getUserData(uid) {
    try {
        const doc = await firebase.firestore().collection('users').doc(uid).get();
        return doc.exists ? doc.data() : null;
    } catch (error) {
        console.error('Error getting user data:', error);
        return null;
    }
}

/**
 * Check if current user is admin
 */
async function isAdmin() {
    const user = getCurrentUser();
    if (!user) return false;

    const userData = await getUserData(user.uid);
    return userData && userData.role === 'admin';
}

/**
 * Convert data URL to Blob
 */
function dataURLtoBlob(dataURL) {
    const parts = dataURL.split(',');
    const mimeMatch = parts[0].match(/:(.*?);/);
    if (!mimeMatch) throw new Error('Invalid data URL format');
    const mime = mimeMatch[1];
    const bstr = atob(parts[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);

    while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
    }

    return new Blob([u8arr], { type: mime });
}

/**
 * Download data as file
 */
function downloadFile(data, filename, mimeType) {
    const blob = new Blob([data], { type: mimeType });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}

/**
 * Print element
 */
function printElement(elementId) {
    const element = document.getElementById(elementId);
    if (!element) return;

    const printWindow = window.open('', '', 'height=600,width=800');
    if (!printWindow) { showToast('No se pudo abrir la ventana de impresión. Permite popups.', 'error'); return; }
    printWindow.document.write('<html><head><title>Imprimir</title>');
    printWindow.document.write('<link rel="stylesheet" href="css/styles.css">');
    printWindow.document.write('</head><body>');
    printWindow.document.write(element.innerHTML);
    printWindow.document.write('</body></html>');
    printWindow.document.close();

    setTimeout(() => {
        printWindow.print();
        printWindow.close();
    }, 250);
}

/**
 * Formato de moneda con signo explícito para negativos (Notas de Crédito)
 * Ejemplo: formatCurrencySigned(-150) → "-$150.00"
 */
function formatCurrencySigned(num) {
    const n = Number(num);
    if (isNaN(n)) return '$0.00';
    if (n < 0) return '-' + formatCurrency(Math.abs(n));
    return formatCurrency(n);
}

/**
 * Valor con signo: las Notas de Crédito (doc === 'NC') cuentan NEGATIVO
 * para que los totales del sistema entero las descuenten en vez de sumarlas.
 * @param {Object} record - registro de interlogic
 * @param {string} field - nombre del campo (venta, costoEnvio, bultos, etc.)
 * @returns {number} el valor con signo (negativo si es NC)
 */
function signedAmount(record, field) {
    if (!record) return 0;
    if (record.anulado === true) return 0;
    const v = Number(record[field]) || 0;
    return record.doc === 'NC' ? -Math.abs(v) : v;
}

/**
 * Descarga TODOS los documentos de una consulta en bloques (paginación con
 * cursores startAfter). Para rangos largos (meses / año completo) que superan
 * el tope de descarga normal. Cada documento cuenta como 1 lectura Firestore.
 * @param {firebase.firestore.Query} baseQuery - consulta con where/orderBy (sin limit)
 * @param {Object} options - { chunkSize, maxRecords, onProgress(totalLeidos, puedeHaberMas) }
 * @returns {Promise<Array>} todos los documentos como { id, ...data }
 */
async function fetchAllChunked(baseQuery, options = {}) {
    const chunkSize = options.chunkSize || 2000;
    let all = [];
    let cursor = null;
    for (;;) {
        let q = baseQuery.limit(chunkSize);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        const batch = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        all = all.concat(batch);
        if (options.onProgress) options.onProgress(all.length, snap.size === chunkSize);
        if (snap.size < chunkSize) break;
        cursor = snap.docs[snap.docs.length - 1];
        if (options.maxRecords && all.length >= options.maxRecords) break;
    }
    return all;
}

/**
 * Overlay de progreso para cargas de rango completo.
 */
function showFullLoadOverlay(visible, text, pct) {
    let el = document.getElementById('full-load-overlay');
    if (visible) {
        if (!el) {
            el = document.createElement('div');
            el.id = 'full-load-overlay';
            el.style.cssText = 'position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,0.55);backdrop-filter:blur(2px);';
            el.innerHTML = '<div style="background:var(--card-bg,#fff);color:var(--text-primary,#0f172a);border-radius:14px;padding:1.5rem 2rem;display:flex;flex-direction:column;align-items:center;gap:0.75rem;box-shadow:0 20px 50px rgba(0,0,0,0.3);min-width:270px;">' +
                '<div style="width:200px;"><div style="width:100%;height:5px;background:rgba(37,99,235,0.15);border-radius:999px;overflow:hidden;"><div id="full-load-fill" style="height:100%;border-radius:999px;background:#2563eb;width:0%;transition:width 0.4s ease;"></div></div><div id="full-load-pct" style="font-size:0.75rem;font-weight:700;color:#64748b;text-align:center;margin-top:0.4rem;font-variant-numeric:tabular-nums;">0%</div></div>' +
                '<div id="full-load-text" style="font-size:0.9rem;font-weight:600;text-align:center;">Descargando…</div>' +
                '<div style="font-size:0.72rem;color:#64748b;text-align:center;">Esto descarga todos los registros del rango<br>(1 lectura de Firestore por registro)</div>' +
                '</div>';
            document.body.appendChild(el);
        }
        el.style.display = 'flex';
        const t = document.getElementById('full-load-text');
        if (t && text) t.textContent = text;
        if (typeof pct === 'number') {
            const fill = document.getElementById('full-load-fill');
            const pctEl = document.getElementById('full-load-pct');
            if (fill) fill.style.width = Math.min(pct, 100) + '%';
            if (pctEl) pctEl.textContent = Math.round(pct) + '%';
        }
    } else if (el) {
        el.style.display = 'none';
    }
}

const MobileModalBack = {
    stateKey: '__mobileModalBack',
    active: false,

    init() {
        this.observer = new MutationObserver(() => this.sync());
        this.observer.observe(document.body, { childList: true, subtree: true });
        window.addEventListener('popstate', () => {
            if (!this.active) return;
            this.active = false;
            const closeButton = this.getCloseButton();
            if (closeButton) closeButton.click();
            else this.getModal()?.remove();
        });
        window.addEventListener('resize', () => this.sync());
        this.sync();
    },

    isMobile() {
        return window.innerWidth <= 768;
    },

    getModal() {
        const modals = document.querySelectorAll('.mf-sheet-root, .m-bottom-sheet, .modal-backdrop, .dash-detail-modal');
        return modals[modals.length - 1] || null;
    },

    getCloseButton() {
        const modal = this.getModal();
        if (!modal) return null;
        return modal.querySelector('[data-m-close], .m-sheet-close, .modal-close, [aria-label*="Cerrar"], #confirm-cancel, .btn-secondary');
    },

    sync() {
        const hasModal = this.isMobile() && !!this.getModal();
        if (hasModal && !this.active) {
            if (!history.state?.[this.stateKey]) history.pushState({ ...(history.state || {}), [this.stateKey]: true }, '');
            this.active = true;
        } else if (!hasModal && this.active) {
            this.active = false;
            if (history.state?.[this.stateKey]) history.back();
        }
    }
};

MobileModalBack.init();

// ===================================
// Catálogo de privilegios granulares por usuario
// - def: valor por defecto (true = habilitado para todos salvo que se quite).
// - auth.js fusiona role + userData.privileges en window.permissions.
// - users.js usa esta lista para renderizar el editor de privilegios.
// ===================================
window.PRIVILEGES = [
    { key: 'manageMetas', label: 'Metas y comisiones (Dashboard)', def: true },
    { key: 'exportData', label: 'Exportar datos (Excel / PDF)', def: true }
];

window.CDN_LIBS = {
    jspdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    html2pdf: 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js',
    exceljs: 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js',
    xlsx: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
    apexcharts: 'https://cdn.jsdelivr.net/npm/apexcharts@3.54.1/dist/apexcharts.min.js'
};

function ensureLib(name) {
    const loaded = {
        jspdf: () => typeof window.jspdf !== 'undefined' && !!window.jspdf.jsPDF,
        html2pdf: () => typeof window.html2pdf !== 'undefined',
        exceljs: () => typeof window.ExcelJS !== 'undefined',
        xlsx: () => typeof window.XLSX !== 'undefined',
        apexcharts: () => typeof window.ApexCharts !== 'undefined'
    }[name];
    if (!window.CDN_LIBS[name]) return Promise.reject(new Error('Librería desconocida: ' + name));
    if (loaded && loaded()) return Promise.resolve();
    if (!window._libPromises) window._libPromises = {};
    if (!window._libPromises[name]) {
        window._libPromises[name] = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = window.CDN_LIBS[name];
            s.onload = () => resolve();
            s.onerror = () => {
                window._libPromises[name] = null;
                reject(new Error('No se pudo cargar ' + name));
            };
            document.head.appendChild(s);
        });
    }
    return window._libPromises[name] || Promise.reject(new Error('No se pudo cargar ' + name));
}

window.addEventListener('load', () => {
    ['jspdf', 'html2pdf', 'exceljs', 'xlsx', 'apexcharts'].forEach(name => ensureLib(name).catch(() => {}));
});
