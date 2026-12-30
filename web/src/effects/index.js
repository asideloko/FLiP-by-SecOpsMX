/*
 * FLiP · Registro de efectos de giro de hoja.
 *
 * Para añadir una animación: crear `effects/<nombre>.js` que exporte una
 * función `createX(canvas)` con la interfaz { setup, draw, dispose } y
 * registrarla aquí. El menú de la interfaz se genera desde esta lista.
 */

import { createCurl } from '../pageCurl.js';
import { createHinge } from './hinge.js';
import { createCorner } from './corner.js';

export const EFFECTS = [
    {
        id: 'curl',
        label: 'Hoja curva',
        hint: 'Se enrolla como una revista',
        turnMs: 1500,
        create: createCurl
    },
    {
        id: 'hinge',
        label: 'Giro 3D',
        hint: 'Gira sobre el lomo con perspectiva',
        turnMs: 1400,
        create: createHinge
    },
    {
        id: 'corner',
        label: 'Pliegue de esquina',
        hint: 'Se dobla en diagonal desde la esquina',
        turnMs: 1500,
        create: createCorner
    }
];

export const DEFAULT_EFFECT = 'curl';

export const effectById = id =>
    EFFECTS.find(effect => effect.id === id) || EFFECTS[0];

/*
 * Velocidad del giro: multiplica la duración propia de cada efecto.
 * "Lenta" es la duración completa del efecto; las demás la acortan.
 */
export const SPEEDS = [
    { id: 'slow', label: 'Lenta', factor: 1 },
    { id: 'normal', label: 'Normal', factor: 0.6 },
    { id: 'fast', label: 'Rápida', factor: 0.35 }
];

export const DEFAULT_SPEED = 'normal';

export const speedById = id =>
    SPEEDS.find(speed => speed.id === id) || SPEEDS[1];
