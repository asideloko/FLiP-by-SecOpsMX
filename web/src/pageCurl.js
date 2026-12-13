/*
 * FLiP · Hoja curva (page curl)
 *
 * Dibuja en un <canvas> el giro de una hoja con efecto de revista:
 * la hoja se despega por el borde libre, se enrolla sobre un cilindro,
 * deja ver la página siguiente (o anterior) y proyecta sombras.
 *
 * No tiene dependencias. Trabaja con "caras" (canvas del tamaño de una
 * página) que se componen una sola vez por giro; cada fotograma solo
 * copia franjas, de modo que es ligero incluso en móviles modestos.
 *
 * Modelo (coordenadas relativas al lomo, x' = 0 en el lomo):
 *
 *   progreso p = 0  → la hoja descansa a la derecha del lomo
 *   progreso p = 1  → la hoja descansa a la izquierda del lomo
 *
 *   e  = W (1 − 2p)                borde libre de la hoja
 *   r  = radio del cilindro
 *   f  = (e + W − π r) / 2         tramo plano delantero  [0, f]
 *   L  = W p − π r / 2             tramo plano trasero    [e, f]
 *
 * Entre f y f + r la hoja se curva: allí se ve su reverso.
 */

const GUTTER = 0.085;            // ancho del sombreado del lomo (fracción de la hoja)
const BLANK_PAPER = '#f1efe9';   // reverso sin contenido
const MAX_CANVAS_PIXELS = 6_000_000;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function makeFace(bitmap, W, H, S, spine, blank) {
    if (!bitmap && !blank) return null;

    const face = document.createElement('canvas');
    face.width = Math.max(1, Math.round(W * S));
    face.height = Math.max(1, Math.round(H * S));

    const g = face.getContext('2d');

    if (bitmap) {
        const cssW = bitmap._cssW || W;
        const cssH = bitmap._cssH || H;

        g.drawImage(
            bitmap,
            ((W - cssW) / 2) * S,
            ((H - cssH) / 2) * S,
            cssW * S,
            cssH * S
        );
    } else {
        g.fillStyle = BLANK_PAPER;
        g.fillRect(0, 0, face.width, face.height);
    }

    // Sombreado del lomo (solo en libro abierto).
    if (spine) {
        const gw = face.width * GUTTER;
        const x0 = spine === 'right' ? 0 : face.width;
        const x1 = spine === 'right' ? gw : face.width - gw;
        const grad = g.createLinearGradient(x0, 0, x1, 0);

        grad.addColorStop(0, 'rgba(0,0,0,.30)');
        grad.addColorStop(0.4, 'rgba(0,0,0,.09)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');

        g.fillStyle = grad;
        g.fillRect(0, 0, face.width, face.height);
    }

    return face;
}

