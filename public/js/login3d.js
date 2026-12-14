const Login3D = {
    scene: null,
    depth: null,
    particles: [],
    raf: null,
    bound: null,

    init() {
        const screen = document.getElementById('login-screen');
        if (!screen) return;
        if (window.innerWidth <= 768) return;
        if (screen.querySelector('.auth-scene')) return;

        const scene = document.createElement('div');
        scene.className = 'auth-scene';
        scene.setAttribute('aria-hidden', 'true');

        const depth = document.createElement('div');
        depth.className = 'auth-scene-depth';
        scene.appendChild(depth);

        const plane = document.createElement('div');
        plane.className = 'auth-grid-plane';
        depth.appendChild(plane);

        for (let i = 1; i <= 3; i++) {
            const ring = document.createElement('div');
            ring.className = 'auth-ring auth-ring-' + i;
            depth.appendChild(ring);
        }

        this.buildCubes(depth);

        const total = 14;
        for (let i = 0; i < total; i++) {
            const p = document.createElement('span');
            p.className = 'auth-particle';
            p.style.left = (Math.random() * 100).toFixed(2) + '%';
            p.style.top = (55 + Math.random() * 45).toFixed(2) + '%';
            p.style.setProperty('--drift', (Math.random() * 90 - 45).toFixed(0) + 'px');
            p.style.animationDuration = (9 + Math.random() * 11).toFixed(1) + 's';
            p.style.animationDelay = (-Math.random() * 18).toFixed(1) + 's';
            const size = (2 + Math.random() * 3.5).toFixed(1);
            p.style.width = size + 'px';
            p.style.height = size + 'px';
            depth.appendChild(p);
            this.particles.push(p);
        }

        screen.insertBefore(scene, screen.firstChild);
        this.scene = scene;
        this.depth = depth;

        this.bindPointer(screen);
    },

    buildCubes(parent) {
        const layout = [
            { x: 9,  y: 16, size: 1.0,  z: -120, spin: 15,  float: 12 },
            { x: 88, y: 12, size: 1.35, z: -220, spin: 19,  float: 15 },
            { x: 78, y: 76, size: 0.85, z: -60,  spin: 12,  float: 10 },
            { x: 15, y: 82, size: 1.15, z: -180, spin: 22,  float: 17 },
            { x: 48, y: 8,  size: 0.7,  z: -300, spin: 26,  float: 20 },
            { x: 94, y: 45, size: 0.95, z: -150, spin: 17,  float: 13 }
        ];

        layout.forEach((cfg, idx) => {
            const wrap = document.createElement('div');
            wrap.className = 'auth-cube-wrap';
            wrap.style.left = cfg.x + '%';
            wrap.style.top = cfg.y + '%';
            wrap.style.transform = 'translateZ(' + cfg.z + 'px)';
            wrap.style.setProperty('--float-dur', cfg.float + 's');
            wrap.style.setProperty('--float-delay', (-idx * 1.7).toFixed(1) + 's');

            const cube = document.createElement('div');
            cube.className = 'auth-cube';
            cube.style.width = Math.round(72 * cfg.size) + 'px';
            cube.style.height = Math.round(72 * cfg.size) + 'px';
            cube.style.setProperty('--spin-dur', cfg.spin + 's');
            cube.style.setProperty('--spin-delay', (-idx * 2.3).toFixed(1) + 's');

            const half = Math.round(72 * cfg.size) / 2;
            for (let f = 1; f <= 6; f++) {
                const face = document.createElement('i');
                if (f === 1) face.style.transform = 'translateZ(' + half + 'px)';
                if (f === 2) face.style.transform = 'rotateY(180deg) translateZ(' + half + 'px)';
                if (f === 3) face.style.transform = 'rotateY(90deg) translateZ(' + half + 'px)';
                if (f === 4) face.style.transform = 'rotateY(-90deg) translateZ(' + half + 'px)';
                if (f === 5) face.style.transform = 'rotateX(90deg) translateZ(' + half + 'px)';
                if (f === 6) face.style.transform = 'rotateX(-90deg) translateZ(' + half + 'px)';
                cube.appendChild(face);
            }

            wrap.appendChild(cube);
            parent.appendChild(wrap);
        });
    },

    bindPointer(screen) {
        const card = screen.querySelector('.auth-container');
        let cardBox = card ? card.getBoundingClientRect() : null;
        let ticking = false;
        let lastX = 0;
        let lastY = 0;

        const measure = () => {
            cardBox = card ? card.getBoundingClientRect() : null;
        };

        const apply = () => {
            ticking = false;
            const w = window.innerWidth || 1;
            const h = window.innerHeight || 1;
            const nx = (lastX / w) - 0.5;
            const ny = (lastY / h) - 0.5;

            if (this.depth) {
                this.depth.style.setProperty('--tilt-x', (ny * -5).toFixed(2) + 'deg');
                this.depth.style.setProperty('--tilt-y', (nx * 7).toFixed(2) + 'deg');
            }

            if (card && cardBox) {
                card.style.setProperty('--mx', (lastX - cardBox.left).toFixed(1) + 'px');
                card.style.setProperty('--my', (lastY - cardBox.top).toFixed(1) + 'px');
            }
        };

        const onMove = (e) => {
            lastX = e.clientX;
            lastY = e.clientY;
            if (!ticking) {
                ticking = true;
                this.raf = requestAnimationFrame(apply);
            }
        };

        const onLeave = () => {
            if (!this.depth) return;
            this.depth.style.setProperty('--tilt-x', '0deg');
            this.depth.style.setProperty('--tilt-y', '0deg');
        };

        screen.addEventListener('mousemove', onMove, { passive: true });
        screen.addEventListener('mouseleave', onLeave, { passive: true });
        window.addEventListener('resize', measure, { passive: true });
        this.bound = { screen, onMove, onLeave, measure };
    },

    destroy() {
        if (this.raf) {
            cancelAnimationFrame(this.raf);
            this.raf = null;
        }
        if (this.bound) {
            this.bound.screen.removeEventListener('mousemove', this.bound.onMove);
            this.bound.screen.removeEventListener('mouseleave', this.bound.onLeave);
            window.removeEventListener('resize', this.bound.measure);
            this.bound = null;
        }
        if (this.scene && this.scene.parentNode) {
            this.scene.parentNode.removeChild(this.scene);
        }
        this.scene = null;
        this.depth = null;
        this.particles = [];
    }
};

window.Login3D = Login3D;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => Login3D.init(), { once: true });
} else {
    Login3D.init();
}
