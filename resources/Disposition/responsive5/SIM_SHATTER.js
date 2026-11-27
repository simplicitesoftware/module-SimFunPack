/**
 * Easter egg "shatter": during the clear cache, the page breaks in shards that fall with the progress.
 * The DOM is cloned in shards (clip-path) that fall (transform) in a random order.
 */
window.SimShatter = (function() {

    const app = $ui.getAjax();

    // Load the styles once
    let css;
    function install() {
        css = css || $factory.loadCSS({ url: app.getResourceURL('SIM_SHATTER_STYLES', 'CSS'), wait: true });
        return css;
    }

    // Duration of the cracks propagation before the fall (ms)
    const CRACKS_TIME = 1200;

    /**
     * Crack pattern of a stone impact: jagged radial cracks from a point near the center of the screen,
     * cut by irregular rings, the last ring is out of the screen
     * @param rays Number of radial cracks
     * @param rings Radii of the inner rings (ratio of the screen diagonal)
     * @returns Impact point, crack vertices (vertex[ring][ray], ring 0 = impact) and shards polygons
     */
    function impact(rays, rings) {
        const W = window.innerWidth; 
        const H = window.innerHeight;
        const D = Math.hypot(W, H);
        const c = { 
            x: W * (0.35 + Math.random() * 0.3), 
            y: H * (0.35 + Math.random() * 0.3) 
        };

        // Angles of the cracks: regular with a random jitter
        const step = 2 * Math.PI / rays;
        const start = Math.random() * step;
        const angles = Array.from({ length: rays }, (_, j) => start + j*step + (Math.random()-0.5) * 0.7 * step);

        // Vertices: impact, inner rings with a radius jitter, then far away to cover the screen
        const radii = [...rings, 1.5];
        const vertex = [angles.map(() => c)];
        radii.forEach((r, i) => vertex.push(angles.map(a => {
            const d = D * r * (i < rings.length ? 0.75 + Math.random()*0.5 : 1);
            return { 
                x: c.x + d * Math.cos(a), 
                y: c.y + d * Math.sin(a) 
            };
        })));

        // Shards between 2 cracks and 2 rings (triangles around the impact)
        const shards = [];
        for (let i = 0; i < radii.length; i++)
            for (let j = 0; j < rays; j++) {
                const k = (j + 1) % rays;
                const pts = i == 0 ? [c, vertex[1][j], vertex[1][k]]
                    : [vertex[i][j], vertex[i][k], vertex[i + 1][k], vertex[i + 1][j]];
                shards.push({ ring: i, pts });
            }
        return { c, vertex, shards };
    }

    /**
     * SVG of the cracks, drawn from the impact
     * @param vertex Crack vertices
     * @returns SVG element
     */
    function cracks(vertex) {
        const p = q => `${q.x.toFixed(1)},${q.y.toFixed(1)}`;
        const rays = vertex[0].map((_, j) => 'M' + vertex.map(r => p(r[j])).join('L'));
        const rings = vertex.slice(1, -1).map(r => 'M' + r.map(p).join('L') + 'Z');
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'shatter-cracks');
        // Propagation like a real window break: the radial cracks run from the impact one after the other,
        // then the rings join them (CRACKS_TIME in all)
        const add = (d, delay) => {
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', d);
            path.setAttribute('pathLength', '1');
            path.style.animationDelay = `${delay}ms`;
            svg.appendChild(path);
        };
        rays.forEach((d, i) => add(d, i * 50 + Math.random() * 30));
        rings.forEach((d, i) => add(d, 450 + i * 150));
        return svg;
    }

    /**
     * Shatter the page like a window hit by a stone
     * @param rays Number of radial cracks (shards = rays x 3, each one is a clone of the whole page)
     * @returns Handler to update the effect with a percentage or remove it
     */
    async function shatter(rays = 7) {
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
            return;
        
        await install();

        const fx = document.createElement('div');
        fx.className = 'shatter-fx';
        fx.setAttribute('aria-hidden', 'true');
        fx.inert = true;

        // Visible page elements (the progress dialog must be opened after the snapshot)
        const page = Array.from(document.body.children).filter(e => !e.matches('script, style, link, template, .modal, .modal-backdrop'));

        // Background of the page (body) behind the clones, not the theme variable --bs-body-bg (white on dark themes)
        const bg = getComputedStyle(document.body).background;

        const { c, vertex, shards } = impact(rays, [0.1, 0.3]);
        const scrolls = [];
        const pieces = shards.map(s => {
            const piece = document.createElement('div');
            piece.className = 'shatter-piece';
            piece.style.background = bg;
            piece.style.clipPath = `polygon(${s.pts.map(q => `${q.x.toFixed(1)}px ${q.y.toFixed(1)}px`).join(', ')})`;
            // Rotation around the shard center (on screen), pushed away from the impact
            const cx = Math.min(Math.max(s.pts.reduce((t, q) => t + q.x, 0) / s.pts.length, 0), window.innerWidth);
            const cy = Math.min(Math.max(s.pts.reduce((t, q) => t + q.y, 0) / s.pts.length, 0), window.innerHeight);
            const ux = Math.sign(cx - c.x) || 1;
            piece.style.transformOrigin = `${cx.toFixed(1)}px ${cy.toFixed(1)}px`;
            piece.style.setProperty('--fx-dx', `${(ux * (30 + Math.random() * 120)).toFixed(0)}px`);
            piece.style.setProperty('--fx-rotate', `${(ux * (10 + Math.random() * 35)).toFixed(1)}deg`);
            piece.style.setProperty('--fx-duration', `${(0.5 + Math.random() * 0.4).toFixed(2)}s`);
            for (const e of page)
                piece.appendChild(cloneDOM(e, scrolls));
            fx.appendChild(piece);
            // Falling order: from the impact to the outside, mixed between the neighbor rings
            return { piece, order: s.ring + Math.random() * 1.5 };
        }).sort((a, b) => a.order - b.order).map(p => p.piece);
        fx.appendChild(cracks(vertex));

        // Hidden until drawn: the real page stays visible meanwhile (no blank shards while their images are decoded)
        fx.style.visibility = 'hidden';
        document.body.appendChild(fx);
        // Scroll positions once laid out
        for (const [e, top, left] of scrolls) {
            e.scrollTop = top;
            e.scrollLeft = left;
        }
        // Images of a shard decoded (the same images in all the shards), 400ms at most
        const imgs = Array.from(pieces[0].querySelectorAll('img')).map(i => i.decode().catch(() => { /* broken image */ }));
        await Promise.race([Promise.all(imgs), new Promise(resolve => window.setTimeout(resolve, 400))]);
        await new Promise(resolve => window.requestAnimationFrame(resolve));
        fx.style.visibility = '';

        // The cracks are visible alone until they are all drawn
        const n = pieces.length;
        const start = Date.now();
        const wait = ms => new Promise(resolve => window.setTimeout(resolve, ms));
        let fallen = 0;
        const drop = () => {
            fx.classList.add('falling');
            pieces[fallen++].classList.add('fallen');
        };
        return {
            update(prct) {
                if (Date.now() - start < CRACKS_TIME)
                    return;
                const k = Math.min(n, Math.max(0, Math.round(n * (prct - 10) / 90)));
                while (fallen < k)
                    drop();
            },
            /**
             * End of the processing: the remaining shards fall one after the other (the page must not be reloaded before)
             * @returns Promise resolved when all the shards are out of the screen
             */
            async done() {
                await wait(CRACKS_TIME - (Date.now() - start)); // cracks drawn
                while (fallen < n) {
                    drop();
                    await wait(50);
                }
                await wait(1000); // max --fx-duration
            },
            remove() {
                fx.remove();
            }
        };
    }

    /**
     * Deep clone of an element with the state that cloneNode does not copy (canvas drawings, scroll positions)
     * and without side effects on the page (no iframe loading, no radio group shared with the original)
     * @param e Element to clone
     * @param scrolls Scroll positions to apply once the clone is in the document
     */
    function cloneDOM(e, scrolls) {
        const c = e.cloneNode(true);
        const src = [e, ...e.querySelectorAll('*')];
        const dst = [c, ...c.querySelectorAll('*')];
        src.forEach((o, k) => {
            const x = dst[k];
            if (o.scrollTop || o.scrollLeft)
                scrolls.push([x, o.scrollTop, o.scrollLeft]);
            if (o instanceof HTMLCanvasElement) {
                try { x.getContext('2d')?.drawImage(o, 0, 0); }
                catch { /* left blank */ }
            }
            else if (o instanceof HTMLIFrameElement) {
                x.removeAttribute('src');
                x.removeAttribute('srcdoc');
            }
            else if (o instanceof HTMLInputElement && o.type == 'radio')
                x.removeAttribute('name');
        });
        return c;
    }

    return { install, shatter };
})();
