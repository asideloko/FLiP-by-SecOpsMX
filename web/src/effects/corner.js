/*
 * FLiP · Pliegue de esquina
 *
 * La hoja se despega por la esquina inferior del borde libre: se dobla
 * sobre una línea diagonal que avanza hacia el lomo y se va enderezando
 * hasta quedar vertical, y la parte doblada deja ver su reverso con luz y
 * sombra sobre la página que queda debajo.
 *
 *   progreso 0 → la hoja descansa a la derecha del lomo
 *   progreso 1 → la hoja descansa a la izquierda del lomo
 *
 * Modelo: la línea de pliegue es { q : n·q = d }, con n = (cos φ, sen φ).
 * Todo lo que cae del lado n·q > d se refleja sobre esa línea.
 */

import { clamp, makeFace, sizeCanvas } from './shared.js';

const PAD_Y = 0.2;      // la parte doblada puede sobresalir por arriba
const PHI0 = 0.62;      // inclinación inicial del pliegue (rad, ~35°)

// Recorta un polígono por un semiplano; `keepAbove` conserva n·q > d.
function clipHalf(poly, n, d, keepAbove) {
    const out = [];
    const sign = keepAbove ? -1 : 1;
    const dist = q => n.x * q.x + n.y * q.y - d;

    for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const da = dist(a);
        const db = dist(b);
        const ia = sign * da <= 0;
        const ib = sign * db <= 0;

        if (ia) out.push(a);

        if (ia !== ib) {
            const t = da / (da - db);

            out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        }
    }

    return out;
}

function tracePath(ctx, poly, dx = 0, dy = 0) {
    ctx.beginPath();
    poly.forEach((q, i) => {
        if (i === 0) ctx.moveTo(q.x + dx, q.y + dy);
        else ctx.lineTo(q.x + dx, q.y + dy);
    });
    ctx.closePath();
}

export function createCorner(canvas) {
    const ctx = canvas.getContext('2d');
    let st = null;

    function setup({ W, H, double, pages, ratio = 2 }) {
        const { S, ox, oy } = sizeCanvas(canvas, W, H, double, ratio, 0, PAD_Y);

        st = {
            W, H, S, ox, oy, double,
            faces: {
                front: makeFace(pages.front, W, H, S, double ? 'right' : null, false),
                back: makeFace(pages.back, W, H, S, double ? 'left' : null, true),
                leftBase: double
                    ? makeFace(pages.leftBase, W, H, S, 'left', false)
                    : null,
                rightBase: makeFace(pages.rightBase, W, H, S, double ? 'right' : null, false)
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

        const { W, H, S, ox, oy, faces, double } = st;
        const p = clamp(progress, 0, 1);

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(S, 0, 0, S, ox * S, oy * S);

        const whole = (face, x) => {
            if (face) ctx.drawImage(face, 0, 0, face.width, face.height, x, 0, W, H);
        };

        /* Páginas de fondo. */
        if (double) whole(faces.leftBase, -W);
        whole(faces.rightBase, 0);

        /* Línea de pliegue. */
        const phi = PHI0 * (1 - p);
        const n = { x: Math.cos(phi), y: Math.sin(phi) };
        const d = (1 - p) * (W * n.x + H * n.y);

        const rect = [
            { x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }
        ];

        const frontPoly = clipHalf(rect, n, d, false);
        const flapPoly = clipHalf(rect, n, d, true);

        /* Sombra del pliegue sobre la página que queda al descubierto. */
        if (flapPoly.length >= 3 && p < 0.985) {
            const len = W * 0.11;
            const g = ctx.createLinearGradient(n.x * d, n.y * d, n.x * (d + len), n.y * (d + len));
            const vis = Math.min(1, p * 6);

            g.addColorStop(0, `rgba(0,0,0,${0.34 * vis})`);
            g.addColorStop(1, 'rgba(0,0,0,0)');

            ctx.save();
            tracePath(ctx, flapPoly);
            ctx.clip();
            ctx.fillStyle = g;
            ctx.fillRect(-W, -H, 3 * W, 3 * H);
            ctx.restore();
        }

        /* Parte de la hoja que sigue plana. */
        if (frontPoly.length >= 3 && faces.front) {
            ctx.save();
            tracePath(ctx, frontPoly);
            ctx.clip();
            ctx.drawImage(faces.front, 0, 0, faces.front.width, faces.front.height, 0, 0, W, H);
            ctx.restore();
        }

        if (flapPoly.length < 3) return;

        /* Parte doblada: reflejo de la hoja sobre la línea de pliegue. */
        const refl = flapPoly.map(q => {
            const s = n.x * q.x + n.y * q.y - d;

            return { x: q.x - 2 * s * n.x, y: q.y - 2 * s * n.y };
        });

        // Sombra que proyecta sobre lo que hay debajo.
        for (let k = 3; k >= 1; k--) {
            ctx.fillStyle = 'rgba(0,0,0,.085)';
            tracePath(ctx, refl, -n.x * k * 4.5, -n.y * k * 4.5 + k * 1.6);
            ctx.fill();
        }

        // Reverso: la textura se refleja y se coloca sobre el polígono.
        if (faces.back) {
            const nxx = n.x * n.x;
            const nyy = n.y * n.y;
            const nxy = n.x * n.y;

            ctx.save();
            tracePath(ctx, refl);
            ctx.clip();
            ctx.transform(
                -(1 - 2 * nxx), 2 * nxy,
                -2 * nxy, 1 - 2 * nyy,
                W * (1 - 2 * nxx) + 2 * d * n.x,
                -2 * nxy * W + 2 * d * n.y
            );
            ctx.drawImage(faces.back, 0, 0, faces.back.width, faces.back.height, 0, 0, W, H);
            ctx.restore();
        }

        // Luz y sombra en la parte doblada: más oscuro junto al pliegue.
        let depth = 0;

        refl.forEach(q => { depth = Math.max(depth, d - (n.x * q.x + n.y * q.y)); });

        if (depth > 1) {
            const g = ctx.createLinearGradient(n.x * d, n.y * d, n.x * (d - depth), n.y * (d - depth));
            const k = Math.min(1, depth / (W * 0.25));

            g.addColorStop(0, `rgba(0,0,0,${0.34 * k})`);
            g.addColorStop(Math.min(0.2, 0.05 + 0.1 / (depth / W + 0.2)), `rgba(0,0,0,${0.09 * k})`);
            g.addColorStop(0.34, `rgba(255,255,255,${0.15 * k})`);
            g.addColorStop(0.62, 'rgba(255,255,255,0)');
            g.addColorStop(1, `rgba(0,0,0,${0.12 * k})`);

            ctx.save();
            tracePath(ctx, refl);
            ctx.clip();
            ctx.fillStyle = g;
            ctx.fillRect(-W, -H, 3 * W, 3 * H);
            ctx.restore();
        }
    }

    return { setup, draw, dispose };
}
