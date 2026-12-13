/*
 * FLiP · Giro 3D
 *
 * La hoja gira sobre el lomo como la página de un libro real, vista con
 * perspectiva: el borde libre se acerca a la cámara (se ve más grande),
 * queda de canto a los 90° y aparece el reverso al otro lado. La hoja se
 * arquea un poco mientras gira, como papel que se resiste al aire.
 *
 * Misma interfaz que los demás efectos: setup / draw(progreso) / dispose.
 *   progreso 0 → la hoja descansa a la derecha del lomo
 *   progreso 1 → la hoja descansa a la izquierda del lomo
 */

import { clamp, makeFace, sizeCanvas } from './shared.js';

const PAD_X = 0.12;     // margen lateral del lienzo (fracción de W)
const PAD_Y = 0.2;      // margen vertical del lienzo (fracción de H)
const CAMERA = 4.2;     // distancia de la cámara, en anchos de página
const BEND = 0.3;       // arqueo máximo de la hoja (rad)

export function createHinge(canvas) {
    const ctx = canvas.getContext('2d');
    let st = null;

    function setup({ W, H, double, pages, ratio = 2 }) {
        const { S, ox, oy } = sizeCanvas(canvas, W, H, double, ratio, PAD_X, PAD_Y);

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
        const theta = Math.PI * p;
        const sinT = Math.sin(theta);

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(S, 0, 0, S, ox * S, oy * S);

        /* 1. Páginas de fondo. */
        if (double && faces.leftBase) {
            ctx.drawImage(faces.leftBase, 0, 0, faces.leftBase.width, faces.leftBase.height, -W, 0, W, H);
        }
        if (faces.rightBase) {
            ctx.drawImage(faces.rightBase, 0, 0, faces.rightBase.width, faces.rightBase.height, 0, 0, W, H);
        }

        /* 2. Geometría de la hoja: se integra el perfil franja a franja. */
        const N = clamp(Math.ceil((W * S) / 2.5), 28, 150);
        const ds = W / N;
        const Z0 = CAMERA * W;

        const xs = new Float32Array(N + 1);
        const zs = new Float32Array(N + 1);
        const angles = new Float32Array(N);

        for (let i = 0; i < N; i++) {
            const t = (i + 0.5) / N;
            const ang = theta - BEND * sinT * t;     // el borde libre se retrasa

            angles[i] = ang;
            xs[i + 1] = xs[i] + ds * Math.cos(ang);
            zs[i + 1] = zs[i] + ds * Math.sin(ang);
        }

        const kk = new Float32Array(N + 1);
        const X = new Float32Array(N + 1);
        let xMax = 0;
        let xMin = 0;

        for (let i = 0; i <= N; i++) {
            kk[i] = Z0 / Math.max(0.2 * W, Z0 - zs[i]);
            X[i] = xs[i] * kk[i];
            if (X[i] > xMax) xMax = X[i];
            if (X[i] < xMin) xMin = X[i];
        }

        /* 3. Sombra que la hoja proyecta sobre la página que queda debajo. */
        if (sinT > 0.02) {
            const reach = W * (0.1 + 0.38 * sinT);
            const onRight = X[N] >= 0;
            const x0 = onRight ? xMax : xMin;
            const x1 = onRight ? Math.min(W, x0 + reach) : Math.max(-W, x0 - reach);

            if (Math.abs(x1 - x0) > 0.5 && (onRight || double)) {
                const g = ctx.createLinearGradient(x0, 0, x1, 0);

                g.addColorStop(0, `rgba(0,0,0,${0.36 * sinT})`);
                g.addColorStop(0.4, `rgba(0,0,0,${0.13 * sinT})`);
                g.addColorStop(1, 'rgba(0,0,0,0)');

                ctx.fillStyle = g;
                ctx.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), H);
            }
        }

        /* 4. Hoja: una franja vertical por tramo, de adentro hacia afuera.
         *    Se recorta con el contorno real (trapecio en perspectiva) para
         *    que los bordes salgan limpios y sin escalones. */
        const seam = 0.6 / S;

        ctx.save();
        ctx.beginPath();
        for (let i = 0; i <= N; i++) {
            const h = H * kk[i];

            if (i === 0) ctx.moveTo(X[i], (H - h) / 2);
            else ctx.lineTo(X[i], (H - h) / 2);
        }
        for (let i = N; i >= 0; i--) {
            const h = H * kk[i];

            ctx.lineTo(X[i], (H + h) / 2);
        }
        ctx.closePath();
        ctx.clip();

        for (let i = 0; i < N; i++) {
            const front = Math.cos(angles[i]) >= 0;
            const face = front ? faces.front : faces.back;

            if (!face) continue;

            const xa = X[i];
            const xb = X[i + 1];
            const dx = Math.min(xa, xb);
            const dw = Math.abs(xb - xa);

            if (dw < 0.02) continue;

            // La franja cubre el contorno; el recorte lo ajusta.
            const h = H * Math.max(kk[i], kk[i + 1]);
            const y = (H - h) / 2;

            const sa = i * ds;
            const srcX = front ? sa : W - (sa + ds);

            ctx.drawImage(face, srcX * S, 0, ds * S, face.height, dx, y, dw + seam, h);
        }

        // Luz: la hoja se oscurece al inclinarse (una sola pasada, sin costuras).
        const dark = 0.3 * Math.pow(sinT, 1.5);

        if (dark > 0.004) {
            ctx.fillStyle = `rgba(0,0,0,${dark})`;
            ctx.fillRect(xMin - 2, -H, xMax - xMin + 4, 3 * H);
        }

        ctx.restore();

        /* 5. Filo del borde libre. */
        if (sinT > 0.03) {
            const k = kk[N];
            const h = H * k;

            ctx.fillStyle = 'rgba(0,0,0,.22)';
            ctx.fillRect(X[N] - 0.4, (H - h) / 2, 0.8, h);
        }
    }

    return { setup, draw, dispose };
}
