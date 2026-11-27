/**
 * Easter egg "shatter": during the clear cache, the page is destroyed with the progress, in a random style:
 * - break: the page breaks like a window hit by a stone, the shards fall,
 * - melt: the page melts, its columns slide down with staggered starts (screen melt wipe).
 * The DOM is cloned in pieces (clip-path) that move (transform).
 */
window.SimShatter = (function() {

    // Load the styles once
    let css;
    function install() {
        css = css || $factory.loadCSS({ url: $app.getResourceURL('SIM_SHATTER_STYLES', 'CSS'), wait: true });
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
     * Canvas of the cracks, drawn from the impact (an SVG over the pieces makes Chrome draw the whole page blank
     * on heavy pages, e.g. BPM modeler)
     * @param vertex Crack vertices
     * @returns Canvas, its drawing starts with its method start()
     */
    function cracks(vertex) {
        const W = window.innerWidth, H = window.innerHeight, dpr = window.devicePixelRatio || 1;
        const cv = document.createElement('canvas');
        cv.className = 'shatter-cracks';
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
        const ctx = cv.getContext('2d');
        ctx.scale(dpr, dpr);
        ctx.lineJoin = 'bevel';
        // White on dark themes, dark on light themes, with a halo of the other color
        const light = isLightPage();
        const color = light ? 'rgba(0, 0, 0, 0.75)' : 'rgba(255, 255, 255, 0.85)';
        const halo = light ? 'rgba(255, 255, 255, 0.6)' : 'rgba(0, 0, 0, 0.5)';

        // Propagation like a real window break: the radial cracks run from the impact one after the other,
        // then the rings join them (CRACKS_TIME in all)
        const lines = [
            ...vertex[0].map((_, j) => ({ pts: vertex.map(r => r[j]), delay: j * 50 + Math.random() * 30 })),
            ...vertex.slice(1, -1).map((r, i) => ({ pts: [...r, r[0]], delay: 450 + i * 150 }))
        ];
        for (const l of lines) {
            l.len = 0;
            for (let k = 1; k < l.pts.length; k++)
                l.len += Math.hypot(l.pts[k].x - l.pts[k - 1].x, l.pts[k].y - l.pts[k - 1].y);
        }
        // Part of a line from its start
        const trace = (l, ratio) => {
            let rest = l.len * ratio;
            ctx.moveTo(l.pts[0].x, l.pts[0].y);
            for (let k = 1; k < l.pts.length && rest > 0; k++) {
                const a = l.pts[k - 1], b = l.pts[k], d = Math.hypot(b.x - a.x, b.y - a.y);
                const t = Math.min(1, rest / d);
                ctx.lineTo(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
                rest -= d;
            }
        };
        const DRAW = 350; // drawing time of a line (ms)
        cv.start = () => {
            const t0 = performance.now();
            const frame = now => {
                ctx.clearRect(0, 0, W, H);
                let done = true;
                // halo first, then the crack over it
                for (const [width, style] of [[3.5, halo], [1.5, color]]) {
                    ctx.beginPath();
                    for (const l of lines) {
                        const p = Math.min(1, Math.max(0, (now - t0 - l.delay) / DRAW));
                        if (p < 1)
                            done = false;
                        if (p > 0)
                            trace(l, 1 - (1 - p) * (1 - p)); // ease-out
                    }
                    ctx.lineWidth = width;
                    ctx.strokeStyle = style;
                    ctx.stroke();
                }
                if (!done && cv.isConnected)
                    window.requestAnimationFrame(frame);
            };
            window.requestAnimationFrame(frame);
        };
        return cv;
    }

    // Available styles (random when not specified)
    const STYLES = ['break', 'melt'];

    const wait = ms => new Promise(resolve => window.setTimeout(resolve, Math.max(0, ms)));

    /**
     * Destroy the page in a style
     * @param style Style 'break' or 'melt' (random by default)
     * @param opts Options: reveal = the page displayed under the effect is revealed (transparent background)
     * @returns Handler to update the effect with a percentage, wait for its end or remove it (nothing if reduced motion)
     */
    async function shatter(style, opts = {}) {
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
            return;
        // A dialog just closed (e.g. confirmation of the clear cache, save before quit) fades out:
        // hidden at once with its gray backdrop (first, before loading the styles), otherwise the veil stays
        // on screen until the cloning and in the snapshot
        for (const e of document.querySelectorAll('.modal-backdrop, .modal:not(.show)')) {
            e.style.transition = 'none';
            e.style.opacity = '0';
        }
        await install();
        if (!STYLES.includes(style))
            style = STYLES[Math.floor(Math.random() * STYLES.length)];
        return style == 'melt' ? melt(opts) : breakWindow(7, opts);
    }

    /**
     * Snapshot of the page in an overlay: n clones of the page (pieces), shown once drawn
     * @param n Number of pieces (each one is a clone of the whole page)
     * @param init Function (piece, index) to set the styles of a piece, returns its box { x, y, w, h } on the screen
     * @param extra Optional element added over the pieces (e.g. cracks canvas, with a method start() called once shown)
     * @param opts Options (reveal)
     * @returns Overlay and pieces
     */
    async function snapshot(n, init, extra, opts) {
        const fx = document.createElement('div');
        fx.className = 'shatter-fx';
        // The page changed under the effect is revealed by the moving pieces
        if (opts.reveal)
            fx.style.background = 'transparent';
        fx.setAttribute('aria-hidden', 'true');
        fx.inert = true;

        // Visible page elements (the progress dialog must be opened after the snapshot),
        // without the loading spinner displayed by the caller during the snapshot (waitdlg)
        const page = Array.from(document.body.children).filter(e => !e.matches('script, style, link, template, .modal, .modal-backdrop, .waitdlg'));

        // Background of the page (body) behind the clones, not the theme variable --bs-body-bg (white on dark themes)
        const bg = getComputedStyle(document.body).background;

        // The clones are isolated in a shadow DOM of each piece: the page selectors do not find them
        // (e.g. duplicated ids '#work>.work-area' or classes of the tabs, used while the effect runs).
        // The page styles are shared by all the shadow roots, html and body are rebuilt around the clones
        // for the selectors like 'body.xxx .yyy'.
        const sheet = pageStyles();
        const scrolls = [];
        const roots = [];
        // Each piece has the size of its visible box (not the full screen): only this part is drawn and moved.
        // The page inside is shifted to stay at its place, its transform is also the containing block of the fixed elements.
        const W = window.innerWidth, H = window.innerHeight;
        const pieces = Array.from({ length: n }, (_, i) => {
            const piece = document.createElement('div');
            piece.className = 'shatter-piece';
            piece.style.background = bg;
            const box = init(piece, i);
            Object.assign(piece.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
            const host = piece.appendChild(document.createElement('div'));
            Object.assign(host.style, { position: 'absolute', left: 0, top: 0, width: `${W}px`, height: `${H}px`, transform: `translate(${-box.x}px, ${-box.y}px)` });
            const root = host.attachShadow({ mode: 'open' });
            root.adoptedStyleSheets = [sheet];
            const html = copyTag(document.documentElement);
            const body = html.appendChild(copyTag(document.body));
            for (const e of page)
                body.appendChild(cloneDOM(e, scrolls));
            // spinner of an area (showLoading on a container) and spinning button
            for (const w of body.querySelectorAll('.waitdlg, .btn-spin'))
                w.remove();
            body.querySelectorAll('.btn.busy').forEach(b => b.classList.remove('busy'));
            root.appendChild(html);
            roots.push(root);
            fx.appendChild(piece);
            return piece;
        });
        if (extra)
            fx.appendChild(extra);

        // Hidden until drawn: the real page stays visible meanwhile (no blank pieces while their images are decoded)
        fx.style.visibility = 'hidden';
        document.body.appendChild(fx);
        // Scroll positions once laid out
        for (const [e, top, left] of scrolls) {
            e.scrollTop = top;
            e.scrollLeft = left;
        }
        // Images of a piece decoded (the same images in all the pieces), 400ms at most
        const imgs = Array.from(roots[0].querySelectorAll('img')).map(i => i.decode().catch(() => { /* broken image */ }));
        await Promise.race([Promise.all(imgs), wait(400)]);
        await new Promise(resolve => window.requestAnimationFrame(resolve));
        fx.style.visibility = '';
        extra?.start?.();
        return { fx, pieces };
    }

    /**
     * Melt the page: vertical columns slide down with the progress, each one starting a little after or before
     * its neighbor (random walk of the start offsets) and accelerating
     * @param opts Options (reveal)
     * @returns Handler to update the effect with a percentage, wait for its end or remove it
     */
    async function melt(opts) {
        // Columns of about 60px: each one is a clone of the whole page, to build and draw by the browser
        // (thinner columns are too slow on heavy pages: snapshot time, columns drawn late), 12 to 40 clones
        const W = window.innerWidth, H = window.innerHeight;
        const cols = Math.min(40, Math.max(12, Math.round(W / 60))), w = W / cols;

        // Start offsets of the columns (ratio of the melt): random walk between neighbors
        const MAX_OFFSET = 0.35;
        const offsets = [];
        let o = Math.random() * MAX_OFFSET;
        for (let i = 0; i < cols; i++) {
            offsets.push(o);
            // small steps between neighbors: smooth edge of the melt
            o = Math.min(MAX_OFFSET, Math.max(0, o + (Math.random() - 0.5) * 0.08));
        }

        const { fx, pieces } = await snapshot(cols, (piece, i) => {
            // Follows the progress updates (timer of 250ms)
            piece.style.transition = 'top 0.3s linear';
            // Column i on whole pixels (no anti-aliased edges), 1px over the next column (no seams)
            const left = Math.round(i * w), right = Math.min(W, Math.round((i + 1) * w) + 1);
            return { x: left, y: 0, w: right - left, h: H };
        }, null, opts);

        // Melt ratio m (0 to 1): column i moves from m = offset to m = offset + 1 - MAX_OFFSET, accelerating
        const move = m => pieces.forEach((p, i) => {
            const c = Math.min(1, Math.max(0, (m - offsets[i]) / (1 - MAX_OFFSET)));
            p.style.top = `${(c * c * 1.05 * H).toFixed(1)}px`;
        });

        // The page stays a moment before it melts
        const MELT_DELAY = 600; // also time for the browser to draw the columns
        const start = Date.now();
        return {
            update(prct) {
                if (Date.now() - start >= MELT_DELAY)
                    move(Math.min(1, Math.max(0, (prct - 5) / 85)));
            },
            /**
             * End of the processing: all the columns slide down quickly, still staggered
             * (the page must not be reloaded before)
             * @returns Promise resolved when all the columns are out of the screen
             */
            async done() {
                await wait(MELT_DELAY - (Date.now() - start));
                pieces.forEach((p, i) => {
                    p.style.transition = `top 0.8s cubic-bezier(0.55, 0, 0.9, 0.5) ${(offsets[i] * 1000).toFixed(0)}ms`;
                    p.style.top = `${(1.05 * H).toFixed(1)}px`;
                });
                await wait(MAX_OFFSET * 1000 + 800);
            },
            remove() {
                fx.remove();
            }
        };
    }

    /**
     * Break the page like a window hit by a stone: the cracks are drawn, then the shards fall with the progress
     * @param rays Number of radial cracks (shards = rays x 3, each one is a clone of the whole page)
     * @param opts Options (reveal)
     * @returns Handler to update the effect with a percentage, wait for its end or remove it
     */
    async function breakWindow(rays, opts) {
        const { c, vertex, shards } = impact(rays, [0.1, 0.3]);

        // Falling order: from the impact to the outside, mixed between the neighbor rings
        const order = shards.map(s => s.ring + Math.random() * 1.5);

        const W = window.innerWidth, H = window.innerHeight;
        const snap = await snapshot(shards.length, (piece, i) => {
            const s = shards[i];
            // Box of the shard on the screen (whole pixels), the polygon is relative to it
            const x = Math.max(0, Math.floor(Math.min(...s.pts.map(q => q.x))));
            const y = Math.max(0, Math.floor(Math.min(...s.pts.map(q => q.y))));
            const box = {
                x, y,
                w: Math.min(W, Math.ceil(Math.max(...s.pts.map(q => q.x)))) - x,
                h: Math.min(H, Math.ceil(Math.max(...s.pts.map(q => q.y)))) - y
            };
            piece.style.clipPath = `polygon(${s.pts.map(q => `${(q.x - x).toFixed(1)}px ${(q.y - y).toFixed(1)}px`).join(', ')})`;
            // Rotation around the shard center (on screen), pushed away from the impact
            const cx = Math.min(Math.max(s.pts.reduce((t, q) => t + q.x, 0) / s.pts.length, 0), W);
            const cy = Math.min(Math.max(s.pts.reduce((t, q) => t + q.y, 0) / s.pts.length, 0), H);
            const ux = Math.sign(cx - c.x) || 1;
            piece.style.transformOrigin = `${(cx - x).toFixed(1)}px ${(cy - y).toFixed(1)}px`;
            piece.style.setProperty('--fx-dx', `${(ux * (30 + Math.random() * 120)).toFixed(0)}px`);
            piece.style.setProperty('--fx-rotate', `${(ux * (10 + Math.random() * 35)).toFixed(1)}deg`);
            piece.style.setProperty('--fx-duration', `${(0.5 + Math.random() * 0.4).toFixed(2)}s`);
            return box;
        }, cracks(vertex), opts);
        const fx = snap.fx;
        const pieces = snap.pieces.map((piece, i) => ({ piece, order: order[i] })).sort((a, b) => a.order - b.order).map(p => p.piece);

        // The cracks are visible alone until they are all drawn
        const n = pieces.length;
        const start = Date.now();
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
     * Styles of the page in one stylesheet (rules of the readable stylesheets, in the document order)
     * @returns Constructed stylesheet
     */
    function pageStyles() {
        const rules = [];
        for (const s of Array.from(document.styleSheets)) {
            try {
                for (const r of Array.from(s.cssRules))
                    rules.push(r.cssText);
            }
            catch { /* stylesheet of another origin: not readable */ }
        }
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(rules.join('\n')); // @import rules are ignored (their rules are already listed)
        return sheet;
    }

    /**
     * Is the theme light: base of the theme stored by the UI in the local storage (light by default)
     * @returns true if light
     */
    function isLightPage() {
        try {
            return window.localStorage.getItem('themeBase') !== 'dark';
        }
        catch {
            return true; // storage not available
        }
    }

    /**
     * Empty element with the same tag and attributes (class, style, data...) than the html or body of the page,
     * without the id (no duplicates)
     * @param e Element
     * @returns Copy
     */
    function copyTag(e) {
        const c = e.cloneNode(false);
        c.removeAttribute('id');
        // full size like the page
        c.style.height = '100%';
        return c;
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
