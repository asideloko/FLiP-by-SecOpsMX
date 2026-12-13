# Efectos de giro de hoja (flipbook)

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
| Duración del giro | `turnMs` de cada efecto en `effects/index.js` (y el selector de velocidad) |
| Tamaño del enrollado | `rMax` en `pageCurl.js` (fracción del ancho) |
| Fuerza de sombras | gradientes en `draw()` de `pageCurl.js` |
| Sombreado del lomo | `GUTTER` en `pageCurl.js` y `.leaf-*::before` en `style.css` |
| Recorrido del dedo | `dragSpan()` en `main.js` |

Respeta `prefers-reduced-motion` (giro de 220 ms).

## Animaciones disponibles

El botón de la barra inferior (junto al zoom) abre un menú para elegir la
animación; la elección se recuerda entre sesiones (`localStorage`, clave
`flip.pageEffect`). Todas respetan el modo una página / dos páginas y el
arrastre con el dedo, porque dependen solo del progreso `p`.

| Id | Nombre | Archivo | Aspecto |
| --- | --- | --- | --- |
| `curl` | Hoja curva | `pageCurl.js` | La hoja se enrolla como un cilindro |
| `hinge` | Giro 3D | `effects/hinge.js` | Gira sobre el lomo con perspectiva y se arquea |
| `corner` | Pliegue de esquina | `effects/corner.js` | Se dobla en diagonal desde la esquina inferior |

Para añadir otra: crear `effects/<nombre>.js` que exporte `createX(canvas)`
con `{ setup, draw, dispose }` y registrarla en `effects/index.js`; el menú
se genera solo desde esa lista. `effects/shared.js` trae `makeFace()` y
`sizeCanvas()`.

## Velocidad

El mismo menú tiene un selector de velocidad (Lenta ×1.7, Normal ×1,
Rápida ×0.6) que multiplica la duración propia de cada efecto
(`turnMs` en `effects/index.js`; clave `flip.pageSpeed`). Con "quitar
animaciones" activo en Android el giro dura 700 ms base (sigue siendo visible).
