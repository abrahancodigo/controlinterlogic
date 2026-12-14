// ===================================
// Main Application
// ===================================

const App = {
    currentModule: null,

    init() {
        console.log('📱 Initializing App module...');
        if (!this._listenersBound) {
            this.setupNavigation();
            this.setupSidebarToggle();
            this.setupMobileNav();
            this._listenersBound = true;
        }
        this.currentModule = null;
        AccessControl.syncNavigation();
        const firstModule = AccessControl.modules.find(item => AccessControl.canView(item.key));
        if (firstModule) this.loadModule(firstModule.key);
        else document.getElementById('content-area').innerHTML = '<div class="card"><p>No tienes módulos habilitados. Contacta al administrador.</p></div>';
    },

    setupNavigation() {
        const navItems = document.querySelectorAll('.nav-item');
        navItems.forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const module = item.dataset.module;
                if (module) {
                    this.loadModule(module);
                    if (window.innerWidth <= 768) {
                        document.getElementById('sidebar').classList.remove('open');
                    }
                }
            });
        });
    },

    setupSidebarToggle() {
        const toggleBtn = document.getElementById('sidebar-toggle');
        const mobileToggleBtn = document.getElementById('mobile-toggle');
        const floatingToggleBtn = document.getElementById('floating-toggle');
        const sidebar = document.getElementById('sidebar');
        const overlay = document.getElementById('sidebar-overlay');
        const mainContent = document.querySelector('.main-content');

        const toggleSidebar = () => {
            const isMobile = window.innerWidth <= 768;
            if (isMobile) {
                const isOpen = sidebar.classList.toggle('open');
                if (overlay) {
                    if (isOpen) overlay.classList.add('show');
                    else overlay.classList.remove('show');
                }
            } else {
                const isCollapsed = sidebar.classList.toggle('collapsed');
                if (mainContent) {
                    if (isCollapsed) mainContent.classList.add('expanded');
                    else mainContent.classList.remove('expanded');
                }
                if (floatingToggleBtn) {
                    if (isCollapsed) floatingToggleBtn.classList.add('show');
                    else floatingToggleBtn.classList.remove('show');
                }
            }
        };
        const closeSidebar = () => {
            if (sidebar) sidebar.classList.remove('open');
            if (overlay) overlay.classList.remove('show');
        };
        if (toggleBtn) toggleBtn.addEventListener('click', toggleSidebar);
        if (mobileToggleBtn) mobileToggleBtn.addEventListener('click', toggleSidebar);
        if (floatingToggleBtn) floatingToggleBtn.addEventListener('click', toggleSidebar);
        if (overlay) overlay.addEventListener('click', closeSidebar);
        document.addEventListener('click', (e) => {
            if (window.innerWidth <= 768) {
                if (sidebar && sidebar.classList.contains('open') &&
                    !sidebar.contains(e.target) &&
                    !toggleBtn?.contains(e.target) &&
                    !mobileToggleBtn?.contains(e.target)) {
                    closeSidebar();
                }
            }
        });
    },

    // ---------- Mobile Bottom Navigation ----------
    setupMobileNav() {
        const bnItems = document.querySelectorAll('.bn-item[data-module]');
        const moreBtn = document.getElementById('bn-more-btn');
        const moreMenu = document.getElementById('more-menu');
        const moreOverlay = document.getElementById('more-overlay');
        const moreClose = document.getElementById('more-menu-close');
        const moreList = document.getElementById('more-menu-list');
        const profileBtn = document.getElementById('mobile-profile-btn');
        const closeMore = () => this.setMoreMenu(false);

        // Bottom nav clicks
        bnItems.forEach(item => {
            item.addEventListener('click', () => {
                const module = item.dataset.module;
                this.loadModule(module);
                closeMore();
                // Reset more button active state
                if (moreBtn) moreBtn.classList.remove('active');
            });
        });

        // More menu toggle
        if (moreBtn) {
            moreBtn.addEventListener('click', () => {
                this.populateMoreMenu();
                this.setMoreMenu(!moreMenu?.classList.contains('show'));
            });
        }
        if (profileBtn) profileBtn.addEventListener('click', () => {
            this.populateMoreMenu();
            this.setMoreMenu(!moreMenu?.classList.contains('show'));
        });

        // Close more menu
        if (moreClose) {
            moreClose.addEventListener('click', () => {
                closeMore();
            });
        }
        if (moreOverlay) {
            moreOverlay.addEventListener('click', () => {
                closeMore();
            });
        }

        // Handle more menu items
        if (moreList) {
            moreList.addEventListener('click', (e) => {
                if (e.target.closest('[data-mobile-logout]')) {
                    closeMore();
                    document.getElementById('logout-btn')?.click();
                    return;
                }
                const item = e.target.closest('.more-item');
                if (item) {
                    const module = item.dataset.module;
                    this.loadModule(module);
                    closeMore();
                }
            });
        }
        document.addEventListener('keydown', (e) => {
            if (!moreMenu?.classList.contains('show')) return;
            if (e.key === 'Escape') { closeMore(); return; }
            if (e.key !== 'Tab') return;
            const items = [...moreMenu.querySelectorAll('button:not(:disabled)')];
            const first = items[0], last = items[items.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
        });
    },

    setMoreMenu(open) {
        const menu = document.getElementById('more-menu');
        menu?.classList.toggle('show', open);
        document.getElementById('more-overlay')?.classList.toggle('show', open);
        document.body.classList.toggle('mobile-menu-open', open);
        ['bn-more-btn', 'mobile-profile-btn'].forEach(id => document.getElementById(id)?.setAttribute('aria-expanded', String(open)));
        if (open) { this._moreTrigger = document.activeElement; menu?.focus(); }
        else this._moreTrigger?.focus();
    },

    populateMoreMenu() {
        const list = document.getElementById('more-menu-list');
        if (!list) return;
        list.replaceChildren();
        const profile = document.createElement('div');
        profile.className = 'mobile-account';
        const name = document.createElement('strong');
        name.textContent = document.getElementById('user-name')?.textContent || 'Mi cuenta';
        const role = document.createElement('span');
        role.textContent = document.getElementById('user-role')?.textContent || '';
        profile.append(name, role);
        list.appendChild(profile);

        // Los módulos ya presentes en la barra inferior no se repiten en "Más"
        const bottomModules = [...document.querySelectorAll('.bn-item[data-module]')].map(item => item.dataset.module);

        // Construye "Más" a partir de los ítems del sidebar, así móvil muestra
        // exactamente las mismas opciones que la versión PC (mobile-first).
        const navItems = document.querySelectorAll('.nav-item[data-module]');
        navItems.forEach(item => {
            const module = item.dataset.module;
            if (bottomModules.includes(module)) return;
            if (!AccessControl.canView(module)) return;

            const icon = item.querySelector('.nav-icon');
            const label = item.querySelector('.nav-text');
            const div = document.createElement('button');
            div.className = 'more-item';
            div.dataset.module = module;
            div.innerHTML = `<span class="more-item-icon">${icon ? icon.innerHTML : ''}</span><span class="more-item-label"></span>`;
            div.querySelector('.more-item-label').textContent = label ? label.textContent : module;
            list.appendChild(div);
        });
        const logout = document.createElement('button');
        logout.className = 'mobile-logout';
        logout.dataset.mobileLogout = '';
        logout.textContent = 'Cerrar sesión';
        list.appendChild(logout);
    },

    updateBottomNavActive(moduleName) {
        document.querySelectorAll('.bn-item').forEach(btn => {
            btn.classList.remove('active');
        });
        // Also remove "Más" active state
        const moreBtn = document.getElementById('bn-more-btn');
        if (moreBtn) moreBtn.classList.remove('active');
        
        // Map module to bottom nav item
        const bnItem = document.querySelector(`.bn-item[data-module="${moduleName}"]`);
        if (bnItem) {
            bnItem.classList.add('active');
        } else {
            // Highlight "Más" for other modules
            if (moreBtn) moreBtn.classList.add('active');
        }
        // Also update sidebar nav
        document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));
        const sidebarItem = document.querySelector(`.nav-item[data-module="${moduleName}"]`);
        if (sidebarItem) sidebarItem.classList.add('active');
        document.querySelectorAll('.bn-item').forEach(btn => {
            if (btn.classList.contains('active')) btn.setAttribute('aria-current', 'page');
            else btn.removeAttribute('aria-current');
        });
        const title = document.getElementById('mobile-section-title');
        if (title) title.textContent = moduleName === 'dashboard' ? 'Inicio' : moduleName === 'interlogic' ? 'Interlogic' : sidebarItem?.querySelector('.nav-text')?.textContent || 'Dalse';
    },

    async loadModule(moduleName) {
        if (!AccessControl.canView(moduleName)) {
            showToast('No tienes acceso a este módulo.', 'error');
            return;
        }
        if (this.currentModule === moduleName) return;

        if (window.ModuleRegistry) ModuleRegistry.cleanup(this.currentModule);

        var bulkContainer = document.getElementById('bulk-actions-container');
        if (bulkContainer) bulkContainer.remove();

        // Cierra modales/hojas que hayan quedado abiertos al cambiar de módulo.
        document.querySelectorAll('.modal-backdrop, .dash-detail-backdrop, .dash-detail-modal, .mf-sheet-root').forEach(el => el.remove());

        AccessControl.apply(moduleName);
        const previousModule = this.currentModule;
        this.currentModule = moduleName;
        this.updateBottomNavActive(moduleName);
        const contentArea = document.getElementById('content-area');
        if (contentArea) contentArea.dataset.visualModule = moduleName;

        try {
            if (!window.ModuleRegistry || !await ModuleRegistry.render(moduleName)) {
                console.warn(`Unknown module: ${moduleName}`);
                this.currentModule = null;
            }
            if (contentArea && this.currentModule) {
                const order = Array.from(document.querySelectorAll('.nav-item[data-module]'))
                    .map(el => el.dataset.module);
                const from = previousModule ? order.indexOf(previousModule) : -1;
                const to = order.indexOf(moduleName);
                contentArea.dataset.modDir = (from !== -1 && to !== -1 && to < from) ? 'back' : 'fwd';
                contentArea.classList.remove('mod-enter');
                void contentArea.offsetWidth;
                contentArea.classList.add('mod-enter');
            }
        } catch (error) {
            console.error(`Error loading module ${moduleName}:`, error);
            showToast('Error al cargar el módulo', 'error');
            this.currentModule = null;
        }
    },

    async loadBranding() {
        try {
            if (window.Settings && window.Settings.loadSettings) {
                await window.Settings.loadSettings();
            }
        } catch (error) {
            console.error('Error loading branding:', error);
        }
    }
};

window.App = App;
