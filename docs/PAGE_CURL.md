# Efecto de hoja curva (flipbook)

El giro de página se dibuja en `web/src/pageCurl.js`, sin dependencias
externas. `web/src/main.js` solo lo orquesta.

## Cómo funciona

1. Antes de cada giro, `prepareCurl()` reúne cuatro caras ya renderizadas
   por PDF.js: la cara y el reverso de la hoja que gira, y las dos
   páginas que quedan debajo.
2. `pageCurl.js` compone esas caras una sola vez y, en cada fotograma,
   copia franjas del canvas según el progreso `p` (0 = hoja a la derecha,
   1 = hoja a la izquierda).
3. La zona curva se dibuja como un cilindro con brillo y sombra; la
   página de fondo recibe la sombra proyectada.
4. Al terminar, `commitCurl()` deja las hojas estáticas con el contenido
   nuevo y oculta el lienzo en el mismo fotograma.

## Gestos

- Toque en el tercio izquierdo/derecho o botones ‹ ›: giro animado.
- Arrastre horizontal (zoom 1×): la hoja sigue al dedo. Se completa si
  se arrastró más del 35 % o con un gesto rápido; si no, vuelve atrás.

## Ajustes rápidos

| Qué | Dónde |
| --- | --- |
| Duración del giro | `TURN_MS` en `main.js` |
| Tamaño del enrollado | `rMax` en `pageCurl.js` (fracción del ancho) |
| Fuerza de sombras | gradientes en `draw()` de `pageCurl.js` |
| Sombreado del lomo | `GUTTER` en `pageCurl.js` y `.leaf-*::before` en `style.css` |
| Recorrido del dedo | `dragSpan()` en `main.js` |

Respeta `prefers-reduced-motion` (giro de 220 ms).
