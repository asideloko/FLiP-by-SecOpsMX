/*
 * FLiP · Utilidades comunes de los efectos de giro de hoja.
 *
 * Todos los efectos (hoja curva, giro 3D, pliegue de esquina) comparten:
 *   - la preparación de "caras" (canvas del tamaño de una página),
 *   - el dimensionado del lienzo donde se dibuja el giro.
 */

export const GUTTER = 0.085;            // ancho del sombreado del lomo (fracción de la hoja)
export const BLANK_PAPER = '#f1efe9';   // reverso sin contenido
export const MAX_CANVAS_PIXELS = 6_000_000;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function makeFace(bitmap, W, H, S, spine, blank) {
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

/*
 * Dimensiona el lienzo del giro. El lomo queda en x = 0 y el borde
 * superior de la página en y = 0 (unidades CSS); `padX`/`padY` dan margen
 * (fracción de W y de H) para efectos cuya hoja sobresale de la página.
 *
 * Devuelve la escala efectiva `S` y el origen (ox, oy) dentro del lienzo.
 */
export function sizeCanvas(canvas, W, H, double, ratio, padX = 0, padY = 0) {
    const cw = 2 * W * (1 + padX);
    const ch = H * (1 + 2 * padY);

    const maxScale = Math.sqrt(MAX_CANVAS_PIXELS / (cw * ch));
    const requested = Math.min(window.devicePixelRatio || 1, ratio);
    const wanted = Math.min(requested, maxScale);

    canvas.width = Math.max(2, Math.round(cw * wanted));
    canvas.height = Math.max(1, Math.round(ch * wanted));

    canvas.style.width = `${cw}px`;
    canvas.style.height = `${ch}px`;
    canvas.style.left = `${(double ? W : 0) - W * (1 + padX)}px`;
    canvas.style.top = `${-padY * H}px`;

    return {
        S: canvas.width / cw,
        ox: W * (1 + padX),
        oy: padY * H
    };
}
