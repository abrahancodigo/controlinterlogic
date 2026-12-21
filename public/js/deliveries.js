// ===================================
// Deliveries Module
// ===================================

const Deliveries = {
    deliveries: [],
    userIsAdmin: false,
    activeModals: [],

    closeAllModals() {
        this.activeModals.forEach(modal => {
            if (modal && modal.parentElement) {
                modal.remove();
            }
        });
        this.activeModals = [];
        this.hideImagePreview('delivery-image-preview');
        this.hideImagePreview('edit-image-preview');
    },

    // Render deliveries view
    async render() {
        if (window.innerWidth <= 768) {
            return this.renderMobile();
        }
        return this.renderDesktop();
    },

    async renderDesktop() {
        const contentArea = document.getElementById('content-area');

        // Check permissions
        const canCreate = window.permissions?.canCreate;
        const canEdit = window.permissions?.canEdit;
        const canDelete = window.permissions?.canDelete;

        this.userIsAdmin = window.permissions?.isAdmin;

        // Build form HTML for canCreate
        const formHTML = canCreate ? `
            <div class="card" id="new-delivery-form-card">
                <div class="card-header">
                    <h2>Nueva Entrega</h2>
                </div>
                <div class="card-body">
                    <form id="delivery-form">
                        <div class="form-row">
                            <div class="form-group">
                                <label for="delivery-folio">Folio (auto-generado, editable)</label>
                                <input type="text" id="delivery-folio" placeholder="Se asignará automáticamente..." readonly style="background: #f3f4f6;">
                            </div>
                            <div class="form-group">
                                <label for="delivery-fecha">Fecha de Entrega *</label>
                                <input type="date" id="delivery-fecha" required>
                            </div>
                        </div>
                        
                        <div class="form-row">
                            <div class="form-group">
                                <label for="delivery-cliente">Cliente *</label>
                                <input type="text" id="delivery-cliente" required placeholder="Nombre del cliente">
                            </div>
                            <div class="form-group">
                                <label for="delivery-tienda">Nombre de la Tienda *</label>
                                <input type="text" id="delivery-tienda" required placeholder="Nombre de la tienda">
                            </div>
                        </div>
                        
                        <div class="form-row">
                            <div class="form-group">
                                <label for="delivery-tipo-mueble">Tipo de Mueble *</label>
                                <input type="text" id="delivery-tipo-mueble" required placeholder="Ej: Sofá, Mesa, Silla">
                            </div>
                        </div>
                        
                        <div class="form-group">
                            <label for="delivery-accesorios">Accesorios *</label>
                            <textarea id="delivery-accesorios" required placeholder="Lista de accesorios incluidos (uno por línea)"></textarea>
                        </div>
                        
                        <div class="form-group">
                            <label for="delivery-foto">Fotos del mueble (opcional)</label>
                            <input type="file" id="delivery-foto" accept="image/*" multiple style="padding: 0.5rem;">
                            <div id="delivery-foto-list" style="display: flex; gap: 0.5rem; overflow-x: auto; padding: 0.4rem 0; margin-top: 0.25rem;"></div>
                            <div id="delivery-foto-library" style="display: none; margin-top: 0.75rem;">
                                <span style="display: block; font-size: 0.8rem; color: #374151; font-weight: 600;">O elige una foto guardada:</span>
                                <div id="delivery-foto-library-list" style="display: flex; gap: 0.5rem; overflow-x: auto; padding: 0.4rem 0; margin-top: 0.25rem;"></div>
                            </div>
                            <small style="color: #6b7280; display: block; margin-top: 0.25rem;">Formatos: JPG, PNG, WebP. Máximo 5MB. Toca una foto para elegir la que se imprime en el documento.</small>
                        </div>

                        <div class="form-group">
                            <label for="delivery-image">Documento firmado (opcional)</label>
                            <input type="file" id="delivery-image" accept="image/*" style="padding: 0.5rem;">
                            <div id="delivery-image-preview" style="display: none; margin-top: 0.75rem; text-align: center;">
                                <img id="delivery-image-preview-img" src="" alt="Vista previa" style="max-height: 180px; max-width: 100%; border-radius: 0.5rem; border: 1px solid #e5e7eb;">
                                <div style="display: flex; justify-content: center; align-items: center; gap: 0.5rem; margin-top: 0.5rem;">
                                    <span id="delivery-image-preview-name" style="font-size: 0.75rem; color: #6b7280; word-break: break-all;"></span>
                                    <button type="button" id="btn-clear-delivery-image" class="btn btn-sm btn-danger" style="padding: 0.2rem 0.5rem; font-size: 0.75rem;">Quitar</button>
                                </div>
                            </div>
                            <div id="delivery-image-library" style="display: none; margin-top: 0.75rem;">
                                <span style="display: block; font-size: 0.8rem; color: #374151; font-weight: 600;">O elige un documento guardado:</span>
                                <div id="delivery-image-library-list" style="display: flex; gap: 0.5rem; overflow-x: auto; padding: 0.4rem 0; margin-top: 0.25rem;"></div>
                            </div>
                            <small style="color: #6b7280; display: block; margin-top: 0.25rem;">Formatos: JPG, PNG, WebP. Máximo 5MB. No se imprime.</small>
                        </div>
                        
                        <div style="display: flex; gap: 1rem; margin-top: 2rem; flex-wrap: wrap;">
                            <button type="submit" class="btn btn-primary">
                                💾 Registrar Entrega
                            </button>
                            <button type="button" id="btn-registrar-imprimir" class="btn btn-accent">
                                🖨️ Registrar e Imprimir
                            </button>
                            <button type="button" class="btn btn-secondary" onclick="Deliveries.resetForm()">
                                🔄 Limpiar Formulario
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        ` : `
            <div class="card" style="background: linear-gradient(135deg, #e0e7ff 0%, #c7d2fe 100%); border: 2px dashed #6366f1;">
                <div class="card-body" style="text-align: center; padding: 1.5rem;">
                    <span style="font-size: 2rem;">👁️</span>
                    <h3 style="margin: 0.5rem 0; color: #4338ca;">Modo Solo Visualización</h3>
                    <p style="color: #6366f1; margin: 0;">Puedes ver e imprimir entregas, pero no crear, editar o eliminar.</p>
                </div>
            </div>
        `;

        contentArea.innerHTML = `
            ${SharedComponents.renderModuleHeader({
                icon: 'deliveries',
                title: 'Entrega de Muebles',
                subtitle: 'Registra y gestiona las entregas de muebles'
            })}
            
            ${formHTML}
            
            <div class="card">
                <div class="card-header">
                    <h2>Entregas Registradas</h2>
                </div>
                <div class="card-body">
                    <div id="deliveries-list-container">
                        <div style="text-align: center; padding: 2rem;">
                            <div class="loading-progress" style="margin: 0 auto;"><div class="loading-progress-bar"><div class="loading-progress-fill"></div></div><div class="loading-progress-pct">0%</div></div>
                            <p>Cargando entregas...</p>
                        </div>
                    </div>
                </div>
            </div>
        `;

        if (window.animateProgressPct) {
            var pctEl = contentArea.querySelector('.loading-progress-pct');
            if (pctEl) window.animateProgressPct(pctEl);
        }

        // Only setup form handlers if user has create permissions
        if (canCreate) {
            // Set default date to today
            const fechaEl = document.getElementById('delivery-fecha');
            if (fechaEl) {
                fechaEl.value = formatDateForInput(new Date());
            }

            // Pre-generate folio
            await this.generateNextFolio();

            // Setup form handler
            const form = document.getElementById('delivery-form');
            if (form) {
                form.addEventListener('submit', (e) => this.handleSubmit(e));
            }

            this._newImageSelection = null;
            const newImageInput = document.getElementById('delivery-image');
            if (newImageInput) {
                newImageInput.addEventListener('change', () => {
                    this._newImageSelection = null;
                    const file = newImageInput.files && newImageInput.files[0];
                    this.showImagePreview(file, 'delivery-image-preview-img', 'delivery-image-preview', 'delivery-image-preview-name');
                    this.renderImageLibrary('delivery-image-library-list', 'delivery-image-library', null, null);
                });
            }
            const btnClearImage = document.getElementById('btn-clear-delivery-image');
            if (btnClearImage) {
                btnClearImage.addEventListener('click', () => {
                    if (newImageInput) newImageInput.value = '';
                    this._newImageSelection = null;
                    this.hideImagePreview('delivery-image-preview');
                    this.renderImageLibrary('delivery-image-library-list', 'delivery-image-library', null, null);
                });
            }
            this.bindImageLibrary('delivery-image-library-list', (photo) => {
                this._newImageSelection = photo;
                if (newImageInput) newImageInput.value = '';
                this.showImagePreviewUrl(photo.imageUrl, photo.folio ? `Documento guardado · Folio ${photo.folio}` : 'Documento guardado', 'delivery-image-preview-img', 'delivery-image-preview', 'delivery-image-preview-name');
                this.renderImageLibrary('delivery-image-library-list', 'delivery-image-library', null, photo.imageUrl);
            });

            // Setup register and print button
            const regPrintBtn = document.getElementById('btn-registrar-imprimir');
            if (regPrintBtn) {
                regPrintBtn.addEventListener('click', (e) => this.handleSubmit(e, true));
            }
        }

        // Load deliveries (for all users)
        await this.loadDeliveries();
        if (canCreate) {
            this.initFotoCollection('new', {
                listId: 'delivery-foto-list',
                inputId: 'delivery-foto',
                libraryListId: 'delivery-foto-library-list',
                libraryContainerId: 'delivery-foto-library',
                excludeDeliveryId: null,
                existing: []
            });
            this.renderImageLibrary('delivery-image-library-list', 'delivery-image-library', null, this._newImageSelection ? this._newImageSelection.imageUrl : null);
        }
    },

    // Generate folio atomically using config/counters (same logic as desktop handleSubmit)
    async generateFolio() {
        const db = firebase.firestore();
        const currentYear = new Date().getFullYear();
        const counterRef = db.collection('config').doc('counters');
        const yearKey = `deliveries_${currentYear}`;
        let folio = null;

        await db.runTransaction(async (transaction) => {
            const counterDoc = await transaction.get(counterRef);
            const counters = counterDoc.exists ? counterDoc.data() : {};
            const nextNumber = (counters[yearKey] || 0) + 1;
            folio = `${currentYear}${String(nextNumber).padStart(3, '0')}`;
            transaction.set(counterRef, { [yearKey]: nextNumber }, { merge: true });
        });

        return folio;
    },

    // Generate next folio preview
    async generateNextFolio() {
        const folioEl = document.getElementById('delivery-folio');
        if (!folioEl) return;

        try {
            const db = firebase.firestore();
            const currentYear = new Date().getFullYear();
            const counterRef = db.collection('config').doc('counters');
            const counterDoc = await counterRef.get();

            let counters = counterDoc.exists ? counterDoc.data() : {};
            let yearKey = `deliveries_${currentYear}`;
            let nextNumber = (counters[yearKey] || 0) + 1;

            // Format: YYYYNNN
            const suggestedFolio = `${currentYear}${String(nextNumber).padStart(3, '0')}`;

            folioEl.value = suggestedFolio;
            folioEl.removeAttribute('readonly');
            folioEl.style.background = '';
        } catch (error) {
            console.error('Error generating folio:', error);
            folioEl.placeholder = 'Error al generar folio';
        }
    },

    // Handle form submission
    async handleSubmit(e, shouldPrint = false) {
        if (e && e.preventDefault) e.preventDefault();

        // Check permissions
        if (!window.permissions?.canCreate) {
            showToast('No tienes permisos para realizar esta acción', 'error');
            return;
        }

        const formEl = document.getElementById('delivery-form');
        if (formEl && !formEl.reportValidity()) return;

        // Get the triggering button or the submit button
        const submitBtn = document.querySelector('#delivery-form button[type="submit"]');
        const regPrintBtn = document.getElementById('btn-registrar-imprimir');

        setButtonLoading(submitBtn, true);
        if (regPrintBtn) regPrintBtn.disabled = true;

        try {
            const user = firebase.auth().currentUser;
            const db = firebase.firestore();

            // Get folio from input (user may have edited it)
            const folioInput = document.getElementById('delivery-folio').value.trim();
            let folio = folioInput;

            // If no folio provided, generate one
            if (!folio) {
                const currentYear = new Date().getFullYear();
                const counterRef = db.collection('config').doc('counters');

                await db.runTransaction(async (transaction) => {
                    const counterDoc = await transaction.get(counterRef);
                    let counters = counterDoc.exists ? counterDoc.data() : {};
                    let yearKey = `deliveries_${currentYear}`;
                    let nextNumber = (counters[yearKey] || 0) + 1;

                    folio = `${currentYear}${String(nextNumber).padStart(3, '0')}`;
                    transaction.set(counterRef, { [yearKey]: nextNumber }, { merge: true });
                });
            } else {
                // User provided custom folio - still update counter if it's a standard format
                const folioMatch = folio.match(/^(\d{4})(\d{3,})$/);
                if (folioMatch) {
                    const year = parseInt(folioMatch[1]);
                    const number = parseInt(folioMatch[2]);
                    const counterRef = db.collection('config').doc('counters');
                    const counterDoc = await counterRef.get();
                    let counters = counterDoc.exists ? counterDoc.data() : {};
                    let yearKey = `deliveries_${year}`;
                    let currentCounter = counters[yearKey] || 0;

                    // Only update counter if the new number is higher
                    if (number > currentCounter) {
                        await counterRef.set({ [yearKey]: number }, { merge: true });
                    }
                }
            }

            const folioExistente = await db.collection('deliveries').where('folio', '==', folio).limit(1).get();
            if (!folioExistente.empty) {
                showToast('El folio ' + folio + ' ya existe. Usa otro.', 'error');
                return;
            }

            // Parse date correctly to avoid timezone issues
            // The input gives us "YYYY-MM-DD", we need to treat this as local date
            const dateInput = document.getElementById('delivery-fecha').value;
            const [year, month, day] = dateInput.split('-').map(Number);
            // Create date at noon local time to avoid any timezone day-shift issues
            const localDate = new Date(year, month - 1, day, 12, 0, 0);

            // Get form data
            const deliveryData = {
                folio: folio,
                fecha: firebase.firestore.Timestamp.fromDate(localDate),
                cliente: document.getElementById('delivery-cliente').value.trim(),
                tienda: document.getElementById('delivery-tienda').value.trim(),
                tipoMueble: document.getElementById('delivery-tipo-mueble').value.trim(),
                accesorios: document.getElementById('delivery-accesorios').value.trim(),
                createdBy: user.uid,
                createdByName: window.currentUserData?.displayName || 'Usuario',
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            };

            try {
                const resolvedFotos = await this.resolveFotoCollection('new', folio);
                if (resolvedFotos && resolvedFotos.fotos.length) {
                    deliveryData.fotosMueble = resolvedFotos.fotos;
                    if (resolvedFotos.selected) {
                        deliveryData.fotoMuebleUrl = resolvedFotos.selected.url;
                        if (resolvedFotos.selected.path) deliveryData.fotoMueblePath = resolvedFotos.selected.path;
                    }
                }
            } catch (fotoError) {
                if (fotoError && fotoError.code === 'too-large') {
                    showToast(fotoError.message, 'error');
                    setButtonLoading(submitBtn, false);
                    if (regPrintBtn) regPrintBtn.disabled = false;
                    return;
                }
                console.error('Error uploading furniture photo:', fotoError);
                showToast('No se pudo subir la foto del mueble. La entrega se guardará sin foto.', 'warning');
            }

            const imageInput = document.getElementById('delivery-image');
            const imageFile = imageInput && imageInput.files && imageInput.files[0];
            if (imageFile || this._newImageSelection) {
                try {
                    const resolved = await this.resolveImageField(imageFile, this._newImageSelection, folio);
                    if (resolved) {
                        deliveryData.imageUrl = resolved.imageUrl;
                        if (resolved.imagePath) deliveryData.imagePath = resolved.imagePath;
                    }
                } catch (docError) {
                    if (docError && docError.code === 'too-large') {
                        showToast(docError.message, 'error');
                        setButtonLoading(submitBtn, false);
                        if (regPrintBtn) regPrintBtn.disabled = false;
                        return;
                    }
                    console.error('Error uploading signed document:', docError);
                    showToast('No se pudo subir el documento firmado. La entrega se guardará sin él.', 'warning');
                }
            }

            // Save to Firestore
            let docRef;
            try {
                docRef = await db.collection('deliveries').add(deliveryData);
            } catch (addError) {
                if (Array.isArray(deliveryData.fotosMueble)) {
                    for (const f of deliveryData.fotosMueble) {
                        if (f && f.path) { try { await firebase.storage().ref(f.path).delete(); } catch (e) {} }
                    }
                } else if (deliveryData.fotoMueblePath) {
                    try { await firebase.storage().ref(deliveryData.fotoMueblePath).delete(); } catch (e) {}
                }
                if (deliveryData.imagePath) {
                    try { await firebase.storage().ref(deliveryData.imagePath).delete(); } catch (e) {}
                }
                throw addError;
            }

            showToast(`✓ Entrega ${folio} registrada exitosamente`, 'success');

            // Optionally print
            if (shouldPrint) {
                const createdDelivery = {
                    id: docRef.id,
                    ...deliveryData,
                };

                // Add to internal list so printDelivery can find it
                this.deliveries.unshift(createdDelivery);
                this.printDelivery(docRef.id).catch(err => console.error('Error printing delivery:', err));
            }

            // Reset form
            this.resetForm();

            // Reload deliveries
            await this.loadDeliveries();
            if (document.getElementById('delivery-image-library-list')) {
                this.renderImageLibrary('delivery-image-library-list', 'delivery-image-library', null, null);
                this.renderFotoCollection('new');
            }

        } catch (error) {
            console.error('Error saving delivery:', error);
            showToast('Error al guardar la entrega', 'error');
        } finally {
            setButtonLoading(submitBtn, false);
            if (regPrintBtn) regPrintBtn.disabled = false;
        }
    },

    _releasePreview(inputId) {
        if (this._previewUrls && this._previewUrls[inputId]) {
            URL.revokeObjectURL(this._previewUrls[inputId]);
            delete this._previewUrls[inputId];
        }
    },

    showImagePreview(file, imgId, containerId, nameId) {
        const container = document.getElementById(containerId);
        const img = document.getElementById(imgId);
        const nameEl = nameId ? document.getElementById(nameId) : null;
        if (!container || !img) return;
        if (!file || !file.type || !file.type.startsWith('image/')) {
            container.style.display = 'none';
            return;
        }
        this._previewUrls = this._previewUrls || {};
        this._releasePreview(containerId);
        const url = URL.createObjectURL(file);
        this._previewUrls[containerId] = url;
        img.src = url;
        if (nameEl) nameEl.textContent = `${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
        container.style.display = 'block';
    },

    showImagePreviewUrl(url, label, imgId, containerId, nameId) {
        const container = document.getElementById(containerId);
        const img = document.getElementById(imgId);
        const nameEl = nameId ? document.getElementById(nameId) : null;
        if (!container || !img) return;
        this._previewUrls = this._previewUrls || {};
        this._releasePreview(containerId);
        img.src = sanitizeUrl(url) || '';
        if (nameEl) nameEl.textContent = label || '';
        container.style.display = 'block';
    },

    getDeliveryFotos(delivery) {
        if (!delivery) return [];
        if (Array.isArray(delivery.fotosMueble) && delivery.fotosMueble.length) {
            return delivery.fotosMueble.filter(f => f && f.url).map(f => ({ url: f.url, path: f.path || '' }));
        }
        if (delivery.fotoMuebleUrl) return [{ url: delivery.fotoMuebleUrl, path: delivery.fotoMueblePath || '' }];
        return [];
    },

    getImageLibrary(excludeDeliveryId, field = 'imageUrl', excludeUrls) {
        const seen = new Set(excludeUrls || []);
        const photos = [];
        (this.deliveries || []).forEach(d => {
            if (d.id === excludeDeliveryId) return;
            if (field === 'fotoMuebleUrl') {
                this.getDeliveryFotos(d).forEach(f => {
                    if (!f.url || seen.has(f.url)) return;
                    seen.add(f.url);
                    photos.push({ imageUrl: f.url, imagePath: f.path || '', folio: d.folio || '' });
                });
                return;
            }
            const url = d[field];
            if (!url || seen.has(url)) return;
            seen.add(url);
            photos.push({ imageUrl: url, imagePath: d.imagePath || '', folio: d.folio || '' });
        });
        return photos;
    },

    renderImageLibrary(listId, containerId, excludeDeliveryId, selectedUrl, field = 'imageUrl', excludeUrls) {
        const list = document.getElementById(listId);
        const container = document.getElementById(containerId);
        if (!list || !container) return;
        const photos = this.getImageLibrary(excludeDeliveryId, field, excludeUrls);
        list._deliveryPhotos = photos;
        if (!photos.length) {
            container.style.display = 'none';
            list.innerHTML = '';
            return;
        }
        container.style.display = 'block';
        list.innerHTML = photos.map((p, idx) => {
            const url = (sanitizeUrl(p.imageUrl) || '').replace(/"/g, '&quot;');
            const active = selectedUrl && p.imageUrl === selectedUrl ? 'border-color:#2563eb;' : 'border-color:transparent;';
            const title = p.folio ? 'Folio ' + sanitizeHTML(p.folio) : 'Foto guardada';
            return `<img class="delivery-library-thumb" data-index="${idx}" src="${url}" alt="Foto guardada" title="${title}" style="width:64px;height:64px;object-fit:cover;border-radius:8px;border:2px solid;${active}cursor:pointer;flex:0 0 auto;background:#f8fafc;">`;
        }).join('');
    },

    bindImageLibrary(listId, onSelect) {
        const list = document.getElementById(listId);
        if (!list) return;
        list.addEventListener('click', (e) => {
            const img = e.target.closest('.delivery-library-thumb');
            if (!img) return;
            const photos = list._deliveryPhotos || [];
            const photo = photos[Number(img.dataset.index)];
            if (photo) onSelect(photo);
        });
    },

    initFotoCollection(key, config) {
        this._fotoCollections = this._fotoCollections || {};
        this._fotoItemSeq = this._fotoItemSeq || 0;
        const prev = this._fotoCollections[key];
        if (prev) {
            prev.items.forEach(it => {
                if (it.kind === 'file' && it.previewUrl) {
                    try { URL.revokeObjectURL(it.previewUrl); } catch (e) {}
                }
            });
        }
        const items = (config.existing || []).map(p => ({ id: 'f' + (++this._fotoItemSeq), kind: 'stored', url: p.url, path: p.path || '' }));
        let selectedId = null;
        if (config.selectedUrl) {
            const match = items.find(it => it.url === config.selectedUrl);
            if (match) selectedId = match.id;
        }
        if (!selectedId && items.length) selectedId = items[0].id;
        const state = {
            items,
            selectedId,
            listId: config.listId,
            inputId: config.inputId,
            libraryListId: config.libraryListId,
            libraryContainerId: config.libraryContainerId,
            excludeDeliveryId: config.excludeDeliveryId || null
        };
        this._fotoCollections[key] = state;
        const list = document.getElementById(config.listId);
        if (list) {
            list.addEventListener('click', (e) => {
                const viewBtn = e.target.closest('.foto-thumb-view');
                if (viewBtn) {
                    const item = state.items.find(it => it.id === viewBtn.dataset.id);
                    if (item) this.openFotoViewer(item.previewUrl || sanitizeUrl(item.url) || '');
                    return;
                }
                const removeBtn = e.target.closest('.foto-thumb-remove');
                if (removeBtn) {
                    this.removeFotoItem(key, removeBtn.dataset.id);
                    return;
                }
                const img = e.target.closest('.foto-thumb-select');
                if (img) this.selectFotoItem(key, img.dataset.id);
            });
        }
        const input = document.getElementById(config.inputId);
        if (input) {
            input.addEventListener('change', () => this.handleFotoFiles(key, input));
        }
        this.bindImageLibrary(config.libraryListId, (photo) => this.addLibraryFotoItem(key, photo));
        this.renderFotoCollection(key);
    },

    fotoCollectionUrls(key) {
        const state = this._fotoCollections && this._fotoCollections[key];
        if (!state) return [];
        return state.items.map(it => it.url).filter(Boolean);
    },

    renderFotoCollection(key) {
        const state = this._fotoCollections && this._fotoCollections[key];
        if (!state) return;
        const list = document.getElementById(state.listId);
        if (list) {
            if (!state.items.length) {
                list.innerHTML = '<span style="font-size:0.78rem;color:#6b7280;padding:0.25rem 0;display:block;">Sin fotos agregadas</span>';
            } else {
                list.innerHTML = state.items.map(item => {
                    const rawSrc = item.previewUrl ? item.previewUrl : (sanitizeUrl(item.url) || '');
                    const src = rawSrc.replace(/"/g, '&quot;');
                    const selected = item.id === state.selectedId;
                    return `<div class="foto-thumb" data-id="${item.id}" style="position:relative;flex:0 0 auto;width:72px;height:72px;">
                        <img class="foto-thumb-select" data-id="${item.id}" src="${src}" alt="Foto del mueble" title="Usar en el PDF" style="width:72px;height:72px;object-fit:cover;border-radius:8px;border:2px solid ${selected ? '#2563eb' : '#e5e7eb'};cursor:pointer;background:#f8fafc;">
                        ${selected ? '<span style="position:absolute;left:2px;bottom:2px;background:#2563eb;color:#fff;font-size:0.6rem;padding:1px 4px;border-radius:4px;pointer-events:none;">PDF</span>' : ''}
                        <button type="button" class="foto-thumb-view" data-id="${item.id}" title="Ver tamaño completo" aria-label="Ver tamaño completo" style="position:absolute;top:4px;left:4px;width:24px;height:24px;border:1px solid #2563eb;border-radius:50%;background:#ffffff;color:#1e3a8a;cursor:pointer;padding:0;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.35);"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg></button>
                        <button type="button" class="foto-thumb-remove" data-id="${item.id}" title="Quitar foto" aria-label="Quitar foto" style="position:absolute;top:4px;right:4px;width:22px;height:22px;border:none;border-radius:50%;background:#dc2626;color:#fff;font-size:12px;font-weight:700;line-height:22px;cursor:pointer;padding:0;box-shadow:0 1px 4px rgba(0,0,0,.35);">✕</button>
                    </div>`;
                }).join('');
            }
        }
        this.renderImageLibrary(state.libraryListId, state.libraryContainerId, state.excludeDeliveryId, null, 'fotoMuebleUrl', this.fotoCollectionUrls(key));
    },

    handleFotoFiles(key, input) {
        const state = this._fotoCollections && this._fotoCollections[key];
        if (!state) return;
        const files = Array.from(input.files || []);
        let firstNewId = null;
        files.forEach(file => {
            if (!file || (file.type && !file.type.startsWith('image/'))) return;
            const id = 'f' + (++this._fotoItemSeq);
            state.items.push({ id, kind: 'file', file, previewUrl: URL.createObjectURL(file) });
            if (!firstNewId) firstNewId = id;
        });
        if (firstNewId) state.selectedId = firstNewId;
        input.value = '';
        this.renderFotoCollection(key);
    },

    addLibraryFotoItem(key, photo) {
        const state = this._fotoCollections && this._fotoCollections[key];
        if (!state || !photo) return;
        const existing = state.items.find(it => it.url === photo.imageUrl);
        if (existing) {
            state.selectedId = existing.id;
            this.renderFotoCollection(key);
            return;
        }
        const id = 'f' + (++this._fotoItemSeq);
        state.items.push({ id, kind: 'library', url: photo.imageUrl, source: photo });
        state.selectedId = id;
        this.renderFotoCollection(key);
    },

    openFotoViewer(src) {
        if (!src) return;
        const overlay = document.createElement('div');
        this.activeModals.push(overlay);
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;z-index:10050;padding:1rem;';
        overlay.innerHTML = `<button type="button" title="Cerrar" style="position:absolute;top:1rem;right:1rem;background:#fff;border:none;border-radius:50%;width:40px;height:40px;font-size:1.3rem;cursor:pointer;">✕</button><img src="${src.replace(/"/g, '&quot;')}" alt="Foto del mueble" style="max-width:92vw;max-height:88vh;border-radius:0.5rem;box-shadow:0 8px 30px rgba(0,0,0,.4);background:#fff;">`;
        const close = () => {
            overlay.remove();
            this.activeModals = this.activeModals.filter(m => m !== overlay);
        };
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay || e.target.closest('button')) close();
        });
        document.body.appendChild(overlay);
    },

    selectFotoItem(key, id) {
        const state = this._fotoCollections && this._fotoCollections[key];
        if (!state) return;
        if (!state.items.some(it => it.id === id)) return;
        state.selectedId = id;
        this.renderFotoCollection(key);
    },

    removeFotoItem(key, id) {
        const state = this._fotoCollections && this._fotoCollections[key];
        if (!state) return;
        const idx = state.items.findIndex(it => it.id === id);
        if (idx < 0) return;
        const item = state.items[idx];
        if (item.kind === 'file' && item.previewUrl) {
            try { URL.revokeObjectURL(item.previewUrl); } catch (e) {}
        }
        state.items.splice(idx, 1);
        if (state.selectedId === id) {
            state.selectedId = state.items.length ? state.items[0].id : null;
        }
        this.renderFotoCollection(key);
    },

    resetFotoCollection(key) {
        const state = this._fotoCollections && this._fotoCollections[key];
        if (!state) return;
        state.items.forEach(item => {
            if (item.kind === 'file' && item.previewUrl) {
                try { URL.revokeObjectURL(item.previewUrl); } catch (e) {}
            }
        });
        state.items = [];
        state.selectedId = null;
        this.renderFotoCollection(key);
    },

    async resolveFotoCollection(key, folioRef) {
        const state = this._fotoCollections && this._fotoCollections[key];
        if (!state) return null;
        const resolved = [];
        const uploadedPaths = [];
        try {
            for (const item of state.items) {
                if (item.kind === 'stored') {
                    resolved.push({ id: item.id, url: item.url, path: item.path || '' });
                } else if (item.kind === 'file') {
                    const uploaded = await this.uploadImageFile(item.file, folioRef);
                    if (uploaded.imagePath) uploadedPaths.push(uploaded.imagePath);
                    resolved.push({ id: item.id, url: uploaded.imageUrl, path: uploaded.imagePath || '' });
                } else if (item.kind === 'library') {
                    const reused = await this.prepareReusedImage(item.source, folioRef);
                    if (reused) {
                        if (reused.imagePath) uploadedPaths.push(reused.imagePath);
                        resolved.push({ id: item.id, url: reused.imageUrl, path: reused.imagePath || '' });
                    }
                }
            }
        } catch (err) {
            for (const p of uploadedPaths) {
                try { await firebase.storage().ref(p).delete(); } catch (e) {}
            }
            throw err;
        }
        const selected = resolved.find(r => r.id === state.selectedId) || resolved[0] || null;
        return {
            fotos: resolved.map(r => ({ url: r.url, path: r.path || '' })),
            selected: selected ? { url: selected.url, path: selected.path || '' } : null
        };
    },

    async normalizeImageBlob(blob) {
        if (!blob || !blob.size) return blob;
        if (blob.type && blob.type.startsWith('image/')) return blob;
        try {
            const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
            let type = '';
            if (bytes[0] === 0xFF && bytes[1] === 0xD8) type = 'image/jpeg';
            else if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) type = 'image/png';
            else if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) type = 'image/webp';
            else if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) type = 'image/gif';
            return type ? new Blob([blob], { type }) : blob;
        } catch (e) {
            return blob;
        }
    },

    async prepareReusedImage(source, folioRef) {
        if (!source || !source.imageUrl) return null;
        const storage = firebase.storage();
        if (source.imagePath) {
            const ext = (source.imagePath.split('.').pop() || 'jpg').toLowerCase();
            const safeExt = /^[a-z0-9]+$/.test(ext) ? ext : 'jpg';
            const folioPart = String(folioRef || 'foto').replace(/[^a-zA-Z0-9_-]/g, '_') || 'foto';
            try {
                let blob = await this.fetchImageBlob(source.imageUrl);
                if (!blob) {
                    const freshUrl = await storage.ref(source.imagePath).getDownloadURL();
                    blob = await this.fetchImageBlob(freshUrl);
                }
                if (!blob) return { imageUrl: source.imageUrl };
                blob = await this.normalizeImageBlob(blob);
                const fileName = `deliveries/${folioPart}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
                const contentType = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg';
                const snap = await storage.ref(fileName).put(blob, { contentType });
                return { imageUrl: await snap.ref.getDownloadURL(), imagePath: fileName };
            } catch (e) {
                console.error('Error copying reused image:', e);
            }
        }
        return { imageUrl: source.imageUrl };
    },

    async uploadImageFile(file, folioRef) {
        const compressed = await this.compressImage(file);
        if (compressed.size > 5 * 1024 * 1024) {
            const err = new Error('La imagen es demasiado grande. Máximo 5MB.');
            err.code = 'too-large';
            throw err;
        }
        const storage = firebase.storage();
        const ext = (compressed.name.split('.').pop() || 'jpg').toLowerCase();
        const folioPart = String(folioRef || 'foto').replace(/[^a-zA-Z0-9_-]/g, '_') || 'foto';
        const fileName = `deliveries/${folioPart}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const mimeType = compressed.type && compressed.type.startsWith('image/') ? compressed.type : 'image/jpeg';
        const snap = await storage.ref(fileName).put(compressed, { contentType: mimeType });
        return { imageUrl: await snap.ref.getDownloadURL(), imagePath: fileName };
    },

    async resolveImageField(file, selection, folioRef) {
        if (file) return this.uploadImageFile(file, folioRef);
        if (selection) return this.prepareReusedImage(selection, folioRef);
        return null;
    },

    async fetchImageBlob(url) {
        if (!url) return null;
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 30000);
            let res;
            try {
                res = await fetch(url, { mode: 'cors', cache: 'no-store', signal: controller.signal });
            } finally {
                clearTimeout(timer);
            }
            if (!res.ok) return null;
            const blob = await res.blob();
            return blob && blob.size ? blob : null;
        } catch (e) {
            return null;
        }
    },

    blobToDataUrl(blob, fallback) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => resolve(fallback || '');
            reader.readAsDataURL(blob);
        });
    },

    async blobToPrintDataUrl(blob, fallback) {
        if (!blob || !blob.size) return fallback || '';
        blob = await this.normalizeImageBlob(blob);
        let objectUrl = '';
        try {
            objectUrl = URL.createObjectURL(blob);
            const dataUrl = await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = () => {
                    try {
                        const srcW = img.naturalWidth || img.width;
                        const srcH = img.naturalHeight || img.height;
                        if (!srcW || !srcH) return reject(new Error('empty image'));
                        const maxSide = 1400;
                        const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
                        const width = Math.max(1, Math.round(srcW * scale));
                        const height = Math.max(1, Math.round(srcH * scale));
                        const canvas = document.createElement('canvas');
                        canvas.width = width;
                        canvas.height = height;
                        const ctx = canvas.getContext('2d');
                        if (!ctx) return reject(new Error('canvas unavailable'));
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, width, height);
                        ctx.drawImage(img, 0, 0, width, height);
                        resolve(canvas.toDataURL('image/jpeg', 0.86));
                    } catch (e) {
                        reject(e);
                    }
                };
                img.onerror = () => reject(new Error('image decode failed'));
                img.src = objectUrl;
            });
            if (dataUrl && dataUrl.startsWith('data:image/')) return dataUrl;
        } catch (e) {
        } finally {
            if (objectUrl) {
                try { URL.revokeObjectURL(objectUrl); } catch (e) {}
            }
        }
        if (blob.type && blob.type.startsWith('image/')) return this.blobToDataUrl(blob, fallback);
        return fallback || '';
    },

    imageUrlToDataUrl(url) {
        return new Promise((resolve) => {
            if (!url) return resolve('');
            const img = new Image();
            img.crossOrigin = 'anonymous';
            let settled = false;
            const timer = setTimeout(() => finish(''), 30000);
            const finish = (value) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(value);
            };
            img.onload = () => {
                try {
                    const srcW = img.naturalWidth || img.width;
                    const srcH = img.naturalHeight || img.height;
                    if (!srcW || !srcH) return finish('');
                    const maxSide = 1400;
                    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
                    const width = Math.max(1, Math.round(srcW * scale));
                    const height = Math.max(1, Math.round(srcH * scale));
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return finish('');
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, width, height);
                    ctx.drawImage(img, 0, 0, width, height);
                    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
                    finish(dataUrl && dataUrl.startsWith('data:image/') ? dataUrl : '');
                } catch (e) {
                    finish('');
                }
            };
            img.onerror = () => finish('');
            img.src = url;
        });
    },

    getFotoForPrint(delivery) {
        if (!delivery) return { url: '', path: '' };
        const fotos = this.getDeliveryFotos(delivery);
        if (delivery.fotoMuebleUrl) {
            const match = fotos.find(f => f.url === delivery.fotoMuebleUrl);
            const path = delivery.fotoMueblePath || (match && match.path) || '';
            return { url: delivery.fotoMuebleUrl, path };
        }
        const first = fotos[0] || null;
        return first ? { url: first.url, path: delivery.fotoMueblePath || first.path || '' } : { url: '', path: '' };
    },

    waitForImages(root) {
        if (!root) return Promise.resolve();
        return Promise.all(Array.from(root.querySelectorAll('img')).map(img => new Promise((resolve) => {
            const done = () => {
                if (img.decode) img.decode().then(resolve).catch(resolve);
                else resolve();
            };
            if (img.complete) done();
            else {
                img.onload = done;
                img.onerror = resolve;
            }
        })));
    },

    async imageForPrint(url, path) {
        if (!url || url.startsWith('data:')) return url || '';
        const blob = await this.fetchImageBlob(url);
        if (blob) {
            const converted = await this.blobToPrintDataUrl(blob, '');
            if (converted) return converted;
        }
        const candidatePaths = [];
        if (path) candidatePaths.push(path);
        const urlPathMatch = url.match(/\/o\/([^?#]+)/);
        if (urlPathMatch) {
            try {
                const extracted = decodeURIComponent(urlPathMatch[1]);
                if (extracted && !candidatePaths.includes(extracted)) candidatePaths.push(extracted);
            } catch (e) {}
        }
        if (window.firebase && firebase.storage) {
            for (const candidate of candidatePaths) {
                try {
                    const freshUrl = await firebase.storage().ref(candidate).getDownloadURL();
                    if (!freshUrl) continue;
                    const freshBlob = await this.fetchImageBlob(freshUrl);
                    if (freshBlob) {
                        const converted = await this.blobToPrintDataUrl(freshBlob, '');
                        if (converted) return converted;
                    }
                } catch (e) {
                    console.error('Error reading photo from storage for PDF:', e);
                }
            }
        }
        const viaImg = await this.imageUrlToDataUrl(url);
        if (viaImg) return viaImg;
        return url;
    },

    hideImagePreview(containerId) {
        const container = document.getElementById(containerId);
        if (container) container.style.display = 'none';
        this._releasePreview(containerId);
    },

    compressImage(file, maxSide = 1600, quality = 0.82) {
        return new Promise((resolve) => {
            if (!file || !file.type || !file.type.startsWith('image/')) return resolve(file);
            if (typeof URL === 'undefined' || typeof document === 'undefined') return resolve(file);
            const objectUrl = URL.createObjectURL(file);
            const img = new Image();
            let settled = false;
            let timer = null;
            const finish = (result) => {
                if (settled) return;
                settled = true;
                if (timer) clearTimeout(timer);
                URL.revokeObjectURL(objectUrl);
                resolve(result);
            };
            timer = setTimeout(() => finish(file), 15000);
            img.onload = () => {
                try {
                    let { width, height } = img;
                    const scale = Math.min(1, maxSide / Math.max(width, height));
                    width = Math.round(width * scale);
                    height = Math.round(height * scale);
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);
                    canvas.toBlob((blob) => {
                        if (!blob || blob.size >= file.size) return finish(file);
                        try {
                            const baseName = (file.name || 'imagen').replace(/\.[^.]+$/, '');
                            finish(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() }));
                        } catch (err) {
                            finish(file);
                        }
                    }, 'image/jpeg', quality);
                } catch (err) {
                    finish(file);
                }
            };
            img.onerror = () => finish(file);
            img.src = objectUrl;
        });
    },

    // Reset form
    resetForm() {
        const form = document.getElementById('delivery-form');
        if (form) {
            form.reset();
        }
        this.hideImagePreview('delivery-image-preview');
        this._newImageSelection = null;
        this.resetFotoCollection('new');
        this.renderImageLibrary('delivery-image-library-list', 'delivery-image-library', null, null);
        const fechaEl = document.getElementById('delivery-fecha');
        if (fechaEl) {
            fechaEl.value = formatDateForInput(new Date());
        }
        // Regenerate folio for next entry
        this.generateNextFolio();
    },

    // Load deliveries from Firestore
    async loadDeliveries() {
        try {
            // All authenticated users can see all deliveries
            const snapshot = await firebase.firestore()
                .collection('deliveries')
                .orderBy('createdAt', 'desc')
                .limit(50)
                .get();

            this.deliveries = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            this.isMobile = window.innerWidth <= 768;
            if (this.isMobile) {
                this.renderMobileCards();
            } else {
                this.renderDeliveriesList();
            }
        } catch (error) {
            console.error('Error loading deliveries:', error);
            showToast('Error al cargar entregas', 'error');

            const container = document.getElementById('deliveries-list-container');
            if (container) {
                container.innerHTML = `
                    <p style="text-align: center; color: var(--error); padding: 2rem;">
                        Error al cargar entregas. Intenta de nuevo.
                    </p>
                `;
            }
        }
    },

    // Render deliveries list
    renderDeliveriesList() {
        const container = document.getElementById('deliveries-list-container');
        if (!container) return;

        // Get permissions again for rendering buttons
        const canEdit = window.permissions?.canEdit;
        const canDelete = window.permissions?.canDelete;

        if (this.deliveries.length === 0) {
            container.innerHTML = `
                <p style="text-align: center; padding: 2rem; color: var(--text-secondary);">
                    No hay entregas registradas
                </p>
            `;
            return;
        }

        const tableHTML = `
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th>Folio</th>
                            <th>Fecha</th>
                            <th>Cliente</th>
                            <th>Tienda</th>
                            <th>Tipo de Mueble</th>
                            <th>Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${this.deliveries.map(delivery => `
                            <tr>
                                <td data-label="Folio"><strong>${sanitizeHTML(delivery.folio || delivery.id.substring(0, 8).toUpperCase())}</strong></td>
                                <td data-label="Fecha">${delivery.fecha ? formatDate(delivery.fecha) : 'N/A'}</td>
                                <td data-label="Cliente">${sanitizeHTML(delivery.cliente)}</td>
                                <td data-label="Tienda">${sanitizeHTML(delivery.tienda)}</td>
                                <td data-label="Mueble">${sanitizeHTML(delivery.tipoMueble)}</td>
                                <td class="actions-cell">
                                    <div style="display: flex; gap: 0.25rem; flex-wrap: wrap;">
                                        <button 
                                            class="btn btn-sm btn-secondary" 
                                            onclick="Deliveries.viewDelivery('${delivery.id}')"
                                            title="Ver detalles"
                                            style="min-width: 32px; padding: 0.25rem 0.5rem;"
                                        >👁️</button>
                                        <button 
                                            class="btn btn-sm btn-accent ${!canEdit ? 'btn-disabled' : ''}" 
                                            onclick="${canEdit ? `Deliveries.editDelivery('${delivery.id}')` : ''}"
                                            ${!canEdit ? 'disabled' : ''}
                                            title="Editar"
                                            style="min-width: 32px; padding: 0.25rem 0.5rem;"
                                        >✏️</button>
                                        <button 
                                            class="btn btn-sm btn-primary" 
                                            onclick="Deliveries.printDelivery('${delivery.id}')"
                                            title="Imprimir"
                                            style="min-width: 32px; padding: 0.25rem 0.5rem;"
                                        >🖨️</button>
                                        ${this.getDeliveryFotos(delivery).length ? `
                                        <button
                                            class="btn btn-sm btn-info"
                                            onclick="Deliveries.viewImage('${delivery.id}', 'fotoMuebleUrl')"
                                            title="Ver foto del mueble"
                                            style="min-width: 32px; padding: 0.25rem 0.5rem; background: #0ea5e9;"
                                        >📷</button>
                                        ` : ''}
                                        ${delivery.imageUrl ? `
                                        <button 
                                            class="btn btn-sm btn-info" 
                                            onclick="Deliveries.viewImage('${delivery.id}')"
                                            title="Ver documento firmado"
                                            style="min-width: 32px; padding: 0.25rem 0.5rem; background: #3b82f6;"
                                        >🖼️</button>
                                        ` : ''}
                                        <button 
                                            class="btn btn-sm btn-danger ${!canDelete ? 'btn-disabled' : ''}" 
                                            onclick="${canDelete ? `Deliveries.deleteDelivery('${delivery.id}')` : ''}"
                                            ${!canDelete ? 'disabled' : ''}
                                            title="Eliminar"
                                            style="min-width: 32px; padding: 0.25rem 0.5rem;"
                                        >🗑️</button>
                                    </div>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;

        container.innerHTML = tableHTML;
    },

    // View delivery image
    viewImage(deliveryId, field = 'imageUrl') {
        const delivery = this.deliveries.find(d => d.id === deliveryId);
        if (!delivery) return;
        const imgUrl = delivery[field] || (field === 'fotoMuebleUrl' ? ((this.getDeliveryFotos(delivery)[0] || {}).url) : '');
        if (!imgUrl) return;
        const imageUrl = sanitizeHTML(imgUrl).replace(/"/g, '&quot;');

        this.closeAllModals();
        const modal = document.createElement('div');
        this.activeModals.push(modal);
        modal.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0, 0, 0, 0.9);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 10000;
            padding: 1rem;
        `;

        modal.innerHTML = `
            <button onclick="Deliveries.closeAllModals()" style="
                position: absolute;
                top: 1rem;
                right: 1rem;
                background: white;
                border: none;
                border-radius: 50%;
                width: 40px;
                height: 40px;
                font-size: 1.5rem;
                cursor: pointer;
                z-index: 10;
            ">✕</button>
            <div style="max-width: 90vw; max-height: 90vh; text-align: center;">
                <img src="${imageUrl}" style="max-width: 100%; max-height: 85vh; border-radius: 0.5rem;" alt="Imagen de entrega ${sanitizeHTML(delivery.folio || '')}" onerror="this.style.display='none';var ilErr=document.getElementById('delivery-image-error');if(ilErr)ilErr.style.display='block';">
                <p id="delivery-image-error" style="display: none; color: #fca5a5; margin-top: 1rem; font-size: 1rem;">No se pudo cargar la imagen. El archivo puede haber sido eliminado; vuelve a subirlo desde Editar.</p>
                <p style="color: white; margin-top: 1rem; font-size: 1.1rem;">
                    📦 Entrega: <strong>${sanitizeHTML(delivery.folio || delivery.id.substring(0, 8).toUpperCase())}</strong>
                </p>
            </div>
        `;

        document.body.appendChild(modal);

        // Close on background click
        const clickHandler = (e) => {
            if (e.target === modal) {
                this.closeAllModals();
            }
        };
        modal.addEventListener('click', clickHandler);
    },

    // View delivery details
    viewDelivery(deliveryId) {
        const delivery = this.deliveries.find(d => d.id === deliveryId);
        if (!delivery) return;

        // Get permissions again for rendering buttons
        const canEdit = window.permissions?.canEdit;
        const canDelete = window.permissions?.canDelete;
        const imageSrc = delivery.imageUrl ? sanitizeHTML(delivery.imageUrl).replace(/"/g, '&quot;') : '';
        const deliveryFotos = this.getDeliveryFotos(delivery);
        const mainFotoUrl = delivery.fotoMuebleUrl || (deliveryFotos[0] && deliveryFotos[0].url) || '';
        const fotoSrc = mainFotoUrl ? sanitizeHTML(mainFotoUrl).replace(/"/g, '&quot;') : '';

        this.closeAllModals();
        const modal = document.createElement('div');
        this.activeModals.push(modal);
        modal.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0, 0, 0, 0.5);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 10000;
            padding: 1rem;
        `;

        modal.innerHTML = `
            <div style="background: white; border-radius: 1rem; padding: 2rem; max-width: 800px; width: 100%; max-height: 90vh; overflow-y: auto;">
                <h2 style="margin-bottom: 1.5rem;">Detalle de Entrega</h2>
                
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 1.5rem;">
                    <div>
                        <strong>Fecha:</strong><br>
                        ${delivery.fecha ? formatDate(delivery.fecha) : 'N/A'}
                    </div>
                    <div>
                        <strong>Cliente:</strong><br>
                        ${sanitizeHTML(delivery.cliente)}
                    </div>
                    <div>
                        <strong>Tienda:</strong><br>
                        ${sanitizeHTML(delivery.tienda)}
                    </div>
                    <div>
                        <strong>Tipo de Mueble:</strong><br>
                        ${sanitizeHTML(delivery.tipoMueble)}
                    </div>
                </div>
                
                <div style="margin-bottom: 1.5rem;">
                    <strong>Accesorios:</strong><br>
                    <pre style="white-space: pre-wrap; font-family: var(--font-family); margin-top: 0.5rem;">${sanitizeHTML(delivery.accesorios)}</pre>
                </div>

                ${fotoSrc ? `
                <div style="margin-bottom: 1.5rem;">
                    <strong>Foto del mueble:</strong><br>
                    <img src="${fotoSrc}" alt="Foto del mueble ${sanitizeHTML(delivery.folio || '')}" style="max-width: 100%; max-height: 320px; border-radius: 0.5rem; margin-top: 0.5rem; cursor: pointer; border: 1px solid var(--border-color, #e5e7eb);" onclick="Deliveries.viewImage('${deliveryId}', 'fotoMuebleUrl')" onerror="this.style.display='none';var ilFotoErr=document.getElementById('delivery-foto-error-${deliveryId}');if(ilFotoErr)ilFotoErr.style.display='block';">
                    <p id="delivery-foto-error-${deliveryId}" style="display: none; color: var(--danger, #dc2626); margin-top: 0.5rem; font-size: 0.9rem;">No se pudo cargar la foto del mueble.</p>
                </div>` : ''}

                ${imageSrc ? `
                <div style="margin-bottom: 1.5rem;">
                    <strong>Documento firmado:</strong><br>
                    <img src="${imageSrc}" alt="Documento firmado ${sanitizeHTML(delivery.folio || '')}" style="max-width: 100%; max-height: 320px; border-radius: 0.5rem; margin-top: 0.5rem; cursor: pointer; border: 1px solid var(--border-color, #e5e7eb);" onclick="Deliveries.viewImage('${deliveryId}')" onerror="this.style.display='none';var ilDocErr=document.getElementById('delivery-doc-error-${deliveryId}');if(ilDocErr)ilDocErr.style.display='block';">
                    <p id="delivery-doc-error-${deliveryId}" style="display: none; color: var(--danger, #dc2626); margin-top: 0.5rem; font-size: 0.9rem;">No se pudo cargar el documento firmado. Vuelve a subirlo desde Editar.</p>
                </div>` : ''}
                
                <div style="display: flex; gap: 1rem; margin-top: 2rem; flex-wrap: wrap;">
                    <button class="btn btn-primary" onclick="Deliveries.printDelivery('${deliveryId}')">
                        🖨️ Imprimir
                    </button>
                    <button class="btn btn-accent ${!canEdit ? 'btn-disabled' : ''}" 
                            onclick="${canEdit ? `Deliveries.closeAllModals(); Deliveries.editDelivery('${deliveryId}')` : ''}"
                            ${!canEdit ? 'disabled' : ''}>
                        ✏️ Editar
                    </button>
                    <button class="btn btn-danger ${!canDelete ? 'btn-disabled' : ''}" 
                            onclick="${canDelete ? `Deliveries.deleteDelivery('${deliveryId}')` : ''}"
                            ${!canDelete ? 'disabled' : ''}>
                        🗑️ Eliminar
                    </button>
                    <button class="btn btn-secondary" onclick="Deliveries.closeAllModals()">
                        Cerrar
                    </button>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        // Close on background click
        const clickHandler = (e) => {
            if (e.target === modal) {
                this.closeAllModals();
            }
        };
        modal.addEventListener('click', clickHandler);
    },

    // Edit delivery
    editDelivery(deliveryId) {
        // Check permissions
        if (!window.permissions?.canEdit) {
            showToast('No tienes permisos para editar entregas', 'error');
            return;
        }

        const delivery = this.deliveries.find(d => d.id === deliveryId);
        if (!delivery) return;
        const safeAttribute = value => sanitizeHTML(value).replace(/"/g, '&quot;');

        // Format date for input
        let dateValue = '';
        if (delivery.fecha) {
            const date = delivery.fecha.toDate ? delivery.fecha.toDate() : new Date(delivery.fecha);
            dateValue = formatDateForInput(date);
        }

        this.closeAllModals();
        const modal = document.createElement('div');
        this.activeModals.push(modal);
        modal.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0, 0, 0, 0.5);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 10000;
            padding: 1rem;
        `;

        modal.innerHTML = `
            <div style="background: white; border-radius: 1rem; padding: 2rem; max-width: 600px; width: 100%; max-height: 90vh; overflow-y: auto;">
                <h2 style="margin-bottom: 1.5rem;">✏️ Editar Entrega</h2>
                
                <form id="edit-delivery-form">
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label for="edit-folio"><strong>Folio</strong></label>
                        <input type="text" id="edit-folio" value="${safeAttribute(delivery.folio || delivery.id.substring(0, 8).toUpperCase())}" style="width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 0.5rem;">
                    </div>
                    
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label for="edit-fecha"><strong>Fecha *</strong></label>
                        <input type="date" id="edit-fecha" value="${dateValue}" required style="width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 0.5rem;">
                    </div>
                    
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label for="edit-cliente"><strong>Cliente *</strong></label>
                        <input type="text" id="edit-cliente" value="${safeAttribute(delivery.cliente)}" required style="width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 0.5rem;">
                    </div>
                    
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label for="edit-tienda"><strong>Tienda *</strong></label>
                        <input type="text" id="edit-tienda" value="${safeAttribute(delivery.tienda)}" required style="width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 0.5rem;">
                    </div>
                    
                    <div class="form-group" style="margin-bottom: 1rem;">
                        <label for="edit-tipo-mueble"><strong>Tipo de Mueble *</strong></label>
                        <input type="text" id="edit-tipo-mueble" value="${safeAttribute(delivery.tipoMueble)}" required style="width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 0.5rem;">
                    </div>
                    
                    <div class="form-group" style="margin-bottom: 1.5rem;">
                        <label for="edit-accesorios"><strong>Accesorios *</strong></label>
                        <textarea id="edit-accesorios" required style="width: 100%; padding: 0.5rem; border: 1px solid #ddd; border-radius: 0.5rem; min-height: 100px;">${sanitizeHTML(delivery.accesorios)}</textarea>
                    </div>

                    <div class="form-group" style="margin-bottom: 1.5rem; border-top: 1px solid #eee; padding-top: 1rem;">
                        <label><strong>Fotos del mueble</strong></label>
                        <input type="file" id="edit-foto" accept="image/*" multiple style="width: 100%; padding: 0.5rem;">
                        <div id="edit-foto-list" style="display: flex; gap: 0.5rem; overflow-x: auto; padding: 0.4rem 0; margin-top: 0.25rem;"></div>
                        <div id="edit-foto-library" style="display: none; margin-top: 0.75rem;">
                            <span style="display: block; font-size: 0.8rem; color: #374151; font-weight: 600;">O elige una foto guardada:</span>
                            <div id="edit-foto-library-list" style="display: flex; gap: 0.5rem; overflow-x: auto; padding: 0.4rem 0; margin-top: 0.25rem;"></div>
                        </div>
                        <small style="color: #6b7280; display: block; margin-top: 0.25rem;">Toca una foto para elegir la que se imprime en el documento (Max 5MB)</small>
                    </div>

                    <div class="form-group" style="margin-bottom: 1.5rem; border-top: 1px solid #eee; padding-top: 1rem;">
                        <label><strong>Documento firmado</strong></label>
                        <div id="image-preview-container" style="${delivery.imageUrl ? '' : 'display: none;'} margin-bottom: 0.5rem; text-align: center;">
                            <img id="current-image-preview" src="${safeAttribute(delivery.imageUrl || '')}" style="max-height: 100px; border-radius: 0.25rem;">
                            <div style="display: flex; justify-content: center; align-items: center; gap: 0.5rem; margin-top: 0.5rem;">
                                <span style="font-size: 0.8rem; color: #666;">Documento actual</span>
                                <button type="button" id="btn-delete-image" class="btn btn-sm btn-danger" style="padding: 0.2rem 0.5rem; font-size: 0.8rem;">
                                    🗑️ Eliminar
                                </button>
                            </div>
                        </div>
                        <input type="hidden" id="delete-image-flag" value="false">
                        <input type="file" id="edit-image" accept="image/*" style="width: 100%; padding: 0.5rem;">
                        <div id="edit-image-preview" style="display: none; margin-top: 0.5rem; text-align: center;">
                            <img id="edit-image-preview-img" src="" alt="Nuevo documento" style="max-height: 140px; max-width: 100%; border-radius: 0.25rem; border: 1px solid #e5e7eb;">
                            <div id="edit-image-preview-name" style="font-size: 0.75rem; color: #6b7280; margin-top: 0.25rem; word-break: break-all;"></div>
                        </div>
                        <div id="edit-image-library" style="display: none; margin-top: 0.75rem;">
                            <span style="display: block; font-size: 0.8rem; color: #374151; font-weight: 600;">O elige un documento guardado:</span>
                            <div id="edit-image-library-list" style="display: flex; gap: 0.5rem; overflow-x: auto; padding: 0.4rem 0; margin-top: 0.25rem;"></div>
                        </div>
                        <small style="color: #6b7280; display: block; margin-top: 0.25rem;">Subir nuevo documento para reemplazar el actual (Max 5MB)</small>
                    </div>
                    
                    <div style="display: flex; gap: 1rem; justify-content: flex-end;">
                        <button type="button" class="btn btn-secondary" onclick="Deliveries.closeAllModals()">
                            Cancelar
                        </button>
                        <button type="submit" class="btn btn-primary" id="btn-save-edit">
                            💾 Guardar Cambios
                        </button>
                    </div>
                </form>
            </div>
        `;

        document.body.appendChild(modal);

        this._editImageSelection = null;
        this.initFotoCollection('edit', {
            listId: 'edit-foto-list',
            inputId: 'edit-foto',
            libraryListId: 'edit-foto-library-list',
            libraryContainerId: 'edit-foto-library',
            excludeDeliveryId: deliveryId,
            existing: this.getDeliveryFotos(delivery),
            selectedUrl: delivery.fotoMuebleUrl || null
        });

        this.renderImageLibrary('edit-image-library-list', 'edit-image-library', deliveryId, null);
        this.bindImageLibrary('edit-image-library-list', (photo) => {
            this._editImageSelection = photo;
            document.getElementById('delete-image-flag').value = 'false';
            document.getElementById('edit-image').value = '';
            const previewContainer = document.getElementById('image-preview-container');
            if (previewContainer) previewContainer.style.display = 'none';
            this.showImagePreviewUrl(photo.imageUrl, photo.folio ? `Documento guardado · Folio ${photo.folio}` : 'Documento guardado', 'edit-image-preview-img', 'edit-image-preview', 'edit-image-preview-name');
            this.renderImageLibrary('edit-image-library-list', 'edit-image-library', deliveryId, photo.imageUrl);
        });

        // Delete image button handler
        const btnDeleteImage = document.getElementById('btn-delete-image');
        if (btnDeleteImage) {
            btnDeleteImage.onclick = () => {
                document.getElementById('image-preview-container').style.display = 'none';
                document.getElementById('delete-image-flag').value = 'true';
                document.getElementById('edit-image').value = ''; // Reset file input
                this._editImageSelection = null;
                this.hideImagePreview('edit-image-preview');
                this.renderImageLibrary('edit-image-library-list', 'edit-image-library', deliveryId, null);
            };
        }

        // Image file input change handler to reset delete flag if new image selected
        document.getElementById('edit-image').onchange = (e) => {
            document.getElementById('delete-image-flag').value = 'false';
            this._editImageSelection = null;
            const file = e.target.files && e.target.files[0];
            this.showImagePreview(file, 'edit-image-preview-img', 'edit-image-preview', 'edit-image-preview-name');
            this.renderImageLibrary('edit-image-library-list', 'edit-image-library', deliveryId, null);
            if (file) {
                const previewContainer = document.getElementById('image-preview-container');
                if (previewContainer) previewContainer.style.display = 'none';
            }
        };

        // Handle form submission
        const form = document.getElementById('edit-delivery-form');
        const submitHandler = async (e) => {
            e.preventDefault();

            const saveBtn = document.getElementById('btn-save-edit');
            saveBtn.disabled = true;
            saveBtn.textContent = 'Guardando...';

            try {
                // Parse date correctly to avoid timezone issues
                const dateInput = document.getElementById('edit-fecha').value;
                const [year, month, day] = dateInput.split('-').map(Number);
                const localDate = new Date(year, month - 1, day, 12, 0, 0);

                const updatedData = {
                    folio: document.getElementById('edit-folio').value.trim(),
                    fecha: firebase.firestore.Timestamp.fromDate(localDate),
                    cliente: document.getElementById('edit-cliente').value.trim(),
                    tienda: document.getElementById('edit-tienda').value.trim(),
                    tipoMueble: document.getElementById('edit-tipo-mueble').value.trim(),
                    accesorios: document.getElementById('edit-accesorios').value.trim(),
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                };

                if (!updatedData.folio) {
                    showToast('El folio es obligatorio.', 'error');
                    saveBtn.disabled = false;
                    saveBtn.textContent = '💾 Guardar Cambios';
                    return;
                }
                const folioDup = await firebase.firestore().collection('deliveries')
                    .where('folio', '==', updatedData.folio).limit(2).get();
                if (folioDup.docs.some(doc => doc.id !== deliveryId)) {
                    showToast('El folio ' + updatedData.folio + ' ya existe. Usa otro.', 'error');
                    saveBtn.disabled = false;
                    saveBtn.textContent = '💾 Guardar Cambios';
                    return;
                }

                const deleteImageFlag = document.getElementById('delete-image-flag').value === 'true';
                let newFotoPaths = null;
                try {
                    const resolvedFotos = await this.resolveFotoCollection('edit', updatedData.folio);
                    if (resolvedFotos) {
                        newFotoPaths = new Set(resolvedFotos.fotos.map(f => f.path).filter(Boolean));
                        if (resolvedFotos.fotos.length) {
                            updatedData.fotosMueble = resolvedFotos.fotos;
                            if (resolvedFotos.selected) {
                                updatedData.fotoMuebleUrl = resolvedFotos.selected.url;
                                updatedData.fotoMueblePath = resolvedFotos.selected.path ? resolvedFotos.selected.path : firebase.firestore.FieldValue.delete();
                            }
                        } else {
                            updatedData.fotosMueble = firebase.firestore.FieldValue.delete();
                            updatedData.fotoMuebleUrl = firebase.firestore.FieldValue.delete();
                            updatedData.fotoMueblePath = firebase.firestore.FieldValue.delete();
                        }
                    }
                } catch (fotoError) {
                    if (fotoError && fotoError.code === 'too-large') {
                        showToast(fotoError.message, 'error');
                        saveBtn.disabled = false;
                        saveBtn.textContent = '💾 Guardar Cambios';
                        return;
                    }
                    console.error('Error uploading furniture photo:', fotoError);
                    showToast('No se pudo subir la foto del mueble (se omite).', 'warning');
                }

                const imageInput = document.getElementById('edit-image');
                const imageFile = imageInput && imageInput.files && imageInput.files[0];
                if (imageFile || this._editImageSelection) {
                    try {
                        const resolved = await this.resolveImageField(imageFile, this._editImageSelection, updatedData.folio);
                        if (resolved) {
                            updatedData.imageUrl = resolved.imageUrl;
                            if (resolved.imagePath) updatedData.imagePath = resolved.imagePath;
                        }
                    } catch (docError) {
                        if (docError && docError.code === 'too-large') {
                            showToast(docError.message, 'error');
                            saveBtn.disabled = false;
                            saveBtn.textContent = '💾 Guardar Cambios';
                            return;
                        }
                        console.error('Error uploading signed document:', docError);
                        showToast('No se pudo subir el documento firmado (se omite).', 'warning');
                    }
                } else if (deleteImageFlag) {
                    updatedData.imageUrl = firebase.firestore.FieldValue.delete();
                    updatedData.imagePath = firebase.firestore.FieldValue.delete();
                    if (delivery.imagePath) {
                        try {
                            await firebase.storage().ref(delivery.imagePath).delete();
                        } catch (err) {
                            console.log('Error removing old image from storage:', err);
                        }
                    }
                }

                await firebase.firestore().collection('deliveries').doc(deliveryId).update(updatedData);

                if (newFotoPaths) {
                    const oldPaths = this.getDeliveryFotos(delivery).map(f => f.path).filter(Boolean);
                    for (const oldPath of oldPaths) {
                        if (!newFotoPaths.has(oldPath)) {
                            try { await firebase.storage().ref(oldPath).delete(); } catch (e) {}
                        }
                    }
                }
                if (updatedData.imagePath && delivery.imagePath && delivery.imagePath !== updatedData.imagePath && !deleteImageFlag) {
                    try { await firebase.storage().ref(delivery.imagePath).delete(); } catch (e) {}
                }

                showToast('✓ Entrega actualizada exitosamente', 'success');
                this.closeAllModals();

                // Reload deliveries
                await this.loadDeliveries();
            } catch (error) {
                console.error('Error updating delivery:', error);
                showToast('Error al actualizar: ' + error.message, 'error');
                saveBtn.disabled = false;
                saveBtn.textContent = '💾 Guardar Cambios';
            }
        };
        form.addEventListener('submit', submitHandler);

        // Close on background click
        const clickHandler = (e) => {
            if (e.target === modal) {
                this.closeAllModals();
            }
        };
        modal.addEventListener('click', clickHandler);
    },

    // Delete delivery
    async deleteDelivery(deliveryId) {
        // Check permissions
        if (!window.permissions?.canDelete) {
            showToast('No tienes permisos para eliminar entregas', 'error');
            return;
        }

        if (!await showConfirm('¿Eliminar entrega?', 'Esta acción no se puede deshacer. El registro se borrará permanentemente.')) return;

        // Proceed with deletion
        try {
            let delivery = this.deliveries.find(d => d.id === deliveryId);
            if (!delivery) {
                try {
                    const snap = await firebase.firestore().collection('deliveries').doc(deliveryId).get();
                    if (snap.exists) delivery = snap.data();
                } catch (e) {}
            }
            await firebase.firestore().collection('deliveries').doc(deliveryId).delete();
            if (delivery) {
                const fotoPaths = this.getDeliveryFotos(delivery).map(f => f.path).filter(Boolean);
                const allFotoPaths = new Set(fotoPaths.concat(delivery.fotoMueblePath ? [delivery.fotoMueblePath] : []));
                for (const p of allFotoPaths) {
                    try { await firebase.storage().ref(p).delete(); } catch (e) {}
                }
            }
            if (delivery && delivery.imagePath) {
                try { await firebase.storage().ref(delivery.imagePath).delete(); } catch (e) {}
            }
            showToast('Registro eliminado exitosamente', 'success');

            // Reload list
            await this.loadDeliveries();
        } catch (error) {
            console.error('Error deleting delivery:', error);
            showToast('Error al eliminar entrega', 'error');
        }
    },

    // Print delivery
    async printDelivery(deliveryId) {
        const delivery = this.deliveries.find(d => d.id === deliveryId);
        if (!delivery) return;

        const printArea = document.getElementById('print-area');
        if (!printArea) {
            console.error('Print area not found');
            return;
        }

        // Always reload settings to ensure fresh logos
        if (window.Settings && window.Settings.loadSettings) {
            await window.Settings.loadSettings();
        }

        const settings = window.Settings?.settings || {};
        const companyName = settings.companyName || 'DALSE';
        const mainLogo = sanitizeHTML(settings.logo1 || '').replace(/"/g, '&quot;');
        const secondaryLogo = sanitizeHTML(settings.logo2 || '').replace(/"/g, '&quot;');
        const printFoto = this.getFotoForPrint(delivery);
        const printFotoSafeUrl = sanitizeUrl(printFoto.url) || '';
        const deliveryImageRaw = printFotoSafeUrl ? await this.imageForPrint(printFotoSafeUrl, printFoto.path) : '';
        const deliveryImage = deliveryImageRaw ? deliveryImageRaw.replace(/&/g, '&amp;').replace(/"/g, '&quot;') : '';

        const renderPrintDoc = (fotoMaxHeight) => `
            <div style="font-family: Arial, sans-serif; padding: 20px; max-width: 800px; margin: 0 auto; color: #172b4d; background: #fff; line-height: 1.4; overflow-wrap: anywhere;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 16px; border-top: 4px solid #173b63; border-bottom: 1px solid #cbd5e1; padding: 10px 4px; margin-bottom: 12px; break-inside: avoid;">
                    <div style="display: flex; align-items: center; gap: 14px; min-width: 0;">
                        ${mainLogo
                ? `<img src="${mainLogo}" alt="Logo DALSE" style="height: 46px; max-width: 150px; object-fit: contain;">`
                : `<span style="font-size: 22px; letter-spacing: 2px; font-weight: bold; color: #173b63;">DALSE</span>`}
                        ${secondaryLogo
                ? `<img src="${secondaryLogo}" alt="Logo INCEDE" style="height: 46px; max-width: 150px; object-fit: contain;">`
                : (companyName.trim().toUpperCase() !== 'DALSE'
                    ? `<span style="font-size: 14px; font-weight: bold; color: #334155;">${sanitizeHTML(companyName)}</span>`
                    : '')}
                    </div>
                    <div style="text-align: right; flex: 0 0 auto;">
                        <h2 style="margin: 0; font-size: 14px; letter-spacing: 0.5px; color: #173b63; line-height: 1.15;">REGISTRO DE ENTREGA</h2>
                        <p style="margin: 2px 0 0; font-size: 9.5px; color: #526174; line-height: 1.25;">Control de entrega y recepción de accesorios y muebles</p>
                        <p style="margin: 5px 0 0; font-size: 11px; color: #334155; line-height: 1.2;"><span style="font-weight: 800; color: #173b63;">Folio: ${sanitizeHTML(delivery.folio || delivery.id.substring(0, 8).toUpperCase())}</span><span style="color: #94a3b8; margin: 0 6px;">|</span>Fecha: ${delivery.fecha ? formatDate(delivery.fecha) : 'N/A'}</p>
                    </div>
                </div>

                <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 14px; break-inside: avoid;">
                    <div style="padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; min-width: 0;">
                        <strong style="display: block; margin-bottom: 2px; color: #64748b; font-size: 8.5px; letter-spacing: 0.6px; text-transform: uppercase;">Cliente</strong>
                        <span style="display: block; font-size: 0.82rem; font-weight: 700; color: #172b4d; line-height: 1.25; overflow-wrap: anywhere;">${sanitizeHTML(delivery.cliente)}</span>
                    </div>
                    <div style="padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; min-width: 0;">
                        <strong style="display: block; margin-bottom: 2px; color: #64748b; font-size: 8.5px; letter-spacing: 0.6px; text-transform: uppercase;">Tienda</strong>
                        <span style="display: block; font-size: 0.82rem; font-weight: 700; color: #172b4d; line-height: 1.25; overflow-wrap: anywhere;">${sanitizeHTML(delivery.tienda)}</span>
                    </div>
                    <div style="padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; min-width: 0;">
                        <strong style="display: block; margin-bottom: 2px; color: #64748b; font-size: 8.5px; letter-spacing: 0.6px; text-transform: uppercase;">Tipo de Mueble</strong>
                        <span style="display: block; font-size: 0.82rem; font-weight: 700; color: #172b4d; line-height: 1.25; overflow-wrap: anywhere;">${sanitizeHTML(delivery.tipoMueble)}</span>
                    </div>
                </div>
                
                ${deliveryImage ? `
                <div style="margin-bottom: 20px; break-inside: avoid;">
                    <h2 style="font-size: 13px; border-bottom: 1px solid #cbd5e1; padding-bottom: 8px; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 1px; color: #173b63;">Foto del mueble</h2>
                    <div style="text-align: center; background: #f9f9f9; border: 1px solid #eee; border-radius: 8px; padding: 10px; height: ${fotoMaxHeight}px; box-sizing: border-box; display: flex; align-items: center; justify-content: center;">
                        <img src="${deliveryImage}" alt="Foto del mueble" style="display: block; width: auto; height: auto; max-width: 100%; max-height: ${Math.max(40, fotoMaxHeight - 20)}px; object-fit: contain; border-radius: 4px;">
                    </div>
                </div>` : ''}

                <div style="margin-bottom: 25px;">
                    <h2 style="font-size: 13px; border-bottom: 1px solid #cbd5e1; padding-bottom: 8px; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 1px; color: #173b63;">Accesorios incluidos</h2>
                    <div style="background: #f9f9f9; padding: 15px; border-radius: 8px; min-height: 80px; border: 1px solid #eee; white-space: pre-wrap; font-family: inherit; line-height: 1.5; break-inside: auto; page-break-inside: auto;">${sanitizeHTML(delivery.accesorios)}</div>
                </div>
                
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 30px; break-inside: avoid;">
                    <div style="text-align: center;">
                        <div style="height: 70px;"></div>
                        <div style="border-top: 1.5px solid #000; padding-top: 8px;">
                            <strong style="display: block; font-size: 0.85rem;">Firma y Sello del Cliente</strong>
                        </div>
                    </div>
                    <div style="text-align: center;">
                        <div style="height: 70px;"></div>
                        <div style="border-top: 1.5px solid #000; padding-top: 8px;">
                            <strong style="display: block; font-size: 0.85rem;">Firma del Entregador</strong>
                        </div>
                    </div>
                    <div style="text-align: center;">
                        <div style="height: 70px;"></div>
                        <div style="border-top: 1.5px solid #000; padding-top: 8px;">
                            <strong style="display: block; font-size: 0.85rem;">Fecha</strong>
                        </div>
                    </div>
                </div>
                
                <div style="margin-top: 32px; text-align: center; color: #64748b; font-size: 10px; border-top: 1px solid #cbd5e1; padding-top: 12px;">
                    <strong style="color: #173b63; letter-spacing: 1px;">DALSE</strong> · Registro de entrega de muebles<br>
                    Documento generado el: ${new Date().toLocaleString('es-MX')}
                </div>
            </div>
        `;

        let fotoMaxHeight = 220;
        let printHtml = renderPrintDoc(fotoMaxHeight);
        if (deliveryImage) {
            const measureBox = document.createElement('div');
            measureBox.style.cssText = 'position: fixed; left: -10000px; top: 0; width: 7.5in; background: #ffffff;';
            measureBox.innerHTML = printHtml;
            document.body.appendChild(measureBox);
            try {
                for (let i = 0; i < 6; i++) {
                    const rootEl = measureBox.firstElementChild;
                    const height = rootEl ? rootEl.offsetHeight : 0;
                    if (height <= 950) break;
                    const next = Math.max(70, fotoMaxHeight - (height - 950));
                    if (next === fotoMaxHeight) break;
                    fotoMaxHeight = next;
                    printHtml = renderPrintDoc(fotoMaxHeight);
                    measureBox.innerHTML = printHtml;
                }
            } finally {
                measureBox.remove();
            }
        }
        printArea.innerHTML = printHtml;

        await this.waitForImages(printArea);

        this.closeAllModals();
        // Create preview modal
        const previewModal = document.createElement('div');
        this.activeModals.push(previewModal);
        previewModal.id = 'print-preview-modal';
        previewModal.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0, 0, 0, 0.7);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 10002;
            padding: 1rem;
        `;

        previewModal.innerHTML = `
            <div style="background: white; border-radius: 1rem; max-width: 900px; width: 100%; max-height: 95vh; display: flex; flex-direction: column; position: relative;">
                <button id="close-print-preview" style="
                    position: absolute;
                    top: 10px;
                    right: 10px;
                    background: #ef4444;
                    color: white;
                    border: none;
                    border-radius: 50%;
                    width: 36px;
                    height: 36px;
                    font-size: 1.2rem;
                    cursor: pointer;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    z-index: 10;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.2);
                ">✕</button>
                
                <div style="padding: 1rem 2rem; border-bottom: 1px solid #eee; display: flex; justify-content: space-between; align-items: center;">
                    <h3 style="margin: 0;">📄 Vista Previa de Impresión</h3>
                    <div style="display: flex; gap: 0.5rem; margin-right: 50px;">
                        <button id="btn-download-pdf" class="btn btn-accent">
                            📥 Descargar PDF
                        </button>
                        <button id="btn-do-print" class="btn btn-primary">
                            🖨️ Imprimir
                        </button>
                    </div>
                </div>
                
                <div style="flex: 1; overflow-y: auto; overflow-x: auto; padding: 1.5rem; background: #e5e5e5;">
                    <div style="
                        background: white; 
                        box-shadow: 0 4px 20px rgba(0,0,0,0.15); 
                        margin: 0 auto;
                        width: 8.5in;
                        min-height: 11in;
                        padding: 0.5in;
                        box-sizing: border-box;
                    ">
                        ${printArea.innerHTML}
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(previewModal);

        // Close button handler
        document.getElementById('close-print-preview').onclick = () => {
            this.closeAllModals();
            printArea.innerHTML = '';
        };

        // Print button handler
        document.getElementById('btn-do-print').onclick = () => {
            previewModal.style.display = 'none';
            window.print();
            setTimeout(() => {
                this.closeAllModals();
                printArea.innerHTML = '';
            }, 500);
        };

        // PDF download handler
        document.getElementById('btn-download-pdf').onclick = async () => {
            try { await ensureLib('html2pdf'); } catch (e) { showToast('PDF no disponible (sin conexión al CDN)', 'error'); return; }
            const pdfBtn = document.getElementById('btn-download-pdf');
            const originalText = pdfBtn.innerHTML;
            pdfBtn.innerHTML = '⏳ Generando...';
            pdfBtn.disabled = true;
            let pdfWrapper = null;

            try {
                pdfWrapper = document.createElement('div');
                pdfWrapper.style.cssText = 'position: fixed; left: -10000px; top: 0;';

                const pdfSource = document.createElement('div');
                pdfSource.style.cssText = 'width: 7.5in; background: #ffffff;';
                pdfSource.innerHTML = printArea.innerHTML;
                pdfWrapper.appendChild(pdfSource);
                document.body.appendChild(pdfWrapper);

                await this.waitForImages(pdfSource);

                const folio = delivery.folio || delivery.id.substring(0, 8).toUpperCase();

                const opt = {
                    margin: [0.5, 0.5, 0.5, 0.5],
                    filename: `Entrega_${folio}.pdf`,
                    image: { type: 'jpeg', quality: 0.98 },
                    html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
                    jsPDF: { unit: 'in', format: 'letter', orientation: 'portrait' },
                    pagebreak: { mode: ['css', 'legacy'] }
                };

                await html2pdf().set(opt).from(pdfSource).save();
                showToast('PDF descargado exitosamente', 'success');
            } catch (error) {
                console.error('Error generating PDF:', error);
                showToast('Error al generar PDF', 'error');
            } finally {
                if (pdfWrapper) pdfWrapper.remove();
                pdfBtn.innerHTML = originalText;
                pdfBtn.disabled = false;
            }
        };

        // Close on background click
        const clickHandler = (e) => {
            if (e.target === previewModal) {
                this.closeAllModals();
                printArea.innerHTML = '';
            }
        };
        previewModal.addEventListener('click', clickHandler);
    },

    // ============= MOBILE RENDER =============
    async renderMobile() {
        const contentArea = document.getElementById('content-area');
        this.isMobile = true;

        contentArea.innerHTML = `
            <div style="padding: 0 0 8px 0;">
                <h1 style="font-size:1.35rem;font-weight:800;margin-bottom:2px;">📋 Entregas</h1>
                <p style="font-size:0.78rem;color:#8e8e93;">Registro de entregas de muebles</p>
            </div>
            <div class="m-actions-bar">
                <button class="btn btn-primary" id="md-btn-add" style="border-radius:20px;">➕ Nueva Entrega</button>
                <button class="btn" id="md-btn-refresh" style="border-radius:20px;">🔄 Actualizar</button>
            </div>
            <div class="m-data-list" id="md-data-list">
                <div style="text-align:center;padding:40px;color:#8e8e93;">Cargando entregas...</div>
            </div>
        `;

        await this.loadDeliveries();

        document.getElementById('md-btn-add').addEventListener('click', () => this.showMobileForm());
        document.getElementById('md-btn-refresh').addEventListener('click', () => this.loadDeliveries());
    },

    renderMobileCards() {
        const list = document.getElementById('md-data-list');
        if (!list) return;

        const canEdit = window.permissions?.canEdit;
        const canDelete = window.permissions?.canDelete;

        if (!this.deliveries || this.deliveries.length === 0) {
            list.innerHTML = '<div class="m-empty"><div class="m-empty-icon">📭</div><div class="m-empty-title">Sin entregas</div><div class="m-empty-text">No hay registros aún.</div></div>';
            return;
        }

        list.innerHTML = this.deliveries.map(d => {
            const folio = d.folio || d.id.substring(0,8).toUpperCase();
            const actions = [
                { icon: '👁️', onclick: `onclick="Deliveries.showMobileView('${d.id}')"`, title: 'Ver' }
            ];
            if (canEdit) actions.push({ icon: '✏️', onclick: `onclick="Deliveries.showMobileForm('${d.id}')"`, title: 'Editar' });
            if (canDelete) actions.push({ icon: '🗑️', onclick: `onclick="Deliveries.deleteDelivery('${d.id}')"`, title: 'Eliminar', class: 'delete' });

            return SharedComponents.renderMobileCard({
                title: `#${sanitizeHTML(folio)}`,
                badge: sanitizeHTML(d.tipoMueble || 'Mueble'),
                badgeType: 'primary',
                onclick: `Deliveries.showMobileView('${d.id}')`,
                rows: [
                    { label: 'Cliente', value: sanitizeHTML(d.cliente || '-') },
                    { label: 'Tienda', value: sanitizeHTML(d.tienda || '-') },
                    { label: 'Fecha', value: d.fecha ? formatDate(d.fecha) : '-' }
                ],
                actions: actions
            });
        }).join('');
    },

    showMobileView(id) {
        const d = this.deliveries.find(x => x.id === id);
        if (!d) return;
        this.closeAllModals();
        const sheet = document.createElement('div');
        this.activeModals.push(sheet);
        const folio = sanitizeHTML(d.folio || d.id.substring(0,8).toUpperCase());
        const fotoUrlMdf = d.fotoMuebleUrl || ((this.getDeliveryFotos(d)[0] || {}).url) || '';
        const imageHtml = (fotoUrlMdf
            ? '<div><span style="font-size:0.65rem;text-transform:uppercase;color:#8e8e93;font-weight:600;">Foto del mueble</span><img src="' + sanitizeHTML(fotoUrlMdf).replace(/"/g, '&quot;') + '" alt="Foto del mueble" style="width:100%;max-height:260px;object-fit:contain;border-radius:10px;margin-top:6px;background:#f8fafc;cursor:pointer;" onclick="Deliveries.viewImage(\'' + d.id + '\', \'fotoMuebleUrl\')"></div>'
            : '') + (d.imageUrl
            ? '<div><span style="font-size:0.65rem;text-transform:uppercase;color:#8e8e93;font-weight:600;">Documento firmado</span><img src="' + sanitizeHTML(d.imageUrl).replace(/"/g, '&quot;') + '" alt="Documento firmado" style="width:100%;max-height:260px;object-fit:contain;border-radius:10px;margin-top:6px;background:#f8fafc;cursor:pointer;" onclick="Deliveries.viewImage(\'' + d.id + '\')"></div>'
            : '');
        sheet.innerHTML = '<div class="m-sheet-backdrop show" onclick="Deliveries.closeAllModals()"></div><div class="m-bottom-sheet show"><div class="m-sheet-handle"></div><div class="m-sheet-header"><span class="m-sheet-title">#' + folio + '</span><button class="m-sheet-close" onclick="Deliveries.closeAllModals()">✕</button></div><div class="m-sheet-body"><div style="display:flex;flex-direction:column;gap:12px;"><div><span style="font-size:0.65rem;text-transform:uppercase;color:#8e8e93;font-weight:600;">Cliente</span><div style="font-weight:500;">' + sanitizeHTML(d.cliente || '-') + '</div></div><div><span style="font-size:0.65rem;text-transform:uppercase;color:#8e8e93;font-weight:600;">Tienda</span><div style="font-weight:500;">' + sanitizeHTML(d.tienda || '-') + '</div></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;"><div><span style="font-size:0.65rem;text-transform:uppercase;color:#8e8e93;font-weight:600;">Fecha</span><div style="font-weight:500;">' + (d.fecha ? formatDate(d.fecha) : '-') + '</div></div><div><span style="font-size:0.65rem;text-transform:uppercase;color:#8e8e93;font-weight:600;">Mueble</span><div style="font-weight:500;">' + sanitizeHTML(d.tipoMueble || '-') + '</div></div></div>' + (d.accesorios ? '<div><span style="font-size:0.65rem;text-transform:uppercase;color:#8e8e93;font-weight:600;">Accesorios</span><div style="font-weight:500;">' + sanitizeHTML(d.accesorios) + '</div></div>' : '') + imageHtml + '</div></div><div class="m-sheet-footer">' + (window.permissions?.canEdit ? '<button class="m-card-action" onclick="Deliveries.closeAllModals();Deliveries.showMobileForm(\'' + d.id + '\')">✏️ Editar</button>' : '') + ' 🖨️ <button class="m-card-action" onclick="Deliveries.printDelivery(\'' + d.id + '\')">Imprimir</button>' + (window.permissions?.canDelete ? '<button class="m-card-action delete" onclick="Deliveries.closeAllModals();Deliveries.deleteDelivery(\'' + d.id + '\')">🗑️ Eliminar</button>' : '') + '</div></div>';
        document.body.appendChild(sheet);
    },

    showMobileForm(id) {
        const d = id ? this.deliveries.find(x => x.id === id) : null;
        const isEdit = !!d;
        this.closeAllModals();
        const sheet = document.createElement('div');
        this.activeModals.push(sheet);
        sheet.innerHTML = '<div class="m-sheet-backdrop show" id="mdf-backdrop"></div><div class="m-bottom-sheet show" id="mdf-sheet"><div class="m-sheet-handle"></div><div class="m-sheet-header"><span class="m-sheet-title">' + (isEdit ? 'Editar Entrega' : 'Nueva Entrega') + '</span><button class="m-sheet-close" onclick="Deliveries.closeAllModals()">✕</button></div><div class="m-sheet-body"><div class="m-form-group"><label>Cliente</label><input type="text" id="mdf-cliente" value="' + sanitizeHTML(d?.cliente || '') + '"></div><div class="m-form-row"><div class="m-form-group"><label>Tienda</label><input type="text" id="mdf-tienda" value="' + sanitizeHTML(d?.tienda || '') + '"></div><div class="m-form-group"><label>Fecha</label><input type="date" id="mdf-fecha" value="' + (d?.fecha ? (typeof d.fecha === 'string' ? d.fecha.split('T')[0] : typeof d.fecha.toDate === 'function' ? formatDateForInput(d.fecha.toDate()) : String(d.fecha).split('T')[0]) : formatDateForInput(new Date())) + '"></div></div><div class="m-form-group"><label>Tipo de Mueble</label><select id="mdf-tipoMueble"><option>Sala</option><option>Comedor</option><option>Recámara</option><option>Colchón</option><option>Estufa</option><option>Refrigerador</option><option>Lavadora</option><option>Otro</option></select></div><div class="m-form-group"><label>Accesorios</label><textarea id="mdf-accesorios" rows="2">' + sanitizeHTML(d?.accesorios || '') + '</textarea></div><div class="m-form-group"><label>Fotos del mueble</label><input type="file" id="mdf-foto" accept="image/*" multiple style="width:100%;padding:4px 0;"><div id="mdf-foto-list" style="display:flex;gap:8px;overflow-x:auto;padding:6px 0;"></div><div id="mdf-foto-library" style="display:none;margin-top:8px;"><span style="display:block;font-size:0.7rem;color:#8e8e93;font-weight:600;text-transform:uppercase;">O elige una foto guardada</span><div id="mdf-foto-library-list" style="display:flex;gap:8px;overflow-x:auto;padding:6px 0;"></div></div></div><div class="m-form-group"><label>Documento firmado</label><input type="file" id="mdf-image" accept="image/*" style="width:100%;padding:4px 0;"><div id="mdf-image-preview" style="display:none;margin-top:8px;text-align:center;"><img id="mdf-image-preview-img" src="" alt="Vista previa" style="max-height:150px;max-width:100%;border-radius:8px;border:1px solid #e5e7eb;"><div id="mdf-image-preview-name" style="font-size:0.72rem;color:#6b7280;margin-top:4px;word-break:break-all;"></div></div><div id="mdf-image-library" style="display:none;margin-top:8px;"><span style="display:block;font-size:0.7rem;color:#8e8e93;font-weight:600;text-transform:uppercase;">O elige un documento guardado</span><div id="mdf-image-library-list" style="display:flex;gap:8px;overflow-x:auto;padding:6px 0;"></div></div></div></div><div class="m-sheet-footer"><button class="btn" onclick="Deliveries.closeAllModals()">Cancelar</button><button class="btn btn-primary" id="mdf-submit">' + (isEdit ? 'Guardar' : 'Crear') + '</button></div></div>';
        document.body.appendChild(sheet);

        this._mobileImageSelection = null;
        this.initFotoCollection('mobile', {
            listId: 'mdf-foto-list',
            inputId: 'mdf-foto',
            libraryListId: 'mdf-foto-library-list',
            libraryContainerId: 'mdf-foto-library',
            excludeDeliveryId: isEdit ? id : null,
            existing: isEdit ? this.getDeliveryFotos(d) : [],
            selectedUrl: isEdit ? (d?.fotoMuebleUrl || null) : null
        });
        this.renderImageLibrary('mdf-image-library-list', 'mdf-image-library', isEdit ? id : null, null);
        this.bindImageLibrary('mdf-image-library-list', (photo) => {
            this._mobileImageSelection = photo;
            const input = document.getElementById('mdf-image');
            if (input) input.value = '';
            this.showImagePreviewUrl(photo.imageUrl, photo.folio ? 'Documento guardado · Folio ' + photo.folio : 'Documento guardado', 'mdf-image-preview-img', 'mdf-image-preview', 'mdf-image-preview-name');
            this.renderImageLibrary('mdf-image-library-list', 'mdf-image-library', isEdit ? id : null, photo.imageUrl);
        });
        const mdfImageInput = document.getElementById('mdf-image');
        if (mdfImageInput) {
            mdfImageInput.addEventListener('change', () => {
                this._mobileImageSelection = null;
                const file = mdfImageInput.files && mdfImageInput.files[0];
                this.showImagePreview(file, 'mdf-image-preview-img', 'mdf-image-preview', 'mdf-image-preview-name');
                this.renderImageLibrary('mdf-image-library-list', 'mdf-image-library', isEdit ? id : null, null);
            });
        }
        if (isEdit && d?.imageUrl) {
            this.showImagePreviewUrl(d.imageUrl, 'Documento actual', 'mdf-image-preview-img', 'mdf-image-preview', 'mdf-image-preview-name');
        }

        var tipoSelect = document.getElementById('mdf-tipoMueble');
        if (isEdit && d?.tipoMueble && tipoSelect) {
            if (!Array.from(tipoSelect.options).some(function (o) { return o.value === d.tipoMueble; })) {
                tipoSelect.appendChild(new Option(d.tipoMueble, d.tipoMueble));
            }
            tipoSelect.value = d.tipoMueble;
        }

        document.getElementById('mdf-submit').addEventListener('click', async () => {
            const btn = document.getElementById('mdf-submit');
            btn.disabled = true; btn.textContent = 'Guardando...';
            // Parse date like desktop flow: noon local time avoids UTC-6 day-shift
            const mdfDateStr = document.getElementById('mdf-fecha').value;
            const [mdfYear, mdfMonth, mdfDay] = mdfDateStr.split('-').map(Number);
            const mdfLocalDate = new Date(mdfYear, mdfMonth - 1, mdfDay, 12, 0, 0);

            const data = {
                cliente: document.getElementById('mdf-cliente').value,
                tienda: document.getElementById('mdf-tienda').value,
                fecha: firebase.firestore.Timestamp.fromDate(mdfLocalDate),
                tipoMueble: document.getElementById('mdf-tipoMueble').value,
                accesorios: document.getElementById('mdf-accesorios').value,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            };
            try {
                const db = firebase.firestore();
                let folioRef = isEdit ? (d?.folio || '') : '';
                if (!isEdit) {
                    data.folio = await this.generateFolio();
                    folioRef = data.folio;
                }
                let imageChanged = false;
                let newFotoPaths = null;
                try {
                    const resolvedFotos = await this.resolveFotoCollection('mobile', folioRef);
                    if (resolvedFotos) {
                        newFotoPaths = new Set(resolvedFotos.fotos.map(f => f.path).filter(Boolean));
                        if (resolvedFotos.fotos.length) {
                            data.fotosMueble = resolvedFotos.fotos;
                            if (resolvedFotos.selected) {
                                data.fotoMuebleUrl = resolvedFotos.selected.url;
                                data.fotoMueblePath = resolvedFotos.selected.path ? resolvedFotos.selected.path : firebase.firestore.FieldValue.delete();
                            }
                        } else if (isEdit) {
                            data.fotosMueble = firebase.firestore.FieldValue.delete();
                            data.fotoMuebleUrl = firebase.firestore.FieldValue.delete();
                            data.fotoMueblePath = firebase.firestore.FieldValue.delete();
                        }
                    }
                } catch (fotoErr) {
                    if (fotoErr && fotoErr.code === 'too-large') {
                        showToast(fotoErr.message, 'error');
                        btn.disabled = false;
                        btn.textContent = isEdit ? 'Guardar' : 'Crear';
                        return;
                    }
                    console.error('Error uploading furniture photo:', fotoErr);
                    showToast('No se pudo subir la foto del mueble. Se guardará sin foto.', 'warning');
                }
                const mdfFileInput = document.getElementById('mdf-image');
                const mdfFile = mdfFileInput && mdfFileInput.files && mdfFileInput.files[0];
                try {
                    if (mdfFile) {
                        const uploaded = await this.uploadImageFile(mdfFile, folioRef);
                        data.imageUrl = uploaded.imageUrl;
                        data.imagePath = uploaded.imagePath;
                        imageChanged = true;
                    } else if (this._mobileImageSelection) {
                        const reused = await this.prepareReusedImage(this._mobileImageSelection, folioRef);
                        if (reused) {
                            data.imageUrl = reused.imageUrl;
                            if (reused.imagePath) data.imagePath = reused.imagePath;
                            imageChanged = true;
                        }
                    }
                } catch (imgErr) {
                    if (imgErr && imgErr.code === 'too-large') {
                        showToast(imgErr.message, 'error');
                        btn.disabled = false;
                        btn.textContent = isEdit ? 'Guardar' : 'Crear';
                        return;
                    }
                    console.error('Error uploading signed document:', imgErr);
                    showToast('No se pudo subir el documento firmado. Se guardará sin él.', 'warning');
                }
                if (isEdit) {
                    await db.collection('deliveries').doc(id).update(data);
                    if (newFotoPaths) {
                        const oldPaths = this.getDeliveryFotos(d).map(f => f.path).filter(Boolean);
                        for (const oldPath of oldPaths) {
                            if (!newFotoPaths.has(oldPath)) {
                                try { await firebase.storage().ref(oldPath).delete(); } catch (e) {}
                            }
                        }
                    }
                    if (imageChanged && d?.imagePath && d.imagePath !== data.imagePath) {
                        try { await firebase.storage().ref(d.imagePath).delete(); } catch (e) {}
                    }
                } else {
                    data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
                    data.createdBy = firebase.auth().currentUser?.uid || '';
                    data.createdByName = window.currentUserData?.displayName || 'Usuario';
                    await db.collection('deliveries').add(data);
                }
                showToast(isEdit ? 'Actualizado' : 'Creado', 'success');
                document.getElementById('mdf-sheet').remove();
                document.getElementById('mdf-backdrop').remove();
                await this.loadDeliveries();
            } catch (err) {
                showToast('Error: ' + err.message, 'error');
                btn.disabled = false;
                btn.textContent = isEdit ? 'Guardar' : 'Crear';
            }
        });
    }
};

// Make Deliveries available globally
window.Deliveries = Deliveries;

if (window.ModuleRegistry) {
    ModuleRegistry.register({
        key: 'deliveries',
        label: 'Entrega de Muebles',
        render: () => Deliveries.render(),
        cleanup: () => {
            Deliveries.closeAllModals();
            Deliveries.deliveries = [];
            const printArea = document.getElementById('print-area');
            if (printArea) printArea.innerHTML = '';
        }
    });
}
