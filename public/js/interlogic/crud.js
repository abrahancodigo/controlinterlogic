// ===================================
// Interlogic - CRUD Module (Create, Read, Update, Delete)
// ===================================

// Tope del listener en tiempo real (solo día actual). Cada doc = 1 lectura Firestore
// y 1 lectura extra por usuario conectado cuando alguien escribe.
// Rangos históricos NO usan listener: se cargan con get() bajo demanda (loadFullRange).
const RT_MAX_RECORDS = 800;

const InterlogicCRUD = {
    _entregaScope() {
        const scope = window.permissions && window.permissions.entregaScope;
        return Array.isArray(scope) && scope.length ? scope : null;
    },

    _scopeQuery(query) {
        const scope = this._entregaScope();
        return scope ? query.where('entrega', 'in', scope) : query;
    },

    _ncCcfUpdate(ccfData, deltaCents) {
        const cobradoActualCents = toCents(ccfData.montoCobrado || (ccfData.cobrado === true ? ccfData.venta : 0));
        const ventaCCFCents = toCents(ccfData.venta || 0);
        const nuevoCobradoCents = Math.max(0, cobradoActualCents + deltaCents);
        const nuevoPendienteCents = Math.max(0, ventaCCFCents - nuevoCobradoCents);
        return {
            montoCobrado: nuevoCobradoCents / 100,
            montoPendiente: nuevoPendienteCents / 100,
            estadoCobro: nuevoCobradoCents >= ventaCCFCents ? 'pagado' : (nuevoCobradoCents > 0 ? 'parcial' : 'pendiente'),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        };
    },

    async _applyNcDelta(db, ccfId, deltaCents, batch) {
        if (!ccfId || !deltaCents) return false;
        const ccfDoc = await db.collection('interlogic').doc(ccfId).get();
        if (!ccfDoc.exists) return false;
        const update = this._ncCcfUpdate(ccfDoc.data(), deltaCents);
        if (batch) batch.update(db.collection('interlogic').doc(ccfId), update);
        else await db.collection('interlogic').doc(ccfId).update(update);
        return true;
    },

    _normalizeClientName(value) {
        return String(value || '')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase().replace(/\s+/g, ' ').trim();
    },

    async _fetchCCFRecords(clienteLower) {
        const target = this._normalizeClientName(clienteLower);
        this._ccfCache = this._ccfCache || {};
        if (this._ccfCache[target]) return this._ccfCache[target];
        const db = firebase.firestore();
        const scope = this._entregaScope();
        let all;
        if (scope) {
            // Evita dos operadores `in` en una misma consulta.
            const ccf = await fetchAllChunked(db.collection('interlogic').where('doc', '==', 'CCF').where('entrega', 'in', scope), { chunkSize: 2000 });
            const ft = await fetchAllChunked(db.collection('interlogic').where('doc', '==', 'FT').where('entrega', 'in', scope), { chunkSize: 2000 });
            all = ccf.concat(ft);
        } else {
            const base = db.collection('interlogic').where('doc', 'in', ['CCF', 'FT']);
            all = await fetchAllChunked(base, { chunkSize: 2000 });
        }
        let recs = all.filter(r =>
            r.anulado !== true &&
            this._normalizeClientName(r.cliente) === target
        );
        if (recs.length === 0) {
            recs = all.filter(r =>
                r.anulado !== true &&
                this._normalizeClientName(r.cliente).includes(target)
            );
        }
        const keys = Object.keys(this._ccfCache);
        if (keys.length >= 5) delete this._ccfCache[keys[0]];
        this._ccfCache[target] = recs;
        return recs;
    },

    _setClientObservation(divId, client) {
        const obsDiv = document.getElementById(divId);
        if (!obsDiv) return;
        const obs = String((client && client.observacionEntrega) || '').trim();
        if (obs) {
            obsDiv.textContent = '📦 ' + obs;
            obsDiv.style.display = 'block';
        } else {
            obsDiv.textContent = '';
            obsDiv.style.display = 'none';
        }
    },

    async _findClientByName(name) {
        const raw = String(name || '').trim();
        const target = this._normalizeClientName(raw);
        if (!target) return null;
        const nameOf = (c) => this._normalizeClientName(c.nombre || c.nombreNorm || '');
        const findExact = (list) => (list || []).find(c =>
            this._normalizeClientName(c.nombre) === target ||
            this._normalizeClientName(c.nombreNorm) === target
        ) || null;
        const findLoose = (list) => {
            const hits = (list || []).filter(c => {
                const n = nameOf(c);
                return n && n.includes(target);
            });
            if (hits.length === 1) return hits[0];
            if (hits.length > 1) {
                const startsWith = hits.filter(c => nameOf(c).startsWith(target));
                if (startsWith.length === 1) return startsWith[0];
            }
            return null;
        };
        const search = (list) => findExact(list) || findLoose(list);

        let client = search(window.Clientes?.records);
        if (client) return client;
        if (window.Clientes?.loadRecords) {
            try { await window.Clientes.loadRecords(); } catch (e) { }
            client = search(window.Clientes?.records);
            if (client) return client;
        }
        client = search(Interlogic._clientSearchCache);
        if (client) return client;
        const db = firebase.firestore();
        try {
            const snap = await db.collection('clientes').where('nombreNorm', '==', raw.toLowerCase().replace(/\s+/g, ' ').trim()).limit(1).get();
            if (!snap.empty) return { id: snap.docs[0].id, ...snap.docs[0].data() };
        } catch (e) { }
        try {
            const snap = await db.collection('clientes').where('nombre', '==', raw.replace(/\s+/g, ' ').trim()).limit(1).get();
            if (!snap.empty) return { id: snap.docs[0].id, ...snap.docs[0].data() };
        } catch (e) { }
        return null;
    },

    async _showClientObservation(divId, name) {
        let client = await this._findClientByName(name);
        if (!client && window.Clientes?.refreshRecords) {
            try { await window.Clientes.refreshRecords(); } catch (e) { }
            Interlogic._clientSearchCache = null;
            client = await this._findClientByName(name);
        }
        if (!client && name) {
            console.warn('[obs] Cliente no encontrado:', name, '| Clientes en memoria:', window.Clientes?.records?.length || 0);
        }
        this._setClientObservation(divId, client);
    },

    // Tiempo real estricto solo para el día actual (listener pequeño y barato).
    // Cualquier rango histórico (meses atrás) se carga una sola vez con get()
    // vía loadFullRange(): mismo resultado, sin fan-out de lecturas.
    _isTodayRange() {
        const today = getLocalDateString();
        return this.filters.startDate === today && this.filters.endDate === today;
    },

    async loadRecords(useDateRange = false) {
        if (this._loadingRecords) return;
        this._loadingRecords = true;
        if (this.unsubscribe) {
            this.unsubscribe();
            this.unsubscribe = null;
        }

        // Recarga de vista actual: si hay fechas definidas, usar el rango (no el fallback de 90 días).
        if (!useDateRange && this.filters.startDate && this.filters.endDate) {
            useDateRange = true;
        }

        // Rango histórico → carga completa por get() (una sola lectura, luego cacheada).
        if (useDateRange && !this._isTodayRange()) {
            this._loadingRecords = false;
            return this.loadFullRange();
        }

        const db = firebase.firestore();
        let query;

        if (useDateRange) {
            const startDate = this.filters.startDate || getLocalDateString();
            let endDate = this.filters.endDate || getLocalDateString();
            const sParts = startDate.split('-').map(Number);
            const eParts = endDate.split('-').map(Number);
            const startTs = firebase.firestore.Timestamp.fromDate(new Date(sParts[0], sParts[1]-1, sParts[2], 0, 0, 0));
            const endTs = firebase.firestore.Timestamp.fromDate(new Date(eParts[0], eParts[1]-1, eParts[2], 23, 59, 59, 999));

            query = this._scopeQuery(db.collection('interlogic')
                .where('fecha', '>=', startTs)
                .where('fecha', '<=', endTs)
                .orderBy('fecha', 'desc')
                .limit(RT_MAX_RECORDS));
        } else {
            const ninetyDaysAgo = new Date();
            ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
            ninetyDaysAgo.setHours(0, 0, 0, 0);
            const startTs = firebase.firestore.Timestamp.fromDate(ninetyDaysAgo);

            query = this._scopeQuery(db.collection('interlogic')
                .where('createdAt', '>=', startTs)
                .orderBy('createdAt', 'desc')
                .limit(RT_MAX_RECORDS));
        }

        try {
            this.unsubscribe = query.onSnapshot(snapshot => {
                this.records = snapshot.docs.map(doc => ({
                    id: doc.id,
                    ...doc.data()
                }));
                this._truncated = snapshot.size >= RT_MAX_RECORDS;
                this._fullMode = false;
                this._ccfCache = {};

                this.scheduleApplyFilters();

                if (this.loading) {
                    this.loading = false;
                }
            }, error => {
                this.renderLoadError();
                console.error('Error in real-time listener:', error);
                showToast('Error en sincronización: ' + error.message, 'error');
            });
        } catch (e) {
            this.renderLoadError();
            console.error('Error setting up listener:', e);
            showToast('Error al cargar datos. Verifica el índice de Firestore.', 'error');
            this._loadingRecords = false;
        }
        this._loadingRecords = false;
    },

    async loadFullRange() {
        if (this._loadingRecords) return;
        this._loadingRecords = true;

        if (this.unsubscribe) {
            this.unsubscribe();
            this.unsubscribe = null;
        }

        const startDate = this.filters.startDate || getLocalDateString();
        let endDate = this.filters.endDate || getLocalDateString();
        const sParts = startDate.split('-').map(Number);
        const eParts = endDate.split('-').map(Number);
        const startTs = firebase.firestore.Timestamp.fromDate(new Date(sParts[0], sParts[1] - 1, sParts[2], 0, 0, 0));
        const endTs = firebase.firestore.Timestamp.fromDate(new Date(eParts[0], eParts[1] - 1, eParts[2], 23, 59, 59, 999));

        const db = firebase.firestore();
        const baseQuery = this._scopeQuery(db.collection('interlogic')
            .where('fecha', '>=', startTs)
            .where('fecha', '<=', endTs)
            .orderBy('fecha', 'desc'));

        showFullLoadOverlay(true, 'Descargando registros del rango…', 0);

        try {
            const all = await fetchAllChunked(baseQuery, {
                chunkSize: 2000,
                onProgress: (total, maybeMore) => {
                    const est = maybeMore ? Math.min(total / 50, 95) : 100;
                    showFullLoadOverlay(true, `Descargados ${total.toLocaleString()} registros…`, est);
                }
            });

            this.records = all;
            this._truncated = false;
            this._fullMode = true;
            this._ccfCache = {};

            if (this.loading) this.loading = false;
            this.applyFilters();
            showToast('✓ Rango completo cargado (' + all.length.toLocaleString() + ' registros). Modo tiempo real desactivado.', 'success');
        } catch (err) {
            this.renderLoadError();
            console.error('Error en loadFullRange:', err);
            showToast('Error al cargar el rango completo: ' + err.message, 'error');
        } finally {
            showFullLoadOverlay(false);
            this._loadingRecords = false;
        }
    },

    async reloadListener(useDateRange = false) {
        this._loadingRecords = false;
        this._fullMode = false;
        await this.loadRecords(useDateRange);
    },

    showForm(recordId = null, sourceRecord = null) {
        if (recordId && !window.permissions?.canEdit) {
            showToast('No tienes permisos para editar registros', 'error');
            return;
        }
        if (!recordId && !window.permissions?.canCreate) {
            showToast('No tienes permisos para crear registros', 'error');
            return;
        }

        const record = recordId ? this.records.find(r => r.id === recordId) : null;
        if (recordId && !record) {
            showToast('No se encontró el registro para editar', 'error');
            return;
        }
        if (record && record.anulado === true) {
            showToast('Reactiva el registro antes de editarlo', 'warning');
            return;
        }
        const prefill = sourceRecord || ((!recordId && !sourceRecord) ? (() => {
            try { return JSON.parse(localStorage.getItem('il_last_values') || '{}'); } catch (e) { return {}; }
        })() : null);

        let dateValue = '';
        if (record && record.fecha) {
            const date = record.fecha.toDate ? record.fecha.toDate() : new Date(record.fecha);
            dateValue = formatDateForInput(date);
        } else if (sourceRecord && sourceRecord.fecha) {
            const date = sourceRecord.fecha.toDate ? sourceRecord.fecha.toDate() : new Date(sourceRecord.fecha);
            dateValue = formatDateForInput(date);
        } else if (!recordId) {
            dateValue = formatDateForInput(new Date());
        }

        let impresaValue = '';
        if (record && record.impresa) {
            const date = record.impresa.toDate ? record.impresa.toDate() : new Date(record.impresa);
            impresaValue = formatDateForInput(date);
        } else if (sourceRecord && sourceRecord.impresa) {
            const date = sourceRecord.impresa.toDate ? sourceRecord.impresa.toDate() : new Date(sourceRecord.impresa);
            impresaValue = formatDateForInput(date);
        }

        const val = (field) => {
            if (record) return record[field] || '';
            if (sourceRecord) return sourceRecord[field] || '';
            if (prefill && prefill[field]) return prefill[field];
            return '';
        };
        const responsibleOptions = field => Array.from(new Set(['DALSE', 'INTERLOGISTIC', 'XPRESS'].concat(this.getDistinctValues(field)))).filter(Boolean);
        const entregaOptions = responsibleOptions('entrega');
        const cobraOptions = responsibleOptions('cobra');
        const customEntrega = !!val('entrega') && !entregaOptions.includes(val('entrega'));
        const customCobra = !!val('cobra') && !cobraOptions.includes(val('cobra'));

        var self = this;
        const modal = document.createElement('div');
        modal.className = 'modal-backdrop';

        modal.innerHTML = `
            <div class="premium-modal" style="max-width: 680px;">
                <div class="premium-modal-header">
                    <div class="premium-modal-title">
                        <div class="premium-modal-icon">${record ? '✏️' : (sourceRecord ? '📋' : '➕')}</div>
                        <div>
                            <h2>${record ? 'Editar Registro' : (sourceRecord ? 'Duplicar Registro' : 'Nuevo Registro')}</h2>
                            <p>${record ? 'Modifica los datos de este envío' : (sourceRecord ? 'Crea una copia de un registro existente' : 'Completa los datos del nuevo envío')}</p>
                        </div>
                    </div>
                    <button class="premium-close" data-il-close type="button">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                </div>

                <div class="premium-modal-body">
                    <form id="interlogic-form">
                        <div class="form-section">
                            <div class="form-section-header">
                                <span class="form-step">1</span>
                                <h3>Información del Documento</h3>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">
                                <div class="form-group">
                                    <label>Guía</label>
                                    <input type="number" id="il-guia" value="${sourceRecord ? '' : (record ? sanitizeHTML(record.guia || '') : '')}">
                                </div>
                                <div class="form-group">
                                    <label>Empresa</label>
                                    <select id="il-empresa">
                                        <option value="" ${!val('empresa') ? 'selected' : ''}>Seleccionar...</option>
                                        <option value="DALSE" ${val('empresa') === 'DALSE' ? 'selected' : ''}>DALSE</option>
                                        <option value="INCEDE" ${val('empresa') === 'INCEDE' ? 'selected' : ''}>INCEDE</option>
                                    </select>
                                </div>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-top: 0.75rem;">
                                <div class="form-group">
                                    <label for="il-impresa">Impresa</label>
                                    <input type="date" id="il-impresa" value="${impresaValue}">
                                </div>
                                <div class="form-group">
                                    <label for="il-fecha">Fecha *</label>
                                    <input type="date" id="il-fecha" value="${dateValue}" required>
                                </div>
                            </div>
                            <div class="form-group" style="margin-top: 0.75rem;">
                                <label>Documento</label>
                                <div style="display: flex; gap: 0.5rem;">
                                    <select id="il-doc" style="flex: 1;">
                                        <option value="" ${!val('doc') ? 'selected' : ''}>Tipo...</option>
                                        <option value="CCF" ${val('doc') === 'CCF' ? 'selected' : ''}>CCF</option>
                                        <option value="FT" ${val('doc') === 'FT' ? 'selected' : ''}>FT</option>
                                        <option value="NC" ${val('doc') === 'NC' ? 'selected' : ''}>NC</option>
                                        <option value="PRE" ${val('doc') === 'PRE' ? 'selected' : ''}>PRE</option>
                                    </select>
                                    <input type="text" id="il-docNum" placeholder="#" value="${sourceRecord ? '' : (record ? sanitizeHTML(record.docNum || '') : '')}" style="flex: 1;">
                                </div>
                            </div>
                        </div>

                        <div class="form-section">
                            <div class="form-section-header">
                                <span class="form-step">2</span>
                                <h3>Información del Cliente</h3>
                            </div>
                            <div class="form-group" style="position: relative;">
                                <label for="il-cliente">Cliente *</label>
                                <input type="text" id="il-cliente" autocomplete="off" required value="${sourceRecord ? sanitizeHTML(sourceRecord.cliente || '').replace(/"/g, '&quot;') : (record ? sanitizeHTML(record.cliente || '').replace(/"/g, '&quot;') : '')}">
                                <div id="il-cliente-suggestions" style="display: none; position: absolute; top: 100%; left: 0; right: 0; background: white; border: 1px solid var(--gray-300); border-radius: var(--radius-md); box-shadow: var(--shadow-lg); z-index: 1300; max-height: 200px; overflow-y: auto;"></div>
                            </div>
                            <div id="il-cliente-observacion" class="cliente-observacion" style="display: none; margin-top: 0.5rem; padding: 0.6rem 0.75rem; background: #fef2f2; border: 1px solid #fca5a5; border-radius: var(--radius-md); color: #dc2626; font-size: 0.85rem; font-weight: 600; line-height: 1.4;"></div>
                            <div class="form-group" style="margin-top: 0.75rem;">
                                <label>Dirección</label>
                                <input type="text" id="il-direccion" placeholder="Dirección del cliente" value="${sanitizeHTML(val('direccion')).replace(/"/g, '&quot;')}">
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-top: 0.75rem;">
                                <div class="form-group">
                                    <label>Teléfono (WhatsApp)</label>
                                    <input type="text" id="il-telefono" placeholder="Ej: 50370000000" value="${sourceRecord ? sanitizeHTML(sourceRecord.telefono || '').replace(/"/g, '&quot;') : (record ? sanitizeHTML(record.telefono || '').replace(/"/g, '&quot;') : '')}">
                                </div>
                                <div class="form-group">
                                    <label>Departamento</label>
                                    <input type="text" id="il-departamento" value="${sanitizeHTML(val('departamento')).replace(/"/g, '&quot;')}">
                                </div>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-top: 0.75rem;">
                                <div class="form-group">
                                    <label>Municipio</label>
                                    <input type="text" id="il-municipio" value="${sanitizeHTML(val('municipio')).replace(/"/g, '&quot;')}">
                                </div>
                                <div></div>
                            </div>
                        </div>

                        <div class="form-section">
                            <div class="form-section-header">
                                <span class="form-step">3</span>
                                <h3>Detalles de Venta</h3>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">
                                <div class="form-group">
                                    <label>Vendedor</label>
                                    <input type="text" id="il-vendedor" value="${sanitizeHTML(val('vendedor')).replace(/"/g, '&quot;')}">
                                </div>
                                <div class="form-group">
                                    <label for="il-venta">Venta ($) *</label>
                                    <input type="number" id="il-venta" step="0.01" required value="${sourceRecord ? (sourceRecord.venta || '') : (record ? record.venta : '')}">
                                </div>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-top: 0.75rem;">
                                <div class="form-group">
                                    <label>Bultos</label>
                                    <input type="number" id="il-bultos" value="${sourceRecord ? (sourceRecord.bultos || '') : (record ? record.bultos : '')}">
                                </div>
                                <div class="form-group">
                                    <label>Condición Pago</label>
                                    <select id="il-condicionPago">
                                        <option value="" ${!val('condicionPago') ? 'selected' : ''}>Seleccionar...</option>
                                        <option value="Contado" ${val('condicionPago') === 'Contado' ? 'selected' : ''}>Contado</option>
                                        <option value="Crédito" ${val('condicionPago') === 'Crédito' ? 'selected' : ''}>Crédito</option>
                                    </select>
                                </div>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-top: 0.75rem;">
                                <div class="form-group">
                                    <label for="il-entrega">Entrega</label>
                                    <select id="il-entrega" data-custom-input="il-entrega-custom">
                                        <option value="" ${!val('entrega') ? 'selected' : ''}>Seleccionar...</option>
                                        ${entregaOptions.map(e => `<option value="${sanitizeHTML(e).replace(/"/g, '&quot;')}" ${val('entrega') === e ? 'selected' : ''}>${sanitizeHTML(e)}</option>`).join('')}
                                        <option value="" data-custom ${customEntrega ? 'selected' : ''}>Otro (escribir)</option>
                                    </select>
                                    <input type="text" id="il-entrega-custom" aria-label="Otro responsable de entrega" placeholder="Escribe quién entrega..." value="${customEntrega ? sanitizeHTML(val('entrega')).replace(/"/g, '&quot;') : ''}" style="${customEntrega ? '' : 'display: none;'} margin-top: 0.5rem;">
                                </div>
                                <div class="form-group">
                                    <label for="il-cobra">Cobra</label>
                                    <select id="il-cobra" data-custom-input="il-cobra-custom">
                                        <option value="" ${!val('cobra') ? 'selected' : ''}>Seleccionar...</option>
                                        ${cobraOptions.map(e => `<option value="${sanitizeHTML(e).replace(/"/g, '&quot;')}" ${val('cobra') === e ? 'selected' : ''}>${sanitizeHTML(e)}</option>`).join('')}
                                        <option value="" data-custom ${customCobra ? 'selected' : ''}>Otro (escribir)</option>
                                    </select>
                                    <input type="text" id="il-cobra-custom" aria-label="Otro responsable de cobro" placeholder="Escribe quién cobra..." value="${customCobra ? sanitizeHTML(val('cobra')).replace(/"/g, '&quot;') : ''}" style="${customCobra ? '' : 'display: none;'} margin-top: 0.5rem;">
                                </div>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-top: 0.75rem;">
                                <div class="form-group">
                                    <label>Encargado</label>
                                    <input type="text" id="il-encargado" list="encargados-list" value="${sanitizeHTML(val('encargado')).replace(/"/g, '&quot;')}">
                                    <datalist id="encargados-list">
                                        ${this.getDistinctValues('encargado').map(function(e) { return '<option value="' + sanitizeHTML(e) + '">'; }).join('')}
                                    </datalist>
                                </div>
                                <div class="form-group" id="il-cobrador-group">
                                    <label>Cajas</label>
                                    <input type="number" id="il-cobrador" value="${sanitizeHTML(sourceRecord ? (sourceRecord.cobrador || '') : (record ? record.cobrador || '' : '')).replace(/"/g, '&quot;')}">
                                </div>
                                <div class="form-group" id="il-plazo-group">
                                    <label>Plazo Pago (días)</label>
                                    <input type="number" id="il-plazo" value="30" min="1" max="365">
                                </div>
                            </div>
                        </div>

                        <div id="il-nc-fields" style="display: none; margin-top: 1rem; padding: 1rem; background: #fffbeb; border-radius: var(--radius-md); border: 1px solid #f59e0b;">
                            <div style="font-weight:700; font-size:0.85rem; margin-bottom:0.75rem; color:#92400e;">📋 Opciones de Nota de Crédito</div>
                            <div class="form-group">
                                <label>Afecta saldo de algún CCF/FT</label>
                                <select id="il-nc-afectaSaldo">
                                    <option value="no">No - NC general (no afecta ningún documento)</option>
                                    <option value="si">Sí - Descontar del saldo de un CCF/FT específico</option>
                                </select>
                            </div>
                            <div id="il-nc-ccf-group" style="display: none; margin-top: 0.75rem;">
                                <div class="form-group">
                                    <label>Seleccionar CCF/FT del cliente</label>
                                    <select id="il-nc-interlogicId" style="width: 100%;">
                                        <option value="">-- Seleccionar CCF/FT --</option>
                                    </select>
                                    <div id="il-nc-ccf-info" style="display:none; margin-top:0.5rem; padding:0.5rem; background:white; border-radius:var(--radius-sm); font-size:0.8rem; border:1px solid var(--gray-200);"></div>
                                </div>
                            </div>
                        </div>

                        <div class="form-section" style="margin-bottom: 0;">
                            <div class="form-section-header">
                                <span class="form-step" style="background: linear-gradient(135deg, var(--gray-500), var(--gray-600));">📝</span>
                                <h3>Observaciones</h3>
                            </div>
                            <textarea id="il-observations" rows="3" placeholder="Notas u observaciones sobre este registro..." style="width: 100%; padding: 0.75rem 1rem; border: 2px solid var(--gray-200); border-radius: 16px; font-family: var(--font-family); font-size: 0.9rem; resize: vertical; line-height: 1.6; transition: border-color 0.25s, box-shadow 0.25s;">${sourceRecord ? sanitizeHTML(sourceRecord.observations || '') : (record ? sanitizeHTML(record.observations || '') : '')}</textarea>
                        </div>
                    </form>
                </div>

                <div class="premium-modal-footer">
                    ${!recordId ? '<button type="button" class="btn btn-secondary" id="btn-il-save-another">💾+ Guardar y Agregar Otro</button>' : ''}
                    <button type="submit" class="btn btn-primary" id="btn-il-save" form="interlogic-form">💾 Guardar Registro</button>
                    <button type="button" class="btn btn-ghost" data-il-cancel>Cancelar</button>
                </div>
            </div>
    `;

        const closeModal = () => { self._saveAndAddAnother = false; modal.remove(); };
        modal.addEventListener('click', (e) => {
            if (e.target === modal || e.target.closest('[data-il-close]') || e.target.closest('[data-il-cancel]')) closeModal();
        });

        document.body.appendChild(modal);

        modal.addEventListener('change', function(e) {
            var select = e.target.closest('select[data-custom-input]');
            if (!select) return;
            var input = modal.querySelector('#' + select.dataset.customInput);
            if (input) input.style.display = select.selectedOptions[0]?.hasAttribute('data-custom') ? '' : 'none';
        });

        const responsibleValue = field => {
            const select = modal.querySelector('#il-' + field);
            return (select.selectedOptions[0]?.hasAttribute('data-custom') ? modal.querySelector('#il-' + field + '-custom').value : select.value).trim();
        };

        if (record && record.cliente) {
            self._showClientObservation('il-cliente-observacion', record.cliente);
        }

        var plazoGroup = document.getElementById('il-plazo-group');
        var plazoInput = document.getElementById('il-plazo');
        var condicionSelect = document.getElementById('il-condicionPago');
        var togglePlazo = function() {
            var isCredito = condicionSelect.value === 'Crédito';
            if (plazoGroup) plazoGroup.style.display = isCredito ? 'block' : 'none';
            if (plazoInput) plazoInput.disabled = !isCredito;
        };
        condicionSelect.addEventListener('change', togglePlazo);
        togglePlazo();

        var docSelect = document.getElementById('il-doc');
        var ncFields = document.getElementById('il-nc-fields');
        var ncAfectaSaldo = document.getElementById('il-nc-afectaSaldo');
        var ncCcfGroup = document.getElementById('il-nc-ccf-group');
        var ncInterlogicId = document.getElementById('il-nc-interlogicId');
        var ncCcfInfo = document.getElementById('il-nc-ccf-info');
        var ventaLabel = document.querySelector('label[for="il-venta"]') || document.getElementById('il-venta')?.closest('.form-group')?.querySelector('label');
        var bultosGroup = document.getElementById('il-bultos')?.closest('.form-group');
        var cobradorGroup = document.getElementById('il-cobrador-group');
        var plazoGroupEl = document.getElementById('il-plazo-group');

        var toggleNCFields = function() {
            var isNC = docSelect.value === 'NC';
            if (ncFields) ncFields.style.display = isNC ? 'block' : 'none';
            if (ventaLabel) ventaLabel.textContent = isNC ? 'Monto NC ($)' : 'Venta ($)';
            if (bultosGroup) bultosGroup.style.display = isNC ? 'none' : 'block';
            if (cobradorGroup) cobradorGroup.style.display = isNC ? 'none' : 'block';
            if (plazoGroupEl) plazoGroupEl.style.display = isNC ? 'none' : (condicionSelect.value === 'Crédito' ? 'block' : 'none');
        };
        docSelect.addEventListener('change', toggleNCFields);
        toggleNCFields();

        var toggleNCCcfGroup = function() {
            var afecta = ncAfectaSaldo.value === 'si';
            if (ncCcfGroup) ncCcfGroup.style.display = afecta ? 'block' : 'none';
            if (afecta) populateCCFList();
        };
        ncAfectaSaldo.addEventListener('change', toggleNCCcfGroup);
        var ncLinkTouched = false;
        ncAfectaSaldo.addEventListener('change', function() { ncLinkTouched = true; });

        var populateCCFList = async function() {
            var clienteActual = document.getElementById('il-cliente').value.trim();
            ncInterlogicId.innerHTML = '<option value="">-- Seleccionar CCF/FT --</option>';

            if (!clienteActual) {
                ncInterlogicId.innerHTML = '<option value="">-- Primero ingresa el cliente arriba --</option>';
                return;
            }

            var clienteLower = clienteActual.toLowerCase();
            ncInterlogicId.innerHTML = '<option value="">Buscando CCF/FT...</option>';
            var ccfRecords;
            try {
                ccfRecords = await self._fetchCCFRecords(clienteLower);
            } catch (e) {
                console.error('Error al buscar CCF/FT:', e);
                ncInterlogicId.innerHTML = '<option value="">Error al buscar CCF/FT</option>';
                return;
            }
            ncInterlogicId.innerHTML = '<option value="">-- Seleccionar CCF/FT --</option>';

            if (ccfRecords.length === 0) {
                ncInterlogicId.innerHTML = '<option value="">-- No hay CCF/FT para este cliente --</option>';
                return;
            }

            ccfRecords.forEach(function(r) {
                var estado = r.estadoCobro === 'pagado' ? '✓ Pagado' : (r.estadoCobro === 'parcial' ? '⚠ Parcial' : '● Pendiente');
                var opt = document.createElement('option');
                opt.value = r.id;
                opt.textContent = (r.doc || '') + ' #' + (r.docNum || r.guia || '') + ' - ' + formatCurrency(r.venta || 0) + ' (' + estado + ')';
                ncInterlogicId.appendChild(opt);
            });
        };

        ncInterlogicId.addEventListener('change', function() {
            ncLinkTouched = true;
            var selectedId = ncInterlogicId.value;
            if (selectedId && ncCcfInfo) {
                var record = (self._ccfCache && self._ccfCache[self._normalizeClientName(document.getElementById('il-cliente').value)])
                    ? self._ccfCache[self._normalizeClientName(document.getElementById('il-cliente').value)].find(function(r) { return r.id === selectedId; })
                    : null;
                if (!record) record = self.records.find(function(r) { return r.id === selectedId; });
                if (record) {
                    var cobrado = Number(record.montoCobrado || (record.cobrado === true ? record.venta : 0));
                    var pendiente = Math.max(0, Number(record.venta || 0) - cobrado);
                    ncCcfInfo.style.display = 'block';
                    ncCcfInfo.innerHTML = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;"><div><strong>Venta:</strong> ' + formatCurrency(record.venta || 0) + '</div><div><strong>Cobrado:</strong> ' + formatCurrency(cobrado) + '</div><div><strong>Pendiente:</strong> ' + formatCurrency(pendiente) + '</div><div><strong>Estado:</strong> ' + (record.estadoCobro || 'pendiente') + '</div></div>';
                }
            } else if (ncCcfInfo) {
                ncCcfInfo.style.display = 'none';
            }
        });

        var clienteInputNc = document.getElementById('il-cliente');
        clienteInputNc.addEventListener('change', function() {
            if (docSelect.value === 'NC' && ncAfectaSaldo.value === 'si') {
                populateCCFList();
            }
        });

        const clienteInput = document.getElementById('il-cliente');
        const suggestionsBox = document.getElementById('il-cliente-suggestions');
        let debounceTimer = null;

        const selectSuggestionItem = (item) => {
            clienteInput.value = item.dataset.nombre;
            const setVal = (id, val) => { const el = document.getElementById(id); if (el && val) el.value = val; };
            setVal('il-direccion', item.dataset.direccion);
            setVal('il-telefono', item.dataset.telefono);
            setVal('il-departamento', item.dataset.departamento);
            setVal('il-municipio', item.dataset.municipio);
            setVal('il-vendedor', item.dataset.vendedor);

            const obsDiv = document.getElementById('il-cliente-observacion');
            const obs = (item.dataset.observacionEntrega || '').trim();
            if (obsDiv) {
                if (obs) {
                    obsDiv.textContent = '📦 ' + obs;
                    obsDiv.style.display = 'block';
                } else {
                    obsDiv.textContent = '';
                    obsDiv.style.display = 'none';
                }
            }

            suggestionsBox.style.display = 'none';
            suggestionsBox._highlightedIndex = -1;
        };

        const highlightSuggestion = (index) => {
            const items = suggestionsBox.querySelectorAll('[data-index]');
            items.forEach((el, i) => {
                if (i === index) {
                    el.style.background = 'var(--primary-200)';
                } else {
                    el.style.background = '';
                }
            });
        };

        const renderSuggestions = (matches) => {
            if (matches.length === 0) {
                suggestionsBox.style.display = 'none';
                return;
            }

            suggestionsBox.innerHTML = matches.map((c, i) => `
                <div style="padding: 0.5rem 0.75rem; cursor: pointer; border-bottom: 1px solid var(--gray-100); font-size: 0.85rem; transition: background 0.15s;"
                     data-index="${i}"
                     data-nombre="${sanitizeHTML(c.nombre || '')}"
                     data-direccion="${sanitizeHTML(c.direccion || '')}"
                     data-telefono="${sanitizeHTML(c.telefono || '')}"
                     data-departamento="${sanitizeHTML(c.departamento || c.zona || '')}"
                     data-municipio="${sanitizeHTML(c.municipio || '')}"
                     data-vendedor="${sanitizeHTML(c.vendedor || '')}"
                     data-empresa="${sanitizeHTML(c.empresa || '')}"
                     data-condicionpago="${sanitizeHTML(c.condicionPago || '')}"
                     data-observacion-entrega="${sanitizeHTML(c.observacionEntrega || '')}">
                    <strong>${sanitizeHTML(c.nombre || '')}</strong>
                    ${c.direccion ? `<br><span style="color: var(--text-secondary); font-size: 0.8rem;">📍 ${sanitizeHTML(c.direccion)}</span>` : ''}
                    ${c.telefono ? `<span style="color: var(--text-secondary); font-size: 0.8rem;"> | 📱 ${sanitizeHTML(c.telefono)}</span>` : ''}
                    ${c.observacionEntrega ? `<br><span style="color: #dc2626; font-size: 0.78rem; font-weight: 600;">📦 ${sanitizeHTML(c.observacionEntrega)}</span>` : ''}
                </div>
            `).join('');

            suggestionsBox._highlightedIndex = -1;
            suggestionsBox.style.display = 'block';

            suggestionsBox.querySelectorAll('[data-index]').forEach(item => {
                item.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    selectSuggestionItem(item);
                });
                item.addEventListener('mouseenter', () => {
                    const idx = parseInt(item.dataset.index);
                    highlightSuggestion(idx);
                    suggestionsBox._highlightedIndex = idx;
                });
            });
        };

        clienteInput.addEventListener('keydown', (e) => {
            const items = suggestionsBox.querySelectorAll('[data-index]');
            if (items.length === 0) return;

            if (e.key === 'ArrowDown') {
                e.preventDefault();
                let idx = suggestionsBox._highlightedIndex;
                idx = (idx + 1) % items.length;
                highlightSuggestion(idx);
                suggestionsBox._highlightedIndex = idx;
                items[idx].scrollIntoView({ block: 'nearest' });
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                let idx = suggestionsBox._highlightedIndex;
                idx = (idx <= 0) ? items.length - 1 : idx - 1;
                highlightSuggestion(idx);
                suggestionsBox._highlightedIndex = idx;
                items[idx].scrollIntoView({ block: 'nearest' });
            } else if (e.key === 'Enter' || e.key === 'Tab') {
                const idx = suggestionsBox._highlightedIndex;
                if (idx >= 0 && idx < items.length) {
                    e.preventDefault();
                    selectSuggestionItem(items[idx]);
                    clienteInput.focus();
                }
            } else if (e.key === 'Escape') {
                suggestionsBox.style.display = 'none';
                suggestionsBox._highlightedIndex = -1;
            }
        });

        const normalizeText = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

        const searchClients = async (query) => {
            if (query.length < 1) {
                suggestionsBox.style.display = 'none';
                self._setClientObservation('il-cliente-observacion', null);
                return;
            }

            suggestionsBox.innerHTML = '<div style="padding: 0.75rem; color: var(--text-secondary);">Buscando clientes...</div>';
            suggestionsBox.style.display = 'block';

            try {
                let allClients = [];

                if (window.Clientes && window.Clientes.loadRecords) {
                    await window.Clientes.loadRecords();
                }

                allClients = window.Clientes ? window.Clientes.getAll() : [];

                if (!allClients || allClients.length === 0) {
                    if (!Interlogic._clientSearchCache) {
                        const db = firebase.firestore();
                        const snapshot = await db.collection('clientes')
                            .orderBy('nombre')
                            .limit(500)
                            .get();
                        Interlogic._clientSearchCache = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                    }
                    allClients = Interlogic._clientSearchCache;
                }

                const queryWords = query.split(/\s+/).filter(w => w.length > 0).map(normalizeText);
                const matches = allClients.filter(c => {
                    const clientName = normalizeText(c.nombre || '');
                    return queryWords.every(word => clientName.includes(word));
                }).slice(0, 10);

                const exactClient = await self._findClientByName(query);
                self._setClientObservation('il-cliente-observacion', exactClient);

                renderSuggestions(matches);
            } catch (error) {
                console.error('Error searching clients:', error);
                suggestionsBox.innerHTML = '<div style="padding: 0.75rem; color: var(--error);">Error al buscar clientes</div>';
            }
        };

        clienteInput.addEventListener('input', () => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                const query = clienteInput.value.toLowerCase().trim();
                searchClients(query);
            }, 200);
        });

        clienteInput.addEventListener('focus', () => {
            const query = clienteInput.value.toLowerCase().trim();
            if (query.length >= 1) {
                searchClients(query);
            }
        });

        clienteInput.addEventListener('blur', () => {
            setTimeout(() => { suggestionsBox.style.display = 'none'; }, 200);
        });

        clienteInput.addEventListener('change', () => {
            self._showClientObservation('il-cliente-observacion', clienteInput.value);
        });

        const saveAnotherBtn = document.getElementById('btn-il-save-another');
        if (saveAnotherBtn) {
            saveAnotherBtn.addEventListener('click', () => {
                this._saveAndAddAnother = true;
                document.getElementById('interlogic-form').dispatchEvent(new Event('submit', { cancelable: true }));
            });
        }

        document.getElementById('interlogic-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const form = document.getElementById('interlogic-form');
            if (!form.reportValidity()) return;
            const saveBtn = document.getElementById('btn-il-save');
            if (saveBtn.disabled) return;
            setButtonLoading(saveBtn, true);

            try {
                const dateVal = document.getElementById('il-fecha').value;
                let firebaseDate = null;
                if (dateVal) {
                    const [y, m, d] = dateVal.split('-').map(Number);
                    const localDate = new Date(y, m - 1, d, 12, 0, 0);
                    firebaseDate = firebase.firestore.Timestamp.fromDate(localDate);
                }

                const impresaVal = document.getElementById('il-impresa').value;
                let impresaDate = null;
                if (impresaVal) {
                    const [iy, im, idd] = impresaVal.split('-').map(Number);
                    impresaDate = firebase.firestore.Timestamp.fromDate(new Date(iy, im - 1, idd, 12, 0, 0));
                }

                const venta = Number(document.getElementById('il-venta').value) || 0;
                if (document.getElementById('il-doc').value === 'NC' && venta <= 0) {
                    showToast('El monto de la NC debe ser mayor a 0', 'error');
                    setButtonLoading(saveBtn, false);
                    return;
                }
                const bultos = Number(document.getElementById('il-bultos').value) || 0;

                const costoEnvio = Math.round(bultos * 185) / 100;
                const costoPorcentaje = venta > 0 ? (costoEnvio / venta) * 100 : 0;

                const data = {
                    guia: document.getElementById('il-guia').value || '',
                    empresa: document.getElementById('il-empresa').value || '',
                    fecha: firebaseDate,
                    impresa: impresaDate,
                    doc: document.getElementById('il-doc').value || '',
                    docNum: document.getElementById('il-docNum').value.trim() || '',
                    cliente: document.getElementById('il-cliente').value.trim() || '',
                    direccion: document.getElementById('il-direccion').value.trim() || '',
                    telefono: document.getElementById('il-telefono').value.trim() || '',
                    zona: document.getElementById('il-departamento').value.trim() || '',
                    departamento: document.getElementById('il-departamento').value.trim() || '',
                    municipio: document.getElementById('il-municipio').value.trim() || '',
                    vendedor: document.getElementById('il-vendedor').value.trim() || '',
                    condicionPago: document.getElementById('il-condicionPago').value || '',
                    venta: venta,
                    cobrador: document.getElementById('il-cobrador').value.trim() || '',
                    bultos: bultos,
                    costoEnvio: costoEnvio,
                    costoPorcentaje: costoPorcentaje,
                    observations: document.getElementById('il-observations').value.trim() || '',
                    entrega: responsibleValue('entrega').toUpperCase(),
                    cobra: responsibleValue('cobra'),
                    encargado: document.getElementById('il-encargado').value.trim() || '',
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                };

                if (data.condicionPago === 'Crédito') {
                    const plazo = parseInt(document.getElementById('il-plazo').value) || 30;
                    const fechaBase = firebaseDate ? firebaseDate.toDate() : new Date();
                    fechaBase.setHours(12, 0, 0, 0);
                    const fechaVenc = new Date(fechaBase);
                    fechaVenc.setDate(fechaVenc.getDate() + plazo);
                    data.fechaVencimiento = firebase.firestore.Timestamp.fromDate(fechaVenc);
                    if (!recordId) {
                        data.estadoCobro = 'pendiente';
                        data.montoCobrado = 0;
                        data.montoPendiente = venta;
                    }
                }

                const db = firebase.firestore();
                const isNC = data.doc === 'NC';

                if (isNC && !recordId) {
                    // CREAR nueva Nota de Crédito (solo cuando es un registro nuevo)
                    var ncAfectaVal = document.getElementById('il-nc-afectaSaldo').value;
                    var ncInterlogicIdVal = document.getElementById('il-nc-interlogicId').value;
                    var ncRef = db.collection('interlogic').doc();
                    var ncMetaRef = db.collection('notasCredito').doc();

                    data.ncAfectaSaldo = ncAfectaVal === 'si';
                    data.ncInterlogicId = ncInterlogicIdVal || '';
                    data.notasCreditoId = ncMetaRef.id;

                    var ncData = {
                        ncNum: data.docNum,
                        cliente: data.cliente,
                        monto: venta,
                        motivo: data.observations,
                        fecha: data.fecha,
                        empresa: data.empresa,
                        interlogicId: ncInterlogicIdVal || '',
                        guia: data.guia || '',
                        docRef: ncInterlogicIdVal ? (data.doc + ' #' + data.docNum) : '',
                        afectaSaldo: ncAfectaVal === 'si',
                        estado: 'activa',
                        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                        createdBy: firebase.auth().currentUser?.uid || null
                    };

                    data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
                    data.createdBy = firebase.auth().currentUser?.uid || null;

                    var ncCreateOk = true;
                    var batch = db.batch();
                    batch.set(ncMetaRef, ncData);
                    batch.set(ncRef, data);
                    if (data.ncAfectaSaldo && ncInterlogicIdVal) {
                        ncCreateOk = await Interlogic._applyNcDelta(db, ncInterlogicIdVal, toCents(venta), batch);
                    }
                    await batch.commit();
                    showToast(data.ncAfectaSaldo && ncInterlogicIdVal ? '✓ Nota de Crédito creada y saldo actualizado' : '✓ Nota de Crédito creada', 'success');
                    if (!ncCreateOk) showToast('El saldo del CCF no se pudo actualizar', 'warning');
                } else if (recordId) {
                    if (isNC) {
                        // EDitar una NC: revertir el efecto anterior y aplicar el nuevo.
                        var oldDoc = await db.collection('interlogic').doc(recordId).get();
                        var old = oldDoc.exists ? oldDoc.data() : null;
                        var ncAfectaVal = document.getElementById('il-nc-afectaSaldo') ? document.getElementById('il-nc-afectaSaldo').value : 'no';
                        var ncInterlogicIdVal = document.getElementById('il-nc-interlogicId') ? document.getElementById('il-nc-interlogicId').value : '';
                        if (!ncLinkTouched && old) {
                            ncAfectaVal = old.ncAfectaSaldo === true ? 'si' : 'no';
                            ncInterlogicIdVal = old.ncInterlogicId || '';
                        }
                        data.ncAfectaSaldo = ncAfectaVal === 'si';
                        data.ncInterlogicId = ncInterlogicIdVal || '';
                        if (old && old.notasCreditoId) data.notasCreditoId = old.notasCreditoId;

                        var deltas = {};
                        if (old && old.doc === 'NC' && old.ncAfectaSaldo === true && old.ncInterlogicId) {
                            deltas[old.ncInterlogicId] = (deltas[old.ncInterlogicId] || 0) - toCents(old.venta);
                        }
                        if (data.ncAfectaSaldo && ncInterlogicIdVal) {
                            deltas[ncInterlogicIdVal] = (deltas[ncInterlogicIdVal] || 0) + toCents(venta);
                        }

                        var ncEditOk = true;
                        var ncBatch = db.batch();
                        ncBatch.update(db.collection('interlogic').doc(recordId), data);
                        var deltaKeys = Object.keys(deltas).filter(function(key) { return deltas[key] !== 0; });
                        for (var di = 0; di < deltaKeys.length; di++) {
                            if (!await Interlogic._applyNcDelta(db, deltaKeys[di], deltas[deltaKeys[di]], ncBatch)) ncEditOk = false;
                        }
                        if (data.notasCreditoId) {
                            ncBatch.update(db.collection('notasCredito').doc(data.notasCreditoId), {
                                monto: venta,
                                motivo: data.observations,
                                fecha: data.fecha,
                                afectaSaldo: data.ncAfectaSaldo,
                                estado: 'activa'
                            });
                        }
                        await ncBatch.commit();
                        showToast('✓ Nota de Crédito actualizada', 'success');
                        if (!ncEditOk) showToast('El saldo del CCF no se pudo actualizar', 'warning');
                    } else {
                        // Si el registro editado antes era una NC que afectaba saldo,
                        // revertir ese efecto al convertirlo en otro tipo de documento.
                        var prevDoc = await db.collection('interlogic').doc(recordId).get();
                        var prev = prevDoc.exists ? prevDoc.data() : null;
                        if (prev && prev.doc === 'NC' && prev.ncAfectaSaldo === true && prev.ncInterlogicId) {
                            var revertBatch = db.batch();
                            var ncRevertOk = await Interlogic._applyNcDelta(db, prev.ncInterlogicId, -toCents(prev.venta), revertBatch);
                            revertBatch.update(db.collection('interlogic').doc(recordId), data);
                            if (prev.notasCreditoId) {
                                revertBatch.update(db.collection('notasCredito').doc(prev.notasCreditoId), { estado: 'anulada' });
                            }
                            await revertBatch.commit();
                            if (!ncRevertOk) showToast('El saldo del CCF no se pudo actualizar', 'warning');
                        } else {
                            await db.collection('interlogic').doc(recordId).update(data);
                        }
                        showToast('✓ Registro actualizado', 'success');
                    }
                } else {
                    data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
                    data.createdBy = firebase.auth().currentUser?.uid || null;
                    await db.collection('interlogic').add(data);
                    showToast('✓ Registro creado', 'success');

                    localStorage.setItem('il_last_values', JSON.stringify({
                        empresa: data.empresa,
                        vendedor: data.vendedor,
                        departamento: data.departamento,
                        municipio: data.municipio,
                        condicionPago: data.condicionPago,
                        cobrador: data.cobrador,
                        encargado: data.encargado
                    }));
                }

                if (data.cliente && window.Clientes) {
                    const obsEntrega = document.getElementById('il-cliente-observacion')?.textContent?.replace(/^📦\s*/, '').trim() || '';
                    Clientes.saveFromRecord({
                        nombre: data.cliente,
                        direccion: data.direccion,
                        telefono: data.telefono,
                        departamento: data.departamento,
                        municipio: data.municipio,
                        vendedor: data.vendedor,
                        empresa: data.empresa,
                        condicionPago: data.condicionPago,
                        observacionEntrega: obsEntrega
                    });

                    if (data.condicionPago === 'Crédito' && !isNC) {
                        setTimeout(async () => {
                            try {
                                const eqNombre = data.cliente.toLowerCase().trim();
                                const cliSnap = await firebase.firestore().collection('clientes')
                                    .where('nombreNorm', '==', eqNombre).limit(1).get();
                                if (!cliSnap.empty) {
                                    const cliData = cliSnap.docs[0].data();
                                    const limite = parseFloat(cliData.limiteCredito) || 0;
                                    if (limite > 0) {
                                        const crSnap = await firebase.firestore().collection('interlogic')
                                            .where('cliente', '==', data.cliente)
                                            .where('condicionPago', '==', 'Crédito').get();
                                        const deudaTotal = crSnap.docs.reduce((s, doc) => {
                                            const d = doc.data();
                                            if (d.anulado === true || d.doc === 'NC') return s;
                                            const cob = Number(d.montoCobrado || (d.cobrado === true ? d.venta : 0));
                                            return s + Math.max(0, Number(d.venta || 0) - cob);
                                        }, 0);
                                        if (deudaTotal > limite) {
                                            showToast('⚠️ ATENCIÓN: La deuda total de ' + data.cliente + ' (' + formatCurrency(deudaTotal) + ') excede su límite de crédito (' + formatCurrency(limite) + ')', 'warning');
                                        }
                                    }
                                }
                            } catch(e) { console.warn('Credit limit check error:', e.message); }
                        }, 1000);
                    }
                }
                Interlogic._invalidateClientCache();
                if (this._saveAndAddAnother) {
                    this._saveAndAddAnother = false;
                    modal.remove();
                    await this.loadRecords();
                    this.showForm();
                    return;
                }

                modal.remove();
                await this.loadRecords();
            } catch (error) {
                console.error('Error saving record:', error);
                showToast('Error al guardar: ' + error.message, 'error');
            } finally {
                setButtonLoading(saveBtn, false);
            }
        });
    },

    async deleteRecord(recordId) {
        if (!window.permissions?.canDelete) {
            showToast('No tienes permisos para eliminar registros', 'error');
            return;
        }
        const record = this.records.find(r => r.id === recordId);
        if (record && this._isOperationallyLocked(record)) {
            showToast('No se puede eliminar un registro en ruta, entregado o con cobros', 'warning');
            return;
        }
        if (!await showConfirm('¿Estás seguro de eliminar este registro?', 'Esta acción no se puede deshacer.')) return;

        try {
            console.log('🗑️ Intentando eliminar registro:', recordId);
            const db = firebase.firestore();
            if (record && record.doc === 'NC' && record.ncAfectaSaldo === true && record.ncInterlogicId) {
                const batch = db.batch();
                const ncDelOk = await this._applyNcDelta(db, record.ncInterlogicId, -toCents(record.venta), batch);
                batch.delete(db.collection('interlogic').doc(recordId));
                if (record.notasCreditoId) batch.delete(db.collection('notasCredito').doc(record.notasCreditoId));
                await batch.commit();
                if (!ncDelOk) showToast('El saldo del CCF no se pudo actualizar', 'warning');
            } else {
                if (record && record.notasCreditoId) {
                    db.collection('notasCredito').doc(record.notasCreditoId).delete().catch(() => {});
                }
                await db.collection('interlogic').doc(recordId).delete();
            }
            console.log('✅ Registro eliminado de Firestore');

            this.records = this.records.filter(r => r.id !== recordId);
            this.selectedRecords.delete(recordId);
            this.applyFilters();

            showToast('✓ Registro eliminado exitosamente', 'success');
        } catch (error) {
            console.error('❌ Error deleting record:', error);
            showToast('Error al eliminar: ' + error.message, 'error');
        }
    },

    duplicateRecord(recordId) {
        const record = this.records.find(r => r.id === recordId);
        if (!record) return;
        this.showForm(null, record);
    },

    editCellField(id, field, anchorEl) {
        if (!window.permissions?.canEdit) {
            showToast('No tienes permisos para editar', 'error');
            return;
        }

        const record = this.records.find(r => r.id === id);
        if (!record || !anchorEl) return;
        if (record.anulado === true) {
            showToast('Reactiva el registro antes de modificarlo', 'warning');
            return;
        }

        const existing = document.getElementById('il-cell-editor');
        if (existing) existing.remove();

        const isGuide = field === 'guia';
        const labels = { guia: '📦 Guía', entrega: '🚚 Entrega', cobra: '💰 Cobra', encargado: '👤 Encargado' };
        const values = isGuide ? [] : Array.from(new Set(['DALSE', 'INTERLOGISTIC', 'XPRESS'].concat(this.getDistinctValues(field))));
        const inputAttrs = isGuide ? ' inputmode="numeric" autocomplete="off" maxlength="30"' : ' list="il-cell-suggestions"';

        const editor = document.createElement('div');
        editor.id = 'il-cell-editor';
        editor.className = 'il-cell-editor';
        editor.innerHTML = `
            <input type="text" class="il-cell-editor-input"${inputAttrs} placeholder="${labels[field]}..." value="${sanitizeHTML(record[field] == null ? '' : record[field]).replace(/"/g, '&quot;')}">
            ${isGuide ? '' : `<datalist id="il-cell-suggestions">
                ${values.map(function(v) { return '<option value="' + sanitizeHTML(v) + '">'; }).join('')}
            </datalist>`}
            <div class="il-cell-editor-actions">
                <button type="button" class="il-cell-editor-btn il-cell-editor-save">✓ Guardar</button>
                <button type="button" class="il-cell-editor-btn il-cell-editor-cancel">✕</button>
            </div>
            <div class="il-cell-editor-hint">Enter guarda · Esc cancela</div>
        `;
        document.body.appendChild(editor);

        const rect = anchorEl.getBoundingClientRect();
        const edRect = editor.getBoundingClientRect();
        let left = Math.max(8, Math.min(rect.left, window.innerWidth - edRect.width - 8));
        let top = rect.bottom + 6;
        if (top + edRect.height > window.innerHeight - 8) top = Math.max(8, rect.top - edRect.height - 6);
        editor.style.left = left + 'px';
        editor.style.top = top + 'px';

        const input = editor.querySelector('.il-cell-editor-input');
        const self = this;
        let closed = false;
        const close = () => {
            if (closed) return;
            closed = true;
            document.removeEventListener('mousedown', onOutside, true);
            window.removeEventListener('scroll', close, true);
            editor.remove();
        };
        const onOutside = (e) => {
            if (!editor.contains(e.target)) close();
        };
        const save = async () => {
            const next = field === 'entrega'
                ? input.value.trim().toUpperCase()
                : (isGuide ? input.value.replace(/\s+/g, '') : input.value.trim());
            if (isGuide && next && !/^\d+$/.test(next)) {
                showToast('El número de guía debe contener solo dígitos.', 'warning');
                input.focus();
                input.select();
                return;
            }
            const current = record[field] == null ? '' : String(record[field]);
            if (next === current) { close(); return; }
            close();
            try {
                await firebase.firestore().collection('interlogic').doc(id).update({
                    [field]: next,
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                });
                record[field] = next;
                self._recordsRev = (self._recordsRev || 0) + 1;
                self.applyFilters();
                showToast(`${labels[field]}: ${next || 'vacío'}`, 'success');
            } catch (error) {
                showToast('Error al actualizar: ' + error.message, 'error');
            }
        };

        editor.querySelector('.il-cell-editor-save').onclick = save;
        editor.querySelector('.il-cell-editor-cancel').onclick = close;
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); save(); }
            if (e.key === 'Escape') close();
        });
        document.addEventListener('mousedown', onOutside, true);
        window.addEventListener('scroll', close, true);

        input.focus();
        input.select();
    },

    updateBulkDeleteButton() {
        let container = document.getElementById('bulk-actions-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'bulk-actions-container';
            container.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:1000;display:none;align-items:center;gap:8px;max-width:calc(100vw - 32px);padding:8px 10px;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:16px;box-shadow:var(--shadow-xl);flex-wrap:wrap;justify-content:center;color:var(--text-primary);';
            container.addEventListener('click', (e) => {
                const button = e.target.closest('[data-bulk-action]');
                if (!button) return;
                const action = button.dataset.bulkAction;
                const menu = action === 'toggle-assign' || action === 'toggle-more'
                    ? container.querySelector('[data-bulk-menu="' + action.replace('toggle-', '') + '"]')
                    : null;
                const wasOpen = menu && menu.style.display === 'block';
                container.querySelectorAll('[data-bulk-menu]').forEach(menu => { menu.style.display = 'none'; });
                if (action === 'toggle-assign' || action === 'toggle-more') {
                    if (menu) menu.style.display = wasOpen ? 'none' : 'block';
                    return;
                }
                if (action === 'route') this.createRouteFromSelection();
                if (action === 'entregada') this.batchMarkEntregada();
                if (action === 'responsables') this.batchAssignResponsibles();
                if (action === 'fecha') this.changeDateSelectedRecords();
                if (action === 'anular') this.updateSelectedStatus('anular');
                if (action === 'reactivar') this.updateSelectedStatus('reactivar');
                if (action === 'eliminar') this.deleteSelectedRecords();
                if (action === 'liberar') this.liberarSelectedRecords();
                if (action === 'limpiar') {
                    this.selectedRecords.clear();
                    this.applyFilters();
                }
            });
            this._bulkDocHandler = (e) => {
                if (!container.contains(e.target)) container.querySelectorAll('[data-bulk-menu]').forEach(menu => { menu.style.display = 'none'; });
            };
            document.addEventListener('click', this._bulkDocHandler);
            document.body.appendChild(container);
        }

        if (container.dataset.ready === '1' && this._bulkCount === this.selectedRecords.size) return;
        this._bulkCount = this.selectedRecords.size;
        container.dataset.ready = '1';

        if (this.selectedRecords.size > 0) {
            container.style.display = 'inline-flex';
            container.innerHTML = `
                <div style="display:flex;align-items:center;gap:7px;padding:0 5px;color:var(--text-primary);white-space:nowrap;">
                    <span style="display:inline-flex;width:24px;height:24px;border-radius:50%;align-items:center;justify-content:center;background:var(--primary-500);color:#fff;font-weight:800;">${this.selectedRecords.size}</span>
                    <span style="font-size:.82rem;font-weight:700;">seleccionados</span>
                </div>
                <span style="width:1px;height:28px;background:var(--border-color);"></span>
                <button class="btn" data-bulk-action="route" title="Crear una ruta con los seleccionados" style="padding:.58rem .75rem;background:var(--primary-600);color:#fff;border:0;border-radius:9px;font-weight:700;">➜ Crear ruta</button>
                <button class="btn" data-bulk-action="entregada" title="Marcar los seleccionados como entregados" style="padding:.58rem .75rem;background:#0d9488;color:#fff;border:0;border-radius:9px;font-weight:700;">✓ Marcar entregada</button>
                <div style="position:relative;">
                    <button class="btn" data-bulk-action="toggle-assign" title="Asignar responsables a los seleccionados" style="padding:.58rem .75rem;background:var(--bg-secondary);color:var(--text-primary);border:1px solid var(--border-color);border-radius:9px;font-weight:700;">👤 Asignar ▾</button>
                    <div data-bulk-menu="assign" style="display:none;position:absolute;bottom:calc(100% + 10px);left:0;min-width:220px;padding:6px;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border-color);border-radius:10px;box-shadow:var(--shadow-lg);">
                        <div style="padding:6px 9px 7px;font-size:.68rem;font-weight:800;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.04em;">Asignar a seleccionados</div>
                        <button data-bulk-action="responsables" style="width:100%;padding:10px;text-align:left;background:var(--primary-50);color:var(--primary-700);border:0;border-radius:6px;cursor:pointer;font-weight:800;">👥 Entrega, cobra y encargado</button>
                        <div style="padding:6px 9px 3px;font-size:.72rem;color:var(--text-secondary);">Configura los tres en una sola operación.</div>
                    </div>
                </div>
                <div style="position:relative;">
                    <button class="btn" data-bulk-action="toggle-more" title="Cambiar estado o fecha de los seleccionados" style="padding:.58rem .75rem;background:transparent;color:var(--text-primary);border:1px solid var(--border-color);border-radius:9px;font-weight:700;">⚙ Gestionar ▾</button>
                    <div data-bulk-menu="more" style="display:none;position:absolute;bottom:calc(100% + 10px);right:0;min-width:185px;padding:6px;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border-color);border-radius:10px;box-shadow:var(--shadow-lg);">
                        <div style="padding:6px 9px 7px;font-size:.68rem;font-weight:800;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.04em;">Cambios de estado</div>
                        <button data-bulk-action="fecha" style="width:100%;padding:9px;text-align:left;background:transparent;color:var(--text-primary);border:0;border-radius:6px;cursor:pointer;">📅 Cambiar fecha</button>
                        <button data-bulk-action="anular" style="width:100%;padding:9px;text-align:left;background:#fef2f2;color:#b91c1c;border:0;border-radius:6px;cursor:pointer;font-weight:700;">⊘ Anular</button>
                        <button data-bulk-action="reactivar" style="width:100%;padding:9px;text-align:left;background:transparent;color:#047857;border:0;border-radius:6px;cursor:pointer;font-weight:700;">↻ Reactivar</button>
                        <button data-bulk-action="liberar" style="width:100%;padding:9px;text-align:left;background:transparent;color:#7c3aed;border:0;border-radius:6px;cursor:pointer;font-weight:700;">🔓 Liberar bloqueo</button>
                    </div>
                </div>
                <button class="btn" data-bulk-action="eliminar" title="Eliminar registros seleccionados" style="padding:.58rem .75rem;background:#fef2f2;color:#b91c1c;border:1px solid #fca5a5;border-radius:9px;font-weight:800;">🗑 Eliminar</button>
                <button data-bulk-action="limpiar" title="Quitar selección" style="padding:.4rem .55rem;background:transparent;color:var(--text-secondary);border:0;cursor:pointer;font-size:1rem;">✕</button>
            `;
        } else {
            container.style.display = 'none';
        }
    },

    _selectedActiveRecords() {
        return this.records.filter(record => this.selectedRecords.has(record.id) && record.anulado !== true);
    },

    _isOperationallyLocked(record) {
        return !!(record && (record.rutaId || record.entregado === true || record.cobrado === true || Number(record.montoCobrado || 0) > 0 || record.estadoCobro === 'pagado' || record.estadoCobro === 'parcial'));
    },

    async _commitInChunks(ids, addOperation) {
        const db = firebase.firestore();
        for (let index = 0; index < ids.length; index += 400) {
            const batch = db.batch();
            ids.slice(index, index + 400).forEach(id => addOperation(batch, db.collection('interlogic').doc(id)));
            await batch.commit();
        }
    },

    async updateSelectedStatus(action) {
        if (!window.permissions?.canEdit) {
            showToast('No tienes permisos para editar registros', 'error');
            return;
        }
        const selected = this.records.filter(record => this.selectedRecords.has(record.id));
        const count = selected.length;
        if (count === 0) return;
        const anular = action === 'anular';
        if (anular) {
            const blocked = selected.filter(record => this._isOperationallyLocked(record));
            if (blocked.length > 0) {
                showToast(`${blocked.length} registro(s) no se pueden anular porque están en ruta, entregados o tienen cobros`, 'warning');
                return;
            }
        }
        const verb = anular ? 'anular' : 'reactivar';
        const detail = anular
            ? 'Los registros conservarán todos sus datos, pero dejarán de sumar en los totales.'
            : 'Los registros volverán a sumar en los totales.';
        if (!await showConfirm(`¿${anular ? 'Anular' : 'Reactivar'} ${count} registro(s)?`, detail)) return;

        try {
            const user = firebase.auth().currentUser;
            const update = {
                anulado: anular,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            };
            if (anular) {
                update.anuladoAt = firebase.firestore.FieldValue.serverTimestamp();
                update.anuladoPor = user ? user.uid : null;
            } else {
                update.reactivadoAt = firebase.firestore.FieldValue.serverTimestamp();
                update.reactivadoPor = user ? user.uid : null;
            }
            const ids = selected.map(record => record.id);

            // Las NC que afectan saldo deben revertir/aplicar el cobro del CCF aunque
            // el registro quede anulado (anulado = 0 no debe dejar el cobro aplicado).
            const ncChanging = selected.filter(record =>
                record.doc === 'NC' && record.ncAfectaSaldo === true && record.ncInterlogicId && record.anulado !== anular);
            if (ncChanging.length) {
                const db = firebase.firestore();
                const ncBatch = db.batch();
                const deltas = {};
                ncChanging.forEach(record => {
                    const dir = anular ? -1 : 1;
                    deltas[record.ncInterlogicId] = (deltas[record.ncInterlogicId] || 0) + dir * toCents(record.venta);
                    if (record.notasCreditoId) {
                        ncBatch.update(db.collection('notasCredito').doc(record.notasCreditoId), { estado: anular ? 'anulada' : 'activa' });
                    }
                });
                const ccfIds = Object.keys(deltas).filter(id => deltas[id] !== 0);
                let ncOk = true;
                for (let i = 0; i < ccfIds.length; i++) {
                    if (!await this._applyNcDelta(db, ccfIds[i], deltas[ccfIds[i]], ncBatch)) ncOk = false;
                }
                await ncBatch.commit();
                if (!ncOk) showToast('El saldo del CCF no se pudo actualizar', 'warning');
            }

            await this._commitInChunks(ids, (batch, ref) => batch.update(ref, update));

            this.records.forEach(record => {
                if (ids.includes(record.id)) record.anulado = anular;
            });
            this.selectedRecords.clear();
            this.applyFilters();
            showToast(`✓ ${count} registro(s) ${anular ? 'anulado(s)' : 'reactivado(s)'} correctamente`, 'success');
        } catch (error) {
            console.error(`Error al ${verb} registros:`, error);
            showToast(`Error al ${verb} registros: ` + error.message, 'error');
        }
    },

    async deleteSelectedRecords() {
        if (!window.permissions?.canDelete) {
            showToast('No tienes permisos para eliminar registros', 'error');
            return;
        }
        const count = this.selectedRecords.size;
        if (count === 0) return;
        const blocked = this.records.filter(record => this.selectedRecords.has(record.id) && this._isOperationallyLocked(record));
        if (blocked.length > 0) {
            showToast(`${blocked.length} registro(s) no se pueden eliminar porque están en ruta, entregados o tienen cobros`, 'warning');
            return;
        }
        if (!await showConfirm(`¿Eliminar ${count} registro(s)?`, 'Esta acción no se puede deshacer.')) return;

        try {
            const ids = [...this.selectedRecords];
            const ncRecords = this.records.filter(r => this.selectedRecords.has(r.id) && r.doc === 'NC' && r.anulado !== true);
            if (ncRecords.length) {
                const db = firebase.firestore();
                const ncBatch = db.batch();
                const deltas = {};
                for (let i = 0; i < ncRecords.length; i++) {
                    const rec = ncRecords[i];
                    if (rec.ncAfectaSaldo === true && rec.ncInterlogicId) {
                        deltas[rec.ncInterlogicId] = (deltas[rec.ncInterlogicId] || 0) - toCents(rec.venta);
                    }
                    if (rec.notasCreditoId) ncBatch.delete(db.collection('notasCredito').doc(rec.notasCreditoId));
                }
                const ccfIds = Object.keys(deltas).filter(id => deltas[id] !== 0);
                let ncOk = true;
                for (let i = 0; i < ccfIds.length; i++) {
                    if (!await this._applyNcDelta(db, ccfIds[i], deltas[ccfIds[i]], ncBatch)) ncOk = false;
                }
                await ncBatch.commit();
                if (!ncOk) showToast('El saldo del CCF no se pudo actualizar', 'warning');
            }
            await this._commitInChunks(ids, (batch, ref) => batch.delete(ref));

            this.records = this.records.filter(r => !this.selectedRecords.has(r.id));
            this.selectedRecords.clear();
            this.applyFilters();

            showToast(`✓ ${count} registro(s) eliminado(s) exitosamente`, 'success');
        } catch (error) {
            console.error('❌ Error bulk deleting:', error);
            showToast('Error al eliminar: ' + error.message, 'error');
        }
    },

    async liberarSelectedRecords() {
        if (!window.permissions?.canEdit) {
            showToast('No tienes permisos para editar registros', 'error');
            return;
        }
        const selected = this.records.filter(record => this.selectedRecords.has(record.id));
        const count = selected.length;
        if (count === 0) return;
        const locked = selected.filter(record => this._isOperationallyLocked(record));
        if (locked.length === 0) {
            showToast('Los registros seleccionados no tienen ningún bloqueo', 'info');
            return;
        }
        if (!await showConfirm(`¿Liberar ${locked.length} registro(s)?`, 'Se quitará la ruta, las marcas de entregado/cobrado y los montos de cobro. Luego podrás eliminarlos o anularlos.')) return;
        try {
            const db = firebase.firestore();
            const ids = locked.map(record => record.id);
            await this._commitInChunks(ids, (batch, ref) => batch.update(ref, {
                rutaId: firebase.firestore.FieldValue.delete(),
                entregado: false,
                fechaEntrega: firebase.firestore.FieldValue.delete(),
                formaPago: firebase.firestore.FieldValue.delete(),
                cobrado: false,
                montoCobrado: 0,
                montoPendiente: 0,
                estadoCobro: 'pendiente',
                fechaCobro: firebase.firestore.FieldValue.delete(),
                metodoPago: firebase.firestore.FieldValue.delete(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }));
            this.records.forEach(record => {
                if (!ids.includes(record.id)) return;
                delete record.rutaId;
                record.entregado = false;
                delete record.fechaEntrega;
                delete record.formaPago;
                record.cobrado = false;
                record.montoCobrado = 0;
                record.montoPendiente = 0;
                record.estadoCobro = 'pendiente';
                delete record.fechaCobro;
                delete record.metodoPago;
            });
            this.selectedRecords.clear();
            this.applyFilters();
            showToast(`✓ ${locked.length} registro(s) liberado(s). Ya puedes eliminarlos o anularlos.`, 'success');
        } catch (error) {
            console.error('❌ Error liberando registros:', error);
            showToast('Error al liberar: ' + error.message, 'error');
        }
    },

    batchAssignField(field) {
        if (!window.permissions?.canEdit) {
            showToast('No tienes permisos para editar registros', 'error');
            return;
        }
        const selected = this._selectedActiveRecords();
        const count = selected.length;
        if (count === 0) return;

        const labels = { entrega: '🚚 Entrega', cobra: '💰 Cobra', encargado: '👤 Encargado' };
        const label = labels[field];
        const values = Array.from(new Set(['DALSE', 'INTERLOGISTIC', 'XPRESS'].concat(this.getDistinctValues(field))));
        const valuesHtml = values.map(function(v) { return '<option value="' + sanitizeHTML(v) + '">'; }).join('');

        const modal = document.createElement('div');
        modal.className = 'modal-backdrop';
        modal.innerHTML = `
            <div class="modal-content" style="max-width: 420px;">
                <h2 style="margin-bottom: 0.5rem; text-align: center;">${label}</h2>
                <p style="color: var(--text-secondary); margin-bottom: 1.2rem; text-align: center;">
                    Asignar a <strong>${count} registro(s)</strong> seleccionado(s)
                </p>
                <div style="display: flex; gap: 0.6rem; margin-bottom: 0.5rem; flex-wrap: wrap;">
                    <button id="ba-dalse" class="btn btn-primary" style="flex: 1 1 90px; min-width: 0; padding: 0.85rem 0.6rem; font-size: 0.95rem; font-weight: 700; white-space: normal; word-break: break-word; line-height: 1.15;">
                        🏢 DALSE
                    </button>
                    <button id="ba-interlogistic" class="btn btn-accent" style="flex: 1 1 110px; min-width: 0; padding: 0.85rem 0.6rem; font-size: 0.95rem; font-weight: 700; white-space: normal; word-break: break-word; line-height: 1.15;">
                        🚛 INTERLOGISTIC
                    </button>
                    <button id="ba-xpress" class="btn btn-accent" style="flex: 1 1 90px; min-width: 0; padding: 0.85rem 0.6rem; font-size: 0.95rem; font-weight: 700; white-space: normal; word-break: break-word; line-height: 1.15;">
                        📦 XPRESS
                    </button>
                </div>
                <div style="display: flex; gap: 0.5rem; margin-bottom: 0.5rem;">
                    <input type="text" id="ba-custom" list="ba-custom-list" placeholder="O escribe un nombre..." style="flex: 1; padding: 0.7rem 0.9rem; border: 2px solid var(--gray-200); border-radius: var(--radius-md); font-size: 0.95rem; background: var(--bg-primary); color: var(--text-primary);">
                    <datalist id="ba-custom-list">
                        ${valuesHtml}
                    </datalist>
                    <button id="ba-custom-btn" class="btn btn-accent">Asignar</button>
                </div>
                <button id="ba-clear" class="btn btn-secondary" style="width: 100%; margin-bottom: 0.5rem;">
                    🧹 Limpiar (vacío)
                </button>
                <button id="ba-cancel" class="btn btn-ghost" style="width: 100%;">Cancelar</button>
            </div>
        `;
        document.body.appendChild(modal);

        const self = this;
        const doAssign = async (value) => {
            const btns = ['ba-dalse', 'ba-interlogistic', 'ba-xpress', 'ba-clear', 'ba-custom-btn'].map(id => document.getElementById(id));
            btns.forEach(b => { if (b) { b.disabled = true; b.style.opacity = '0.6'; } });

            const normalizedValue = field === 'entrega' ? String(value || '').trim().toUpperCase() : value;
            const ids = selected.map(record => record.id);
            try {
                await self._commitInChunks(ids, (batch, ref) => {
                    batch.update(ref, {
                        [field]: normalizedValue,
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    });
                });

                self.records.forEach(r => {
                    if (ids.includes(r.id)) r[field] = normalizedValue;
                });
                self._recordsRev = (self._recordsRev || 0) + 1;
                self.selectedRecords.clear();
                self.applyFilters();
                modal.remove();
                showToast(`✓ ${label}: "${value || 'vacío'}" en ${ids.length} registro(s)`, 'success');
            } catch (error) {
                showToast('Error al actualizar: ' + error.message, 'error');
                btns.forEach(b => { if (b) { b.disabled = false; b.style.opacity = '1'; } });
            }
        };

        document.getElementById('ba-dalse').onclick = () => doAssign('DALSE');
        document.getElementById('ba-interlogistic').onclick = () => doAssign('INTERLOGISTIC');
        document.getElementById('ba-xpress').onclick = () => doAssign('XPRESS');
        document.getElementById('ba-custom-btn').onclick = () => doAssign(document.getElementById('ba-custom').value.trim());
        document.getElementById('ba-custom').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); doAssign(e.target.value.trim()); }
        });
        document.getElementById('ba-clear').onclick = () => doAssign('');
        document.getElementById('ba-cancel').onclick = () => modal.remove();
        modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    },

    batchAssignResponsibles() {
        if (!window.permissions?.canEdit) {
            showToast('No tienes permisos para editar registros', 'error');
            return;
        }
        const selected = this._selectedActiveRecords();
        const count = selected.length;
        if (count === 0) return;
        const fields = [
            { key: 'entrega', label: '🚚 Entrega' },
            { key: 'cobra', label: '💰 Cobra' },
            { key: 'encargado', label: '👤 Encargado' }
        ];
        const inputs = fields.map(field => {
            const options = Array.from(new Set(['DALSE', 'INTERLOGISTIC', 'XPRESS'].concat(this.getDistinctValues(field.key))));
            return `
                <div style="padding:0.8rem;border:1px solid var(--border-color);border-radius:10px;background:var(--bg-secondary);">
                    <label style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;font-weight:800;">
                        <span>${field.label}</span>
                        <span style="font-size:0.72rem;font-weight:600;color:var(--text-secondary);"><input type="checkbox" id="bar-apply-${field.key}"> Actualizar</span>
                    </label>
                    <input type="text" id="bar-value-${field.key}" list="bar-list-${field.key}" placeholder="Escribe o selecciona..." style="width:100%;padding:0.65rem 0.75rem;border:1px solid var(--border-color);border-radius:8px;background:var(--bg-primary);color:var(--text-primary);">
                    <datalist id="bar-list-${field.key}">${options.map(value => '<option value="' + sanitizeHTML(value) + '">').join('')}</datalist>
                </div>
            `;
        }).join('');
        const modal = document.createElement('div');
        modal.className = 'modal-backdrop';
        modal.innerHTML = `
            <div class="modal-content" style="max-width:500px;">
                <h2 style="margin-bottom:0.4rem;text-align:center;">👥 Asignar responsables</h2>
                <p style="color:var(--text-secondary);margin-bottom:1rem;text-align:center;">Actualiza Entrega, Cobra y Encargado para <strong>${count} registro(s)</strong> en una sola operación.</p>
                <div style="display:grid;gap:0.65rem;">${inputs}</div>
                <p style="font-size:0.75rem;color:var(--text-secondary);margin:0.8rem 0;">Marca “Actualizar” únicamente en los campos que deseas cambiar. Si lo dejas vacío, se limpiará ese campo.</p>
                <div style="display:flex;gap:0.6rem;justify-content:flex-end;">
                    <button id="bar-cancel" class="btn btn-secondary">Cancelar</button>
                    <button id="bar-save" class="btn btn-primary">Guardar asignaciones</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        fields.forEach(field => {
            const input = document.getElementById('bar-value-' + field.key);
            const checkbox = document.getElementById('bar-apply-' + field.key);
            input.addEventListener('input', () => { checkbox.checked = true; });
        });
        document.getElementById('bar-cancel').onclick = () => modal.remove();
        modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
        document.getElementById('bar-save').onclick = async () => {
            const updates = {};
            fields.forEach(field => {
                if (document.getElementById('bar-apply-' + field.key).checked) {
                    updates[field.key] = document.getElementById('bar-value-' + field.key).value.trim();
                }
            });
            if (Object.keys(updates).length === 0) {
                showToast('Marca al menos un campo para actualizar', 'warning');
                return;
            }
            const saveBtn = document.getElementById('bar-save');
            setButtonLoading(saveBtn, true);
            try {
                const update = { ...updates, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
                const ids = selected.map(record => record.id);
                await this._commitInChunks(ids, (batch, ref) => batch.update(ref, update));
                this.records.forEach(record => {
                    if (ids.includes(record.id)) Object.assign(record, updates);
                });
                this._recordsRev = (this._recordsRev || 0) + 1;
                const labels = fields.filter(field => Object.prototype.hasOwnProperty.call(updates, field.key)).map(field => field.label.replace(/^[^ ]+ /, ''));
                this.selectedRecords.clear();
                this.applyFilters();
                modal.remove();
                showToast('✓ Actualizado: ' + labels.join(', '), 'success');
            } catch (error) {
                showToast('Error al actualizar: ' + error.message, 'error');
                setButtonLoading(saveBtn, false);
            }
        };
    },

    batchMarkEntregada() {
        if (!window.permissions?.canEdit) {
            showToast('No tienes permisos para editar registros', 'error');
            return;
        }
        const selected = this._selectedActiveRecords();
        const count = selected.length;
        if (count === 0) return;

        const modal = document.createElement('div');
        modal.className = 'modal-backdrop';
        modal.innerHTML = `
            <div class="modal-content" style="max-width: 480px;">
                <h2 style="margin-bottom: 0.5rem; text-align: center;">✅ Marcar como Entregada</h2>
                <p style="color: var(--text-secondary); margin-bottom: 1.2rem; text-align: center;">
                    <strong>${count} factura(s)</strong> seleccionada(s)
                </p>
                <p style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 0.8rem; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600;">Forma de pago (Contado)</p>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; margin-bottom: 1rem;">
                    <button id="mfp-efectivo" class="mfp-btn" style="background: #f0fdf4;" onmouseenter="this.style.borderColor='#22c55e'" onmouseleave="this.style.borderColor='#d1d5db'">
                        <div style="font-size: 1.8rem; margin-bottom: 0.2rem;">💵</div>
                        <div style="font-weight: 700; color: #166534;">Efectivo</div>
                    </button>
                    <button id="mfp-cheque" class="mfp-btn" style="background: #eff6ff;" onmouseenter="this.style.borderColor='#3b82f6'" onmouseleave="this.style.borderColor='#d1d5db'">
                        <div style="font-size: 1.8rem; margin-bottom: 0.2rem;">🏦</div>
                        <div style="font-weight: 700; color: #1e40af;">Cheque</div>
                    </button>
                    <button id="mfp-transferencia" class="mfp-btn" style="background: #faf5ff;" onmouseenter="this.style.borderColor='#a855f7'" onmouseleave="this.style.borderColor='#d1d5db'">
                        <div style="font-size: 1.8rem; margin-bottom: 0.2rem;">📱</div>
                        <div style="font-weight: 700; color: #6b21a8;">Transferencia</div>
                    </button>
                    <button id="mfp-abono" class="mfp-btn" style="background: #fff7ed;" onmouseenter="this.style.borderColor='#f97316'" onmouseleave="this.style.borderColor='#d1d5db'">
                        <div style="font-size: 1.8rem; margin-bottom: 0.2rem;">📝</div>
                        <div style="font-weight: 700; color: #9a3412;">Abono</div>
                    </button>
                </div>
                <div class="form-group" style="margin:0 0 1rem;">
                    <label for="mfp-nota">Nota / observación (opcional)</label>
                    <textarea id="mfp-nota" rows="3" placeholder="Ej. Era contado, se dejó al crédito. Pago por cheque."></textarea>
                </div>
                <div style="position: relative; text-align: center; margin-bottom: 0.8rem;">
                    <hr style="border: none; border-top: 1px solid var(--gray-200);"><span style="position: absolute; top: -0.6rem; left: 50%; transform: translateX(-50%); background: var(--bg-primary, #fff); padding: 0 0.6rem; font-size: 0.75rem; color: var(--text-secondary);">o</span>
                </div>
                <button id="mfp-solo-entregada" style="width: 100%; padding: 0.8rem; border: 2px solid #d1d5db; border-radius: 12px; background: var(--bg-secondary, #f9fafb); cursor: pointer; font-size: 0.95rem; font-weight: 600; color: var(--text-primary, #111); transition: all 0.15s;" onmouseenter="this.style.borderColor='#6366f1';this.style.background='#eef2ff'" onmouseleave="this.style.borderColor='#d1d5db';this.style.background='var(--bg-secondary, #f9fafb)'">
                    ✅ Solo Entregada (Crédito)
                </button>
                <p style="font-size: 0.72rem; color: var(--text-secondary); text-align: center; margin-top: 0.4rem;">Para facturas de crédito que no requieren pago inmediato</p>
                <button id="mfp-cancel" class="btn btn-ghost" style="width: 100%; margin-top: 0.6rem;">Cancelar</button>
            </div>
        `;
        document.body.appendChild(modal);

        const self = this;
        const doMark = async (formaPago) => {
            const btns = ['mfp-efectivo', 'mfp-cheque', 'mfp-transferencia', 'mfp-abono', 'mfp-solo-entregada'].map(id => document.getElementById(id));
            btns.forEach(b => { if (b) { b.disabled = true; b.style.opacity = '0.5'; } });

            const notaEntrega = document.getElementById('mfp-nota').value.trim();
            const ids = selected.map(record => record.id);
            try {
                await self._commitInChunks(ids, (batch, ref) => {
                    const update = {
                        entregado: true,
                        fechaEntrega: firebase.firestore.FieldValue.serverTimestamp(),
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    };
                    if (formaPago) update.formaPago = formaPago;
                    else update.formaPago = firebase.firestore.FieldValue.delete();
                    if (notaEntrega) update.notaEntrega = notaEntrega;
                    else update.notaEntrega = firebase.firestore.FieldValue.delete();
                    batch.update(ref, update);
                });

                self.records.forEach(r => {
                    if (ids.includes(r.id)) {
                        r.entregado = true;
                        if (formaPago) r.formaPago = formaPago;
                        else delete r.formaPago;
                        if (notaEntrega) r.notaEntrega = notaEntrega;
                        else delete r.notaEntrega;
                    }
                });
                self.selectedRecords.clear();
                self.applyFilters();
                modal.remove();
                const pagoMsg = formaPago ? ' — Pago: ' + formaPago : '';
                showToast('✅ ' + ids.length + ' factura(s) marcada(s) como entregadas' + pagoMsg, 'success');
            } catch (error) {
                showToast('Error al actualizar: ' + error.message, 'error');
                btns.forEach(b => { if (b) { b.disabled = false; b.style.opacity = '1'; } });
            }
        };

        document.getElementById('mfp-efectivo').onclick = () => doMark('Efectivo');
        document.getElementById('mfp-cheque').onclick = () => doMark('Cheque');
        document.getElementById('mfp-transferencia').onclick = () => doMark('Transferencia');
        document.getElementById('mfp-abono').onclick = () => doMark('Abono');
        document.getElementById('mfp-solo-entregada').onclick = () => doMark(null);
        document.getElementById('mfp-cancel').onclick = () => modal.remove();
        modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    },

    async changeDateSelectedRecords() {
        if (!window.permissions?.canEdit) {
            showToast('No tienes permisos para editar registros', 'error');
            return;
        }
        const selected = this._selectedActiveRecords();
        const count = selected.length;
        if (count === 0) return;

        const modal = document.createElement('div');
        modal.className = 'modal-backdrop';
        modal.innerHTML = `
            <div class="modal-content" style="max-width: 400px;">
                <h2 style="margin-bottom: 1rem;">📅 Cambiar Fecha</h2>
                <p style="color: var(--text-secondary); margin-bottom: 1rem;">Se cambiará la fecha de <strong>${count} registro(s)</strong> seleccionado(s).</p>
                <div class="form-group">
                    <label>Nueva Fecha</label>
                    <input type="date" id="bulk-new-date" value="${getLocalDateString()}" style="padding: 0.5rem 0.75rem; border: 1px solid var(--gray-300); border-radius: var(--radius-md); width: 100%; font-size: 1rem;">
                </div>
                <div style="display: flex; gap: 1rem; justify-content: flex-end; margin-top: 1.5rem;">
                    <button type="button" class="btn btn-secondary" id="bulk-date-cancel">Cancelar</button>
                    <button type="button" class="btn btn-primary" id="bulk-date-confirm">✓ Aplicar Fecha</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        document.getElementById('bulk-date-cancel').onclick = () => modal.remove();
        modal.onclick = (e) => { if (e.target === modal) modal.remove(); };

        document.getElementById('bulk-date-confirm').onclick = async () => {
            const newDateVal = document.getElementById('bulk-new-date').value;
            if (!newDateVal) {
                showToast('Selecciona una fecha', 'error');
                return;
            }

            const confirmBtn = document.getElementById('bulk-date-confirm');
            setButtonLoading(confirmBtn, true);

            try {
                const [y, m, d] = newDateVal.split('-').map(Number);
                const newDate = firebase.firestore.Timestamp.fromDate(new Date(y, m - 1, d, 12, 0, 0));

                const ids = selected.map(record => record.id);
                await this._commitInChunks(ids, (batch, ref) => {
                    batch.update(ref, {
                        fecha: newDate,
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    });
                });

                this.records.forEach(r => {
                    if (ids.includes(r.id)) {
                        r.fecha = newDate;
                    }
                });

                this.selectedRecords.clear();
                this.applyFilters();
                modal.remove();

                showToast(`✓ Fecha actualizada en ${count} registro(s)`, 'success');
            } catch (error) {
                console.error('❌ Error changing dates:', error);
                showToast('Error al cambiar fecha: ' + error.message, 'error');
                setButtonLoading(confirmBtn, false);
            }
        };
    },

    showMobileDetail(id) {
        const r = this.filteredRecords.find(x => x.id === id) || this.records.find(x => x.id === id);
        if (!r) return;
        this._mobileDetailId = id;
        const fields = [...this.columnDefs.filter(f => f.key !== 'acciones'), { key: 'direccion', label: 'Dirección' }].map(f => {
            let value = r[f.key];
            if (f.key === 'fecha' || f.key === 'impresa') value = value ? formatDateShort(value) : '—';
            else if (['venta', 'costoEnvio'].includes(f.key)) value = formatCurrencySigned(value || 0);
            else if (f.key === 'costoPorcentaje') value = formatNumber(value || 0, 2) + '%';
            else value = value == null || value === '' ? '—' : String(value);
            const editable = window.permissions?.canEdit && r.anulado !== true && ['entrega', 'cobra', 'encargado'].includes(f.key);
            return '<div class="mf-detail-field"><dt>' + sanitizeHTML(f.label) + '</dt><dd>' + (editable ? '<button type="button" class="mf-detail-edit" data-m-detail-field="' + f.key + '" data-record-id="' + sanitizeHTML(id) + '">' + sanitizeHTML(value) + this.mobileIcon('edit') + '</button>' : sanitizeHTML(value)) + '</dd></div>';
        }).join('');
        const sheet = document.createElement('div');
        sheet.className = 'mf-sheet-root';
        sheet.innerHTML = '<div class="m-sheet-backdrop show" data-m-close></div><div class="m-bottom-sheet show" role="dialog" aria-modal="true" aria-labelledby="m-detail-title"><div class="m-sheet-handle"></div><div class="m-sheet-header"><span class="m-sheet-title" id="m-detail-title">Guía #' + sanitizeHTML(r.guia || 'Detalle') + '</span><button type="button" class="m-sheet-close" data-m-close aria-label="Cerrar detalle">✕</button></div><div class="m-sheet-body"><h2 class="mf-detail-client">' + sanitizeHTML(r.cliente || 'Cliente sin nombre') + '</h2><dl class="mf-detail-grid">' + fields + '<div class="mf-detail-field"><dt>Teléfono</dt><dd>' + sanitizeHTML(r.telefono || '—') + '</dd></div></dl></div><div class="m-sheet-footer"><button type="button" class="btn" data-m-close>Cerrar</button>' + (window.permissions?.canEdit && r.anulado !== true ? '<button type="button" class="btn btn-primary" data-m-detail-edit="' + sanitizeHTML(id) + '">Editar registro</button>' : '') + '</div></div>';
        document.getElementById('content-area').appendChild(sheet);
        sheet.querySelector('.m-sheet-close').focus({ preventScroll: true });
    },

    _mobileFormMarkup(record, isEdit) {
        const esc = value => sanitizeHTML(String(value ?? '')).replace(/"/g, '&quot;');
        const input = (key, label, type = 'text', extra = '') => '<div class="m-form-group"><label for="mf-' + key + '">' + label + '</label><input type="' + type + '" id="mf-' + key + '" value="' + esc(record?.[key] ?? '') + '" ' + extra + '>' + (extra.includes('required') ? '<span class="mf-help-error">Completa este campo.</span>' : '') + '</div>';
        const select = (key, label, values, placeholder = false) => {
            const options = [...values];
            if (record?.[key] && !options.includes(record[key])) options.push(record[key]);
            return '<div class="m-form-group"><label for="mf-' + key + '">' + label + '</label><select id="mf-' + key + '">' + (placeholder ? '<option value="">Seleccionar…</option>' : '') + options.map(value => '<option value="' + esc(value) + '"' + (record?.[key] === value ? ' selected' : '') + '>' + esc(value) + '</option>').join('') + '</select></div>';
        };
        const date = record?.fecha ? formatDateForInput(record.fecha) : formatDateForInput(new Date());
        const impresaDate = record?.impresa ? formatDateForInput(record.impresa) : '';
        return '<div class="m-sheet-backdrop show" id="m-form-backdrop" data-m-close></div><div class="m-bottom-sheet show" id="m-form-sheet" role="dialog" aria-modal="true" aria-labelledby="mf-title"><div class="m-sheet-handle"></div><div class="m-sheet-header"><span class="m-sheet-title" id="mf-title">' + (isEdit ? 'Editar registro' : 'Nuevo registro') + '</span><button type="button" class="m-sheet-close" aria-label="Cerrar formulario" data-m-close>✕</button></div><div class="m-sheet-body"><p class="mf-sheet-intro">Completa los datos. Los campos con * son obligatorios.</p><form id="mf-fields"><fieldset class="mf-form-section"><legend>01 · Registro</legend>' + input('guia', 'Guía') + select('empresa', 'Empresa', ['DALSE', 'INCEDE']) + '<div class="m-form-group"><label for="mf-impresa">Impresa</label><input type="date" id="mf-impresa" value="' + impresaDate + '"></div>' + '<div class="m-form-group"><label for="mf-fecha">Fecha *</label><input type="date" id="mf-fecha" value="' + date + '" required><span class="mf-help-error">Selecciona una fecha.</span></div>' + select('doc', 'Tipo de documento', ['CCF', 'FT', 'NC', 'PRE'], true) + input('docNum', 'Número de documento') + '</fieldset><fieldset class="mf-form-section"><legend>02 · Cliente y destino</legend>' + input('cliente', 'Cliente *', 'text', 'required autocomplete="organization"') + '<div id="mf-cliente-observacion" class="mf-client-note" style="display:none;"></div>' + input('direccion', 'Dirección', 'text', 'autocomplete="street-address"') + input('telefono', 'Teléfono / WhatsApp', 'tel', 'inputmode="tel" autocomplete="tel"') + input('vendedor', 'Vendedor') + input('departamento', 'Departamento') + input('municipio', 'Municipio') + '</fieldset><fieldset class="mf-form-section"><legend>03 · Despacho y cobro</legend>' + input('venta', 'Venta ($)', 'number', 'step="0.01" inputmode="decimal"') + input('bultos', 'Bultos', 'number', 'step="1" min="0" inputmode="numeric"') + select('condicionPago', 'Condición de pago', ['Contado', 'Crédito'], true) + input('plazo', 'Plazo (días)', 'number', 'step="1" min="0" inputmode="numeric"') + input('encargado', 'Encargado') + input('cobrador', 'Cobrador') + select('entrega', 'Quién entrega', ['DALSE', 'INTERLOGISTIC', 'XPRESS'], true) + select('cobra', 'Quién cobra', ['DALSE', 'INTERLOGISTIC', 'XPRESS'], true) + '<div class="m-form-group"><label for="mf-observations">Observaciones</label><textarea id="mf-observations" rows="3">' + esc(record?.observations) + '</textarea></div></fieldset></form></div><div class="m-sheet-footer"><button type="button" class="btn" data-m-close>Cancelar</button><button type="button" class="btn btn-primary" id="mf-submit">' + (isEdit ? 'Guardar cambios' : 'Crear registro') + '</button></div></div>';
    },

    showMobileForm(id) {
        if (id && !window.permissions?.canEdit || !id && !window.permissions?.canCreate) {
            showToast('No tienes permisos para guardar registros', 'error');
            return;
        }
        var record = id ? (this.filteredRecords.find(function(x) { return x.id === id; }) || this.records.find(function(x) { return x.id === id; })) : null;
        if (id && !record) {
            showToast('No se encontró el registro para editar', 'error');
            return;
        }
        if (record && record.anulado === true) {
            showToast('Reactiva el registro antes de editarlo', 'warning');
            return;
        }
        var isEdit = !!record;
        var self = this;

        var sheet = document.createElement('div');
        sheet.id = 'm-form-root';
        sheet.className = 'mf-sheet-root';
        sheet.innerHTML = this._mobileFormMarkup(record, isEdit);
        document.getElementById('content-area').appendChild(sheet);
        sheet.querySelector('.m-sheet-close').focus({ preventScroll: true });

        if (record && record.cliente) {
            this._showClientObservation('mf-cliente-observacion', record.cliente);
        }

        var mfDoc = document.getElementById('mf-doc');
        var mfNcFields = document.getElementById('mf-nc-fields');
        var mfNcAfecta = document.getElementById('mf-nc-afectaSaldo');
        var mfNcCcfGroup = document.getElementById('mf-nc-ccf-group');
        var mfNcInterlogicId = document.getElementById('mf-nc-interlogicId');
        var mfToggleNC = function() {
            var isNC = mfDoc.value === 'NC';
            if (mfNcFields) mfNcFields.style.display = isNC ? 'block' : 'none';
        };
        mfDoc.addEventListener('change', mfToggleNC);
        mfToggleNC();

        var mfNcLinkTouched = false;
        if (mfNcAfecta) {
            mfNcAfecta.addEventListener('change', function() {
                mfNcLinkTouched = true;
                var afecta = mfNcAfecta.value === 'si';
                if (mfNcCcfGroup) mfNcCcfGroup.style.display = afecta ? 'block' : 'none';
                if (afecta) mfPopulateCCFList();
            });
        }
        if (mfNcInterlogicId) {
            mfNcInterlogicId.addEventListener('change', function() { mfNcLinkTouched = true; });
        }

        var mfPopulateCCFList = async function() {
            if (!mfNcInterlogicId) return;
            mfNcInterlogicId.innerHTML = '<option value="">-- Seleccionar CCF/FT --</option>';
            var clienteActual = document.getElementById('mf-cliente').value.trim();
            if (!clienteActual) {
                mfNcInterlogicId.innerHTML = '<option value="">-- Primero ingresa el cliente --</option>';
                return;
            }
            var clienteLower = clienteActual.toLowerCase();
            mfNcInterlogicId.innerHTML = '<option value="">Buscando CCF/FT...</option>';
            var ccfRecords;
            try {
                ccfRecords = await self._fetchCCFRecords(clienteLower);
            } catch (e) {
                console.error('Error al buscar CCF/FT:', e);
                mfNcInterlogicId.innerHTML = '<option value="">Error al buscar CCF/FT</option>';
                return;
            }
            mfNcInterlogicId.innerHTML = '<option value="">-- Seleccionar CCF/FT --</option>';
            if (ccfRecords.length === 0) {
                mfNcInterlogicId.innerHTML = '<option value="">-- No hay CCF/FT para este cliente --</option>';
                return;
            }
            ccfRecords.forEach(function(r) {
                var estado = r.estadoCobro === 'pagado' ? 'Pagado' : (r.estadoCobro === 'parcial' ? 'Parcial' : 'Pendiente');
                var opt = document.createElement('option');
                opt.value = r.id;
                opt.textContent = (r.doc || '') + ' #' + (r.docNum || r.guia || '') + ' - ' + formatCurrency(r.venta || 0) + ' (' + estado + ')';
                mfNcInterlogicId.appendChild(opt);
            });
        };

        var mfClienteInput = document.getElementById('mf-cliente');
        if (mfClienteInput) {
            mfClienteInput.addEventListener('change', function() {
                if (mfDoc.value === 'NC' && mfNcAfecta && mfNcAfecta.value === 'si') {
                    mfPopulateCCFList();
                }
                self._showClientObservation('mf-cliente-observacion', mfClienteInput.value);
            });
        }

        document.getElementById('mf-submit').addEventListener('click', async function() {
            var btn = document.getElementById('mf-submit');
            if (btn.disabled) return;
            const form = document.getElementById('mf-fields');
            if (form?.reportValidity && !form.reportValidity()) return;
            btn.disabled = true;
            btn.textContent = 'Guardando...';

            var _mfFechaVal = document.getElementById('mf-fecha').value;
            var _mfFirebaseDate = null;
            if (_mfFechaVal) {
                var _mfParts = _mfFechaVal.split('-').map(Number);
                _mfFirebaseDate = firebase.firestore.Timestamp.fromDate(new Date(_mfParts[0], _mfParts[1] - 1, _mfParts[2], 12, 0, 0));
            }

            var _mfImpresaVal = document.getElementById('mf-impresa').value;
            var _mfImpresaDate = null;
            if (_mfImpresaVal) {
                var _mfImpresaParts = _mfImpresaVal.split('-').map(Number);
                _mfImpresaDate = firebase.firestore.Timestamp.fromDate(new Date(_mfImpresaParts[0], _mfImpresaParts[1] - 1, _mfImpresaParts[2], 12, 0, 0));
            }

            var data = {
                guia: document.getElementById('mf-guia').value,
                empresa: document.getElementById('mf-empresa').value,
                fecha: _mfFirebaseDate,
                impresa: _mfImpresaDate,
                doc: document.getElementById('mf-doc').value,
                docNum: document.getElementById('mf-docNum').value,
                cliente: document.getElementById('mf-cliente').value,
                direccion: document.getElementById('mf-direccion').value,
                telefono: document.getElementById('mf-telefono')?.value?.trim() || '',
                vendedor: document.getElementById('mf-vendedor').value,
                departamento: document.getElementById('mf-departamento')?.value || '',
                municipio: document.getElementById('mf-municipio')?.value || '',
                condicionPago: document.getElementById('mf-condicionPago')?.value || '',
                encargado: document.getElementById('mf-encargado')?.value || '',
                cobrador: document.getElementById('mf-cobrador')?.value || '',
                plazo: parseInt(document.getElementById('mf-plazo')?.value) || 0,
                venta: parseFloat(document.getElementById('mf-venta').value) || 0,
                bultos: parseInt(document.getElementById('mf-bultos').value) || 0,
                observations: document.getElementById('mf-observations').value,
                entrega: (document.getElementById('mf-entrega').value || '').toUpperCase(),
                cobra: document.getElementById('mf-cobra').value || '',
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            };

            data.costoEnvio = Math.round(data.bultos * 185) / 100;
            data.costoPorcentaje = data.venta > 0 ? (data.costoEnvio / data.venta) * 100 : 0;

            if (data.condicionPago === 'Crédito') {
                var mfPlazo = data.plazo || 30;
                var mfBase = _mfFirebaseDate ? _mfFirebaseDate.toDate() : new Date();
                mfBase.setHours(12, 0, 0, 0);
                var mfVenc = new Date(mfBase);
                mfVenc.setDate(mfVenc.getDate() + mfPlazo);
                data.fechaVencimiento = firebase.firestore.Timestamp.fromDate(mfVenc);
                if (!isEdit) {
                    data.estadoCobro = 'pendiente';
                    data.montoCobrado = 0;
                    data.montoPendiente = data.venta;
                }
            }

            try {
                var isNC = data.doc === 'NC';
                if (isNC && data.venta <= 0) {
                    showToast('El monto de la NC debe ser mayor a 0', 'error');
                    btn.disabled = false;
                    btn.textContent = isEdit ? 'Guardar Cambios' : 'Crear Registro';
                    return;
                }

                if (isNC && !isEdit) {
                    var ncAfectaVal = document.getElementById('mf-nc-afectaSaldo') ? document.getElementById('mf-nc-afectaSaldo').value : 'no';
                    var ncInterlogicIdVal = document.getElementById('mf-nc-interlogicId') ? document.getElementById('mf-nc-interlogicId').value : '';

                    var mdb = firebase.firestore();
                    var ncRef = mdb.collection('interlogic').doc();
                    var ncMetaRef = mdb.collection('notasCredito').doc();

                    data.ncAfectaSaldo = ncAfectaVal === 'si';
                    data.ncInterlogicId = ncInterlogicIdVal || '';
                    data.notasCreditoId = ncMetaRef.id;

                    var ncData = {
                        ncNum: data.docNum,
                        cliente: data.cliente,
                        monto: data.venta,
                        motivo: data.observations,
                        fecha: data.fecha,
                        empresa: data.empresa,
                        interlogicId: ncInterlogicIdVal || '',
                        guia: data.guia || '',
                        docRef: ncInterlogicIdVal ? (data.doc + ' #' + data.docNum) : '',
                        afectaSaldo: ncAfectaVal === 'si',
                        estado: 'activa',
                        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                        createdBy: firebase.auth().currentUser?.uid || null
                    };

                    data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
                    data.createdBy = firebase.auth().currentUser?.uid || null;

                    var mfNcCreateOk = true;
                    var batch = mdb.batch();
                    batch.set(ncMetaRef, ncData);
                    batch.set(ncRef, data);
                    if (data.ncAfectaSaldo && ncInterlogicIdVal) {
                        mfNcCreateOk = await self._applyNcDelta(mdb, ncInterlogicIdVal, toCents(data.venta), batch);
                    }
                    await batch.commit();
                    showToast(data.ncAfectaSaldo && ncInterlogicIdVal ? 'Nota de Credito creada y saldo actualizado' : 'Nota de Credito creada', 'success');
                    if (!mfNcCreateOk) showToast('El saldo del CCF no se pudo actualizar', 'warning');
                } else if (isEdit) {
                    if (isNC) {
                        var mdbEdit = firebase.firestore();
                        var oldDoc = await mdbEdit.collection('interlogic').doc(id).get();
                        var old = oldDoc.exists ? oldDoc.data() : null;
                        var ncAfectaVal = document.getElementById('mf-nc-afectaSaldo') ? document.getElementById('mf-nc-afectaSaldo').value : 'no';
                        var ncInterlogicIdVal = document.getElementById('mf-nc-interlogicId') ? document.getElementById('mf-nc-interlogicId').value : '';
                        if (!mfNcLinkTouched && old) {
                            ncAfectaVal = old.ncAfectaSaldo === true ? 'si' : 'no';
                            ncInterlogicIdVal = old.ncInterlogicId || '';
                        }
                        data.ncAfectaSaldo = ncAfectaVal === 'si';
                        data.ncInterlogicId = ncInterlogicIdVal || '';
                        if (old && old.notasCreditoId) data.notasCreditoId = old.notasCreditoId;

                        var deltas = {};
                        if (old && old.doc === 'NC' && old.ncAfectaSaldo === true && old.ncInterlogicId) {
                            deltas[old.ncInterlogicId] = (deltas[old.ncInterlogicId] || 0) - toCents(old.venta);
                        }
                        if (data.ncAfectaSaldo && ncInterlogicIdVal) {
                            deltas[ncInterlogicIdVal] = (deltas[ncInterlogicIdVal] || 0) + toCents(data.venta);
                        }

                        var mfNcEditOk = true;
                        var ncBatch = mdbEdit.batch();
                        ncBatch.update(mdbEdit.collection('interlogic').doc(id), data);
                        var deltaKeys = Object.keys(deltas).filter(function(key) { return deltas[key] !== 0; });
                        for (var di = 0; di < deltaKeys.length; di++) {
                            if (!await self._applyNcDelta(mdbEdit, deltaKeys[di], deltas[deltaKeys[di]], ncBatch)) mfNcEditOk = false;
                        }
                        if (data.notasCreditoId) {
                            ncBatch.update(mdbEdit.collection('notasCredito').doc(data.notasCreditoId), {
                                monto: data.venta,
                                motivo: data.observations,
                                fecha: data.fecha,
                                afectaSaldo: data.ncAfectaSaldo,
                                estado: 'activa'
                            });
                        }
                        await ncBatch.commit();
                        showToast('Nota de Credito actualizada', 'success');
                        if (!mfNcEditOk) showToast('El saldo del CCF no se pudo actualizar', 'warning');
                    } else {
                        var mdbPrev = firebase.firestore();
                        var prevDoc = await mdbPrev.collection('interlogic').doc(id).get();
                        var prev = prevDoc.exists ? prevDoc.data() : null;
                        if (prev && prev.doc === 'NC' && prev.ncAfectaSaldo === true && prev.ncInterlogicId) {
                            var revertBatch = mdbPrev.batch();
                            var mfNcRevertOk = await self._applyNcDelta(mdbPrev, prev.ncInterlogicId, -toCents(prev.venta), revertBatch);
                            revertBatch.update(mdbPrev.collection('interlogic').doc(id), data);
                            if (prev.notasCreditoId) {
                                revertBatch.update(mdbPrev.collection('notasCredito').doc(prev.notasCreditoId), { estado: 'anulada' });
                            }
                            await revertBatch.commit();
                            if (!mfNcRevertOk) showToast('El saldo del CCF no se pudo actualizar', 'warning');
                        } else {
                            await mdbPrev.collection('interlogic').doc(id).update(data);
                        }
                        showToast('Registro actualizado', 'success');
                    }
                } else {
                    data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
                    data.createdBy = firebase.auth().currentUser?.uid || null;
                    await firebase.firestore().collection('interlogic').add(data);
                    showToast('Registro creado', 'success');
                }

                if (data.cliente && window.Clientes) {
                    var mfObsDiv = document.getElementById('mf-cliente-observacion');
                    var mfObsEntrega = mfObsDiv ? mfObsDiv.textContent.replace(/^📦\s*/, '').trim() : '';
                    Clientes.saveFromRecord({
                        nombre: data.cliente,
                        direccion: data.direccion,
                        telefono: data.telefono,
                        departamento: data.departamento,
                        municipio: data.municipio,
                        vendedor: data.vendedor,
                        empresa: data.empresa,
                        condicionPago: data.condicionPago,
                        observacionEntrega: mfObsEntrega
                    });
                }
                const root = document.getElementById('m-form-root');
                if (root) root.remove();
                else {
                    document.getElementById('m-form-sheet').remove();
                    document.getElementById('m-form-backdrop').remove();
                }
                await self.loadRecords();
            } catch (err) {
                showToast('Error: ' + err.message, 'error');
                btn.disabled = false;
                btn.textContent = isEdit ? 'Guardar Cambios' : 'Crear Registro';
            }
        });
    }
};

window.InterlogicCRUD = InterlogicCRUD;