export function createCurl(canvas) {
    const ctx = canvas.getContext('2d');
    let st = null;

    /**
     * @param {object} o
     * @param {number} o.W        ancho de una página (px CSS)
     * @param {number} o.H        alto de una página (px CSS)
     * @param {boolean} o.double  true = libro abierto (dos páginas)
     * @param {object} o.pages    { front, back, leftBase, rightBase }
     *                            mapas de bits (canvas) o null
     * @param {number} [o.ratio]  densidad de píxeles deseada
     */
    function setup({ W, H, double, pages, ratio = 2 }) {
        const maxScale = Math.sqrt(MAX_CANVAS_PIXELS / (2 * W * H));
        const requestedScale = Math.min(window.devicePixelRatio || 1, ratio);
        const S = Math.min(requestedScale, maxScale);

        canvas.width = Math.max(2, Math.round(2 * W * S));
        canvas.height = Math.max(1, Math.round(H * S));
        canvas.style.width = `${2 * W}px`;
        canvas.style.height = `${H}px`;
        canvas.style.left = `${(double ? W : 0) - W}px`;

        const eff = canvas.width / (2 * W);

        st = {
            W, H, S: eff, double,
            rMax: 0.085 * W,
            faces: {
                front: makeFace(pages.front, W, H, eff, double ? 'right' : null, false),
                back: makeFace(pages.back, W, H, eff, double ? 'left' : null, true),
                leftBase: double
                    ? makeFace(pages.leftBase, W, H, eff, 'left', false)
                    : null,
                rightBase: makeFace(pages.rightBase, W, H, eff, double ? 'right' : null, false)
            }
        };
    }

    function dispose() {
        st = null;
        canvas.width = 1;
        canvas.height = 1;
    }

    function draw(progress) {
        if (!st) return;

        const { W, H, S, faces, double } = st;
        const p = clamp(progress, 0, 1);

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // Origen en el lomo, unidades CSS.
        ctx.setTransform(S, 0, 0, S, W * S, 0);

        // Geometría de la hoja.
        const e = W * (1 - 2 * p);
        const wave = Math.sin(Math.PI * p);

        let r = st.rMax * wave;
        r = Math.min(r, ((2 * W) / Math.PI) * Math.min(p, 1 - p) * 0.98);
        r = Math.max(r, 0);

        const f = (e + W - Math.PI * r) / 2;
        const L = Math.max(0, W * p - (Math.PI * r) / 2);

        const strength = Math.min(1, wave * 1.8);

        const slice = (face, sx, sw, dx, dw) => {
            if (!face || sw <= 0 || dw <= 0) return;
            ctx.drawImage(face, sx * S, 0, sw * S, face.height, dx, 0, dw, H);
        };

        /* 1. Páginas de fondo. */
        if (double && faces.leftBase) slice(faces.leftBase, 0, W, -W, W);
        if (faces.rightBase) slice(faces.rightBase, 0, W, 0, W);

        /* 2. Sombra del cilindro sobre la página de fondo (a su derecha). */
        if (faces.rightBase && strength > 0.01 && f + r < W) {
            const x0 = f + r;
            const x1 = Math.min(W, x0 + r * 2.6 + W * 0.05 * wave);
            const g = ctx.createLinearGradient(x0, 0, x1, 0);

            g.addColorStop(0, `rgba(0,0,0,${0.42 * strength})`);
            g.addColorStop(0.35, `rgba(0,0,0,${0.16 * strength})`);
            g.addColorStop(1, 'rgba(0,0,0,0)');

            ctx.fillStyle = g;
            ctx.fillRect(x0, 0, x1 - x0, H);
        }

        /* 3. Tramo plano delantero (cara de la hoja). */
        if (f > 0.25) slice(faces.front, 0, f, 0, f);

        /* 4. Sombra del borde libre sobre lo que queda debajo. */
        if (strength > 0.01 && L > 0.5) {
            const sw = 12 + r * 1.6;
            const left = double ? -W : 0;
            const x0 = Math.max(left, e - sw);
            const x1 = Math.min(e, W);

            if (x1 > x0) {
                const g = ctx.createLinearGradient(e, 0, e - sw, 0);

                g.addColorStop(0, `rgba(0,0,0,${0.32 * strength})`);
                g.addColorStop(1, 'rgba(0,0,0,0)');

                ctx.save();
                ctx.beginPath();
                ctx.rect(x0, 0, x1 - x0, H);
                ctx.clip();
                ctx.fillStyle = g;
                ctx.fillRect(e - sw, 0, sw, H);
                ctx.restore();
            }
        }

        /* 5. Tramo plano trasero (reverso, sin espejar). */
        if (L > 0.25) {
            slice(faces.back, 0, L, e, L);

            // Filo de la hoja.
            ctx.fillStyle = 'rgba(0,0,0,.20)';
            ctx.fillRect(e, 0, 0.8, H);
        }

        /* 6. Curva: reverso sobre el cilindro. */
        if (r > 0.4 && faces.back) {
            const N = clamp(Math.ceil(r * S * 0.8), 8, 90);
            const seam = 0.6 / S;

            for (let i = 0; i < N; i++) {
                const ta = Math.PI / 2 + (i / N) * (Math.PI / 2);
                const tb = Math.PI / 2 + ((i + 1) / N) * (Math.PI / 2);

                const xa = f + r * Math.sin(ta);
                const xb = f + r * Math.sin(tb);

                const sa = f + r * ta;
                const sb = f + r * tb;

                const dx = xb;
                const dw = xa - xb + seam;

                slice(faces.back, W - sb, sb - sa, dx, dw);

                // Luz y sombra según la orientación de la superficie.
                const t = ((ta + tb) / 2 - Math.PI / 2) / (Math.PI / 2);
                const dark = 0.40 * Math.pow(1 - t, 2);
                const shine = 0.18 * Math.exp(-Math.pow((t - 0.62) / 0.2, 2));

                if (dark > 0.004) {
                    ctx.fillStyle = `rgba(0,0,0,${dark})`;
                    ctx.fillRect(dx, 0, dw, H);
                }

                if (shine > 0.004) {
                    ctx.fillStyle = `rgba(255,255,255,${shine})`;
                    ctx.fillRect(dx, 0, dw, H);
                }
            }
        }
    }

    return { setup, draw, dispose };
}
