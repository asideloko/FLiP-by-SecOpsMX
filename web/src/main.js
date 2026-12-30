import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import './style.css';
import { createInkAnnotationData, hexToRgb, constrainToHorizontal } from './inkAnnotations.js';
import { flattenInk } from './flattenInk.js';
import { findStrokeToErase } from './inkEraser.js';
import {
    EFFECTS, DEFAULT_EFFECT, effectById,
    SPEEDS, DEFAULT_SPEED, speedById
} from './effects/index.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

const $ = id => document.getElementById(id);

/* ------------------------------------------------------------------ */
/*  Referencias al DOM                                                */
/* ------------------------------------------------------------------ */

const app = document.querySelector('.app-shell');
const fileInput = $('fileInput');
const welcome = $('welcome');
const reader = $('reader');
const message = $('message');
const stage = $('stage');
const zoomLayer = $('zoomLayer');
const book = $('book');
const controlsBar = $('controlsBar');
const topbar = document.querySelector('.topbar');

const leaf = { L: $('leafL'), R: $('leafR') };
const under = { L: $('underL'), R: $('underR') };

// Lienzo donde se dibuja la hoja curva durante el giro.
const curlCanvas = document.createElement('canvas');
curlCanvas.className = 'curl-canvas';
curlCanvas.hidden = true;
book.appendChild(curlCanvas);

const canvases = {
    leafL: leaf.L.querySelector('canvas'),
    leafR: leaf.R.querySelector('canvas'),
    underL: under.L.querySelector('canvas'),
    underR: under.R.querySelector('canvas')
};

// La capa de anotación acompaña al canvas de cada hoja visible.
const annotationLayers = new Map();
for (const key of ['leafL', 'leafR']) {
    const overlay = document.createElement('canvas');
    overlay.className = 'annotation-canvas';
    overlay.dataset.layer = key;
    leaf[key === 'leafL' ? 'L' : 'R'].appendChild(overlay);
    annotationLayers.set(key, overlay);
}

/* ------------------------------------------------------------------ */
/*  Constantes y estado                                               */
/* ------------------------------------------------------------------ */

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const BUTTON_ZOOM_STEP = 1.5;

const UI_HIDE_DELAY = 4000;      // botones flotantes en horizontal
const TAP_MAX_MOVE = 12;         // px
const TAP_MAX_TIME = 600;        // ms
const SWIPE_MIN = 50;            // px

const PDF_RANGE_CHUNK_SIZE = 256 * 1024;

const MAX_PIXELS = 10_000_000;
const MAX_DIMENSION = 8192;
const CACHE_MAX_ENTRIES = 8;
const CACHE_MAX_BYTES = 160 * 1024 * 1024;

let pdfDocument = null;
let currentPdfFile = null;
let pdfLoadingTask = null;
let annotationMode = false;
let annotationTool = null; // 'draw' o 'erase' mientras el modo de anotación está activo.
let annotationColor = '#ffeb3b';
let annotationThickness = 9;
let annotationOpacity = 0.38;
let annotationStrokes = new Map();
let annotationCounter = 0;
let activeStroke = null;
let hasAnnotations = false;
let unsavedAnnotations = false;
let pdfLoadGeneration = 0;
let numPages = 0;
let docId = 0;


// 'single' (vertical) o 'double' (horizontal, libro abierto).
let mode = 'single';
let isLandscape = false;

// Primera página de lo que se está viendo.
let currentPage = 1;

let busy = false;
let pendingLayout = false;
let jumpOpen = false;

let zoom = 1;
let panX = 0;
let panY = 0;
let renderZoom = 1;

// Proporción de referencia (página 1) y medidas calculadas.
let refAspect = 1 / 1.4142;
let layout = { stageW: 0, stageH: 0, slotW: 0, slotH: 0, bookW: 0, bookH: 0 };
let lastSignature = '';

const pageSizes = new Map();
const bitmapCache = new Map();
const inflight = new Map();
let cacheBytes = 0;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

class LocalFileRangeTransport extends pdfjsLib.PDFDataRangeTransport {
    constructor(file, initialData) {
        super(file.size, initialData, initialData.byteLength >= file.size);
        this.file = file;
        this.cancelled = false;
    }

    requestDataRange(begin, end) {
        if (this.cancelled) return;

        const start = Math.max(0, begin);
        const finish = Math.min(this.file.size, end);
        if (finish <= start) return;

        this.file.slice(start, finish).arrayBuffer().then(buffer => {
            if (!this.cancelled) {
                this.onDataRange(start, new Uint8Array(buffer));
            }
        }).catch(() => {
            this.abort();
        });
    }

    abort() {
        this.cancelled = true;
        super.abort();
    }
}

// Los avisos se retiran solos; los de una tarea en curso usan { sticky: true }.
let messageTimer = 0;

function showMessage(text = '', isError = false, { sticky = false } = {}) {
    clearTimeout(messageTimer);
    if (text && !sticky) {
        messageTimer = setTimeout(() => showMessage(''), isError ? 5000 : 2500);
    }
    message.textContent = text;
    message.classList.toggle('error', isError);
    message.classList.toggle('visible', Boolean(text));
}

function isLegalOpen() {
    const panel = document.getElementById('flipLegalPanel');
    return Boolean(panel) && !panel.hidden;
}

/* ------------------------------------------------------------------ */
/*  Modelo de vistas (una página / libro abierto)                     */
/* ------------------------------------------------------------------ */

// En libro abierto la portada va sola a la derecha, después
// (2,3), (4,5)… y, si el total es par, la última página queda sola.
function normalize(page) {
    page = clamp(page, 1, Math.max(1, numPages));

    if (mode === 'double' && page > 1 && page % 2 === 1) {
        return page - 1;
    }

    return page;
}

function viewPages(page) {
    if (mode === 'single') {
        return { left: null, right: page };
    }

    if (page === 1) {
        return { left: null, right: 1 };
    }

    return {
        left: page,
        right: page + 1 <= numPages ? page + 1 : null
    };
}

function nextStart(page) {
    if (mode === 'single') return page + 1;
    return page === 1 ? 2 : page + 2;
}

function prevStart(page) {
    if (mode === 'single') return page - 1;
    return page <= 3 ? Math.max(1, page - 1) : page - 2;
}

function hasNext() {
    return Boolean(pdfDocument) && nextStart(currentPage) <= numPages;
}

function hasPrev() {
    return Boolean(pdfDocument) && currentPage > 1;
}

function pageLabel() {
    const { left, right } = viewPages(currentPage);

    if (left && right) return `${left}–${right}`;
    return String(left || right);
}

/* ------------------------------------------------------------------ */
/*  Medidas                                                           */
/* ------------------------------------------------------------------ */

function computeLayout() {
    const stageW = stage.clientWidth;
    const stageH = stage.clientHeight;

    const slots = mode === 'double' ? 2 : 1;

    let slotH = Math.min(stageH, stageW / (slots * refAspect));
    slotH = Math.max(1, Math.floor(slotH));

    const slotW = Math.max(1, Math.floor(slotH * refAspect));
    const bookW = slotW * slots;
    const bookH = slotH;

    layout = { stageW, stageH, slotW, slotH, bookW, bookH };

    zoomLayer.style.width = `${bookW}px`;
    zoomLayer.style.height = `${bookH}px`;
    zoomLayer.style.left = `${(stageW - bookW) / 2}px`;
    zoomLayer.style.top = `${(stageH - bookH) / 2}px`;

    const double = mode === 'double';

    const place = (element, left, visible) => {
        element.hidden = !visible;
        element.style.left = `${left}px`;
        element.style.width = `${slotW}px`;
        element.style.height = `${slotH}px`;
    };

    place(under.L, 0, double);
    place(leaf.L, 0, double);
    place(under.R, double ? slotW : 0, true);
    place(leaf.R, double ? slotW : 0, true);
}

/* ------------------------------------------------------------------ */
/*  Renderizado de páginas (PDF.js) con caché de mapas de bits        */
/* ------------------------------------------------------------------ */

async function pageBase(number, documentRef, token) {
    const isCurrentDocument = () => token === docId && documentRef === pdfDocument;
    const cached = isCurrentDocument() ? pageSizes.get(number) : null;
    if (cached) return cached;

    const page = await documentRef.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const size = { w: viewport.width, h: viewport.height };

    // Una lectura antigua no debe contaminar la caché del documento nuevo.
    if (isCurrentDocument()) pageSizes.set(number, size);
    return size;
}

function renderRatio(cssW, cssH) {
    const device = window.devicePixelRatio || 1;

    return Math.max(0.5, Math.min(
        device * renderZoom,
        Math.sqrt(MAX_PIXELS / (cssW * cssH)),
        MAX_DIMENSION / cssW,
        MAX_DIMENSION / cssH
    ));
}

function storeBitmap(key, canvas) {
    bitmapCache.set(key, canvas);
    cacheBytes += canvas.width * canvas.height * 4;

    while (
        bitmapCache.size > 2 &&
        (bitmapCache.size > CACHE_MAX_ENTRIES || cacheBytes > CACHE_MAX_BYTES)
    ) {
        const [oldKey, oldCanvas] = bitmapCache.entries().next().value;
        bitmapCache.delete(oldKey);
        cacheBytes -= oldCanvas.width * oldCanvas.height * 4;
    }
}

function clearBitmapCache() {
    bitmapCache.clear();
    inflight.clear();
    cacheBytes = 0;
}

async function renderBitmap(number, fit, ratio, token, documentRef) {
    const page = await documentRef.getPage(number);

    try {
        const pixelScale = fit.scale * ratio;
        const viewport = page.getViewport({ scale: pixelScale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));

        const context = canvas.getContext('2d', { alpha: false });

        await page.render({
            canvasContext: context,
            viewport,
            background: 'rgb(255,255,255)'
        }).promise;

        canvas._cssW = fit.cssW;
        canvas._cssH = fit.cssH;
        canvas._token = token;

        return canvas;
    } finally {
        page.cleanup();
    }
}

async function getBitmap(number) {
    if (!number || !pdfDocument) return null;

    const token = docId;
    const documentRef = pdfDocument;
    const base = await pageBase(number, documentRef, token);
    if (token !== docId || documentRef !== pdfDocument) return null;

    const scale = Math.min(layout.slotW / base.w, layout.slotH / base.h);
    const fit = {
        scale,
        cssW: Math.max(1, Math.round(base.w * scale)),
        cssH: Math.max(1, Math.round(base.h * scale))
    };

    const ratio = renderRatio(fit.cssW, fit.cssH);
    const pxW = Math.round(base.w * scale * ratio);
    const pxH = Math.round(base.h * scale * ratio);
    const key = `${token}:${number}:${pxW}x${pxH}`;

    const cached = bitmapCache.get(key);
    if (cached) {
        bitmapCache.delete(key);
        bitmapCache.set(key, cached);
        return cached;
    }

    let promise = inflight.get(key);

    if (!promise) {
        promise = renderBitmap(number, fit, ratio, token, documentRef)
            .then(canvas => {
                if (token !== docId || documentRef !== pdfDocument) return null;
                storeBitmap(key, canvas);
                return canvas;
            })
            .finally(() => inflight.delete(key));

        inflight.set(key, promise);
    }

    return promise;
}

const paintTokens = new WeakMap();

function bump(canvas) {
    const value = (paintTokens.get(canvas) || 0) + 1;
    paintTokens.set(canvas, value);
    return value;
}

// Copia síncrona de un mapa de bits ya renderizado a un canvas visible.
function blit(canvas, bitmap) {
    bump(canvas);

    if (!bitmap) {
        canvas.style.display = 'none';
        canvas.width = 1;
        canvas.height = 1;
        return;
    }

    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);

    canvas.style.display = 'block';
    canvas.style.width = `${bitmap._cssW}px`;
    canvas.style.height = `${bitmap._cssH}px`;
    canvas.style.left = `${(layout.slotW - bitmap._cssW) / 2}px`;
    canvas.style.top = `${(layout.slotH - bitmap._cssH) / 2}px`;
}

async function paint(canvas, number) {
    const token = bump(canvas);

    if (!number) {
        blit(canvas, null);
        return;
    }

    try {
        const bitmap = await getBitmap(number);

        if (paintTokens.get(canvas) !== token) return;
        blit(canvas, bitmap);
    } catch (error) {
        if (error?.name !== 'RenderingCancelledException' &&
            error?.name !== 'AbortException') {
            showMessage('No se pudo representar una página del documento.', true);
        }
    }
}

async function repaintView() {
    const { left, right } = viewPages(currentPage);

    await Promise.all([
        paint(canvases.leafL, mode === 'double' ? left : null),
        paint(canvases.leafR, right)
    ]);
    await refreshAnnotationLayers();
}

function pageForLayer(key) {
    const visible = viewPages(currentPage);
    return key === 'leafL' ? (mode === 'double' ? visible.left : null) : visible.right;
}

function overlayContext(overlay, baseCanvas) {
    const cssW = Number.parseFloat(baseCanvas.style.width) || 1;
    const cssH = Number.parseFloat(baseCanvas.style.height) || 1;
    const ratioX = overlay.width / cssW;
    const ratioY = overlay.height / cssH;
    const context = overlay.getContext('2d');
    context.setTransform(ratioX, 0, 0, ratioY, 0, 0);
    context.clearRect(0, 0, cssW, cssH);
    return { context, cssW, cssH };
}

async function redrawAnnotationLayer(key) {
    const overlay = annotationLayers.get(key);
    const baseCanvas = canvases[key];
    const pageNumber = pageForLayer(key);
    if (!overlay || !baseCanvas || !pageNumber || baseCanvas.style.display === 'none') {
        if (overlay) overlay.hidden = true;
        return;
    }

    overlay.hidden = false;
    overlay.width = Math.max(1, baseCanvas.width);
    overlay.height = Math.max(1, baseCanvas.height);
    overlay.style.width = baseCanvas.style.width;
    overlay.style.height = baseCanvas.style.height;
    overlay.style.left = baseCanvas.style.left;
    overlay.style.top = baseCanvas.style.top;
    overlay.style.pointerEvents = annotationMode ? 'auto' : 'none';

    const { context, cssW, cssH } = overlayContext(overlay, baseCanvas);
    const strokes = annotationStrokes.get(pageNumber) || [];
    if (!strokes.length && !(activeStroke?.pageNumber === pageNumber)) return;

    const documentRef = pdfDocument;
    const documentToken = docId;
    const page = await documentRef.getPage(pageNumber);
    if (documentToken !== docId || documentRef !== pdfDocument) return;
    const viewport = page.getViewport({ scale: 1 });
    const drawPoints = (points, color, opacity, thickness) => {
        if (!points || points.length < 4) return;
        context.save();
        context.strokeStyle = color;
        context.globalAlpha = opacity;
        context.lineWidth = thickness;
        context.lineCap = 'round';
        context.lineJoin = 'round';
        context.beginPath();
        for (let i = 0; i < points.length; i += 2) {
            const [vx, vy] = viewport.convertToViewportPoint(points[i], points[i + 1]);
            const x = vx * cssW / viewport.width;
            const y = vy * cssH / viewport.height;
            if (i === 0) context.moveTo(x, y); else context.lineTo(x, y);
        }
        context.stroke();
        context.restore();
    };

    for (const stroke of strokes) {
        drawPoints(stroke.points, stroke.color, stroke.opacity,
            stroke.thickness * cssW / viewport.width);
    }

    if (activeStroke?.pageNumber === pageNumber && activeStroke.displayPoints.length) {
        context.save();
        context.strokeStyle = activeStroke.color;
        context.globalAlpha = activeStroke.opacity;
        context.lineWidth = activeStroke.thickness;
        context.lineCap = 'round';
        context.lineJoin = 'round';
        context.beginPath();
        activeStroke.displayPoints.forEach((point, index) => {
            if (index === 0) context.moveTo(point.x, point.y);
            else context.lineTo(point.x, point.y);
        });
        context.stroke();
        context.restore();
    }
}

async function refreshAnnotationLayers() {
    if (!pdfDocument) return;
    await Promise.all(['leafL', 'leafR'].map(redrawAnnotationLayer));
}

async function eraseAnnotationAt(pageNumber, displayPoint, baseCanvas) {
    const documentRef = pdfDocument;
    const documentToken = docId;
    if (!documentRef) return;
    const strokes = annotationStrokes.get(pageNumber) || [];
    if (!strokes.length) return;

    const page = await documentRef.getPage(pageNumber);
    if (documentToken !== docId || documentRef !== pdfDocument) return;
    const viewport = page.getViewport({ scale: 1 });
    const rect = baseCanvas.getBoundingClientRect();
    const cssW = Number.parseFloat(baseCanvas.style.width) || rect.width;
    const cssH = Number.parseFloat(baseCanvas.style.height) || rect.height;
    const projectPoint = (pdfX, pdfY) => {
        const [viewX, viewY] = viewport.convertToViewportPoint(pdfX, pdfY);
        return { x: viewX * cssW / viewport.width, y: viewY * cssH / viewport.height };
    };
    const index = findStrokeToErase(strokes, displayPoint, projectPoint, 20);
    if (index < 0) {
        showMessage('No hay un trazo cerca para borrar.');
        return;
    }

    const [removed] = strokes.splice(index, 1);
    if (removed?.key) {
        documentRef.annotationStorage.remove(`pdfjs_internal_editor_${removed.key}`);
    }
    if (strokes.length) annotationStrokes.set(pageNumber, strokes);
    else annotationStrokes.delete(pageNumber);
    hasAnnotations = [...annotationStrokes.values()].some(items => items.length > 0);
    inkSaveButton.hidden = !hasAnnotations;
    unsavedAnnotations = hasAnnotations;
    showMessage('Trazo borrado.');
    await refreshAnnotationLayers();
}

function clientPointForOverlay(event, overlay, baseCanvas) {
    const rect = baseCanvas.getBoundingClientRect();
    const cssW = Number.parseFloat(baseCanvas.style.width) || rect.width;
    const cssH = Number.parseFloat(baseCanvas.style.height) || rect.height;
    return {
        x: clamp((event.clientX - rect.left) * cssW / rect.width, 0, cssW),
        y: clamp((event.clientY - rect.top) * cssH / rect.height, 0, cssH)
    };
}

function attachAnnotationEvents(key, overlay) {
    const baseCanvas = canvases[key];
    overlay.addEventListener('pointerdown', event => {
        if (!annotationMode || !pdfDocument || busy || !event.isPrimary) return;
        event.preventDefault();
        event.stopPropagation();
        const pageNumber = pageForLayer(key);
        if (!pageNumber) return;
        const point = clientPointForOverlay(event, overlay, baseCanvas);
        if (annotationTool === 'erase') {
            eraseAnnotationAt(pageNumber, point, baseCanvas).catch(() => {
                showMessage('No se pudo borrar el trazo.', true);
            });
            return;
        }
        activeStroke = {
            pageNumber, pointerId: event.pointerId, color: annotationColor,
            opacity: annotationOpacity, thickness: annotationThickness,
            displayPoints: [point]
        };
        overlay.setPointerCapture(event.pointerId);
        redrawAnnotationLayer(key).catch(() => {});
    });

    overlay.addEventListener('pointermove', event => {
        if (!annotationMode || !activeStroke || activeStroke.pointerId !== event.pointerId) return;
        event.preventDefault();
        event.stopPropagation();
        const rawPoint = clientPointForOverlay(event, overlay, baseCanvas);
        const point = constrainToHorizontal(activeStroke.displayPoints[0], rawPoint);
        const previous = activeStroke.displayPoints.at(-1);
        if (Math.abs(point.x - previous.x) < 1.2) return;
        activeStroke.displayPoints.push(point);
        redrawAnnotationLayer(key).catch(() => {});
    });

    const finishStroke = async event => {
        if (!activeStroke || activeStroke.pointerId !== event.pointerId) return;
        event.preventDefault();
        event.stopPropagation();
        const stroke = activeStroke;
        activeStroke = null;
        if (stroke.displayPoints.length >= 2) {
            try {
                const documentRef = pdfDocument;
                const documentToken = docId;
                const page = await documentRef.getPage(stroke.pageNumber);
                if (documentToken !== docId || documentRef !== pdfDocument) return;
                const viewport = page.getViewport({ scale: 1 });
                const rect = baseCanvas.getBoundingClientRect();
                const cssW = Number.parseFloat(baseCanvas.style.width) || rect.width;
                const cssH = Number.parseFloat(baseCanvas.style.height) || rect.height;
                const points = [];
                for (const point of stroke.displayPoints) {
                    const [pdfX, pdfY] = viewport.convertToPdfPoint(
                        point.x * viewport.width / cssW,
                        point.y * viewport.height / cssH
                    );
                    points.push(pdfX, pdfY);
                }
                const thicknessPdf = stroke.thickness * viewport.width / cssW;
                const saved = {
                    points, color: stroke.color, opacity: stroke.opacity,
                    thickness: thicknessPdf, key: `flip-ink-${docId}-${++annotationCounter}`
                };
                const list = annotationStrokes.get(stroke.pageNumber) || [];
                list.push(saved);
                annotationStrokes.set(stroke.pageNumber, list);
                const data = createInkAnnotationData({
                    pageIndex: stroke.pageNumber - 1, points,
                    color: hexToRgb(stroke.color), opacity: stroke.opacity,
                    thickness: thicknessPdf, rotation: viewport.rotation
                });
                documentRef.annotationStorage.setValue(
                    `pdfjs_internal_editor_${saved.key}`, data
                );
                hasAnnotations = true;
                unsavedAnnotations = true;
                $('inkSaveButton').hidden = false;
                showMessage('Resaltado agregado. Guarda una copia para conservarlo.');
            } catch (error) {
                showMessage('No se pudo registrar el resaltado en esta página.', true);
            }
        }
        await refreshAnnotationLayers();
    };

    overlay.addEventListener('pointerup', finishStroke);
    overlay.addEventListener('pointercancel', finishStroke);
}

for (const [key, overlay] of annotationLayers) attachAnnotationEvents(key, overlay);

// Deja listas en caché las páginas de las vistas vecinas.
function warmNeighbors() {
    if (!pdfDocument || renderZoom !== 1) return;

    const wanted = [];

    if (hasNext()) {
        const view = viewPages(nextStart(currentPage));
        wanted.push(view.left, view.right);
    }

    if (hasPrev()) {
        const view = viewPages(prevStart(currentPage));
        wanted.push(view.left, view.right);
    }

    wanted.filter(Boolean).forEach(number => {
        getBitmap(number).catch(() => {});
    });
}

/* ------------------------------------------------------------------ */
/*  Botones: estado                                                   */
/* ------------------------------------------------------------------ */

const zoomOutButton = $('zoomOutButton');
const zoomInButton = $('zoomInButton');
const zoomResetButton = $('zoomResetButton');
const zoomValue = $('zoomValue');

const inkButton = $('inkButton');
const inkEraseButton = $('inkEraseButton');
const inkTools = $('inkTools');
const inkColorInput = $('inkColor');
const inkThicknessInput = $('inkThickness');
const inkSaveButton = $('inkSaveButton');

function setAnnotationMode(enabled, tool = 'draw') {
    annotationMode = Boolean(enabled && pdfDocument);
    annotationTool = annotationMode ? tool : null;
    activeStroke = null;
    const drawing = annotationMode && annotationTool === 'draw';
    const erasing = annotationMode && annotationTool === 'erase';
    inkButton.setAttribute('aria-pressed', String(drawing));
    inkButton.setAttribute('aria-label', drawing ? 'Desactivar resaltador' : 'Activar resaltador');
    inkEraseButton.setAttribute('aria-pressed', String(erasing));
    inkEraseButton.setAttribute('aria-label', erasing ? 'Desactivar borrador' : 'Activar borrador');
    inkTools.hidden = !drawing;
    app.classList.toggle('annotation-mode', annotationMode);
    app.classList.toggle('annotation-erase-mode', erasing);
    if (annotationMode) {
        clearTimeout(uiTimer);
        app.classList.remove('ui-hidden');
        closeEffectMenu();
    } else {
        restartUITimer();
    }
    updateControls();
    refreshAnnotationLayers().catch(() => {});
}

inkButton.addEventListener('click', () => {
    if (annotationMode && annotationTool === 'draw') setAnnotationMode(false);
    else setAnnotationMode(true, 'draw');
});
inkEraseButton.addEventListener('click', () => {
    if (annotationMode && annotationTool === 'erase') setAnnotationMode(false);
    else setAnnotationMode(true, 'erase');
});
inkColorInput.addEventListener('input', () => { annotationColor = inkColorInput.value; });
inkThicknessInput.addEventListener('input', () => { annotationThickness = Number(inkThicknessInput.value); });

function savePdfThroughAndroid(bytes, filename) {
    const bridge = window.flipNative;
    if (!bridge?.postMessage || !bridge?.addEventListener) {
        return Promise.reject(new Error('Native save channel unavailable'));
    }

    return new Promise((resolve, reject) => {
        let settled = false;
        let sending = false;
        const timeout = setTimeout(() => {
            try { bridge.postMessage(JSON.stringify({ type: 'save-abort' })); } catch { /* best effort */ }
            finish(new Error('Save timed out'));
        }, 10 * 60 * 1000);
        const cleanup = () => {
            clearTimeout(timeout);
            bridge.removeEventListener('message', onMessage);
        };
        const finish = error => {
            if (settled) return;
            settled = true;
            cleanup();
            if (error) reject(error); else resolve();
        };
        const onMessage = async event => {
            const status = event.data;
            if (status === 'ready' && !sending) {
                sending = true;
                try {
                    const chunkSize = 48 * 1024;
                    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
                        const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
                        let binary = '';
                        for (let index = 0; index < chunk.length; index++) {
                            binary += String.fromCharCode(chunk[index]);
                        }
                        bridge.postMessage(JSON.stringify({
                            type: 'save-chunk', data: btoa(binary)
                        }));
                    }
                    bridge.postMessage(JSON.stringify({ type: 'save-finish' }));
                } catch (error) {
                    bridge.postMessage(JSON.stringify({ type: 'save-abort' }));
                    finish(error);
                }
            } else if (status === 'complete') {
                finish();
            } else if (status === 'cancelled') {
                finish(new Error('Save cancelled'));
            } else if (typeof status === 'string' && status.startsWith('error:')) {
                finish(new Error(status));
            }
        };
        bridge.addEventListener('message', onMessage);
        try {
            bridge.postMessage(JSON.stringify({
                type: 'save-start', filename, size: bytes.byteLength
            }));
        } catch (error) {
            finish(error);
        }
    });
}

async function saveAnnotatedCopy() {
    if (!pdfDocument || !hasAnnotations) return;
    if (typeof pdfDocument.saveDocument !== 'function') {
        showMessage('Esta versión de PDF.js no permite guardar anotaciones.', true);
        return;
    }
    inkSaveButton.disabled = true;
    // Si se dibuja o borra mientras se guarda, el documento sigue pendiente.
    const revision = JSON.stringify([...annotationStrokes]);
    const savedDocId = docId;
    showMessage('Generando copia PDF con los resaltados…', false, { sticky: true });
    try {
        let bytes;
        try {
            bytes = await flattenInk(await currentPdfFile.arrayBuffer(), annotationStrokes);
        } catch (error) {
            // PDF cifrado o no compatible: se conserva como anotación.
            console.warn('flattenInk:', error);
            bytes = await pdfDocument.saveDocument();
        }
        const originalName = currentPdfFile?.name || 'documento.pdf';
        const baseName = originalName.replace(/\.pdf$/i, '');
        const outputName = `${baseName}_anotado.pdf`;
        if (window.flipNative?.postMessage) {
            await savePdfThroughAndroid(bytes, outputName);
        } else {
            const blob = new Blob([bytes], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = outputName;
            anchor.style.display = 'none';
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
        }
        if (savedDocId === docId && revision === JSON.stringify([...annotationStrokes])) {
            unsavedAnnotations = false;
        }
        showMessage('Copia anotada generada. El PDF original permanece intacto.');
    } catch (error) {
        if (error?.message === 'Save cancelled') {
            showMessage('Guardado cancelado.');
        } else {
            console.error('saveAnnotatedCopy:', error);
            showMessage('No se pudo generar la copia anotada. El original no se modificó.', true);
        }
    } finally {
        inkSaveButton.disabled = false;
    }
}

inkSaveButton.addEventListener('click', saveAnnotatedCopy);

function updateZoomControls() {
    zoomValue.textContent = `${Math.round(zoom * 100)}%`;
    zoomOutButton.disabled = zoom <= MIN_ZOOM + 0.001;
    zoomInButton.disabled = zoom >= MAX_ZOOM - 0.001;
    zoomResetButton.disabled = zoom <= MIN_ZOOM + 0.001;
}

function updateControls() {
    const loaded = Boolean(pdfDocument);

    $('pageNumber').textContent = loaded ? pageLabel() : '–';
    $('pageCount').textContent = loaded ? numPages : '0';

    $('prevButton').disabled = busy || annotationMode || !hasPrev();
    $('nextButton').disabled = busy || annotationMode || !hasNext();
    $('pageButton').disabled = !loaded || annotationMode;
    $('inkButton').disabled = !loaded || busy;
    $('inkEraseButton').disabled = !loaded || busy;
    $('effectButton').disabled = annotationMode;
    $('openButton').disabled = busy;
    $('welcomeOpenButton').disabled = busy;
    $('changeFileButton').disabled = busy;

    updateZoomControls();
}

/* ------------------------------------------------------------------ */
/*  Botones flotantes en horizontal                                   */
/* ------------------------------------------------------------------ */

let uiTimer = 0;
let effectMenuOpen = false;   // menú de animaciones (ver más abajo)

function hideUI() {
    if (isLandscape && pdfDocument && !annotationMode && !jumpOpen && !isLegalOpen() && !effectMenuOpen) {
        app.classList.add('ui-hidden');
    }
}

function restartUITimer() {
    clearTimeout(uiTimer);

    if (!isLandscape || !pdfDocument || annotationMode || jumpOpen || isLegalOpen() || effectMenuOpen) return;

    uiTimer = setTimeout(hideUI, UI_HIDE_DELAY);
}

function showUI() {
    app.classList.remove('ui-hidden');
    restartUITimer();
}

function toggleUI() {
    if (app.classList.contains('ui-hidden')) {
        showUI();
    } else {
        clearTimeout(uiTimer);
        hideUI();
    }
}

function syncUIWithOrientation() {
    if (isLandscape) {
        showUI();
    } else {
        clearTimeout(uiTimer);
        app.classList.remove('ui-hidden');
    }
}

// Tocar un botón visible mantiene la barra a la vista.
[controlsBar, topbar].forEach(element => {
    element.addEventListener('pointerdown', restartUITimer, { capture: true });
});

/* ------------------------------------------------------------------ */
/*  Zoom tipo lupa                                                    */
/* ------------------------------------------------------------------ */

let settleTimer = 0;
let smoothTimer = 0;

function applyTransform() {
    zoomLayer.style.transform =
        `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;
}

function clampPan() {
    const maxX = Math.max(0, (layout.bookW * zoom - layout.stageW) / 2);
    const maxY = Math.max(0, (layout.bookH * zoom - layout.stageH) / 2);

    panX = clamp(panX, -maxX, maxX);
    panY = clamp(panY, -maxY, maxY);
}

function setSmooth(enabled) {
    clearTimeout(smoothTimer);
    zoomLayer.classList.toggle('smooth', enabled);

    if (enabled) {
        smoothTimer = setTimeout(
            () => zoomLayer.classList.remove('smooth'), 260
        );
    }
}

function stagePoint(clientX, clientY) {
    const rect = stage.getBoundingClientRect();

    return {
        x: clientX - rect.left - rect.width / 2,
        y: clientY - rect.top - rect.height / 2
    };
}

// Amplía manteniendo fijo el punto (clientX, clientY): ese es el foco.
function zoomAt(nextZoom, clientX, clientY, smooth = false) {
    nextZoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);

    const point = stagePoint(clientX, clientY);
    const anchorX = (point.x - panX) / zoom;
    const anchorY = (point.y - panY) / zoom;

    zoom = nextZoom;
    panX = point.x - anchorX * zoom;
    panY = point.y - anchorY * zoom;

    if (zoom <= MIN_ZOOM + 0.001) {
        zoom = MIN_ZOOM;
        panX = 0;
        panY = 0;
    }

    clampPan();
    setSmooth(smooth);
    applyTransform();
    updateZoomControls();
    scheduleSettle(smooth ? 280 : 160);
}

function stageCenter() {
    const rect = stage.getBoundingClientRect();

    return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2
    };
}

function changeZoom(factor) {
    if (!pdfDocument || busy) return;

    const center = stageCenter();
    zoomAt(zoom * factor, center.x, center.y, true);
}

function resetZoom(smooth = true) {
    if (zoom === 1 && panX === 0 && panY === 0) return;

    zoom = 1;
    panX = 0;
    panY = 0;

    setSmooth(smooth);
    applyTransform();
    updateZoomControls();
    scheduleSettle(smooth ? 280 : 0);
}

function scheduleSettle(delay) {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settleZoom, delay);
}

// Al terminar el gesto, vuelve a renderizar con la nitidez que pide el zoom.
async function settleZoom() {
    if (!pdfDocument || busy) return;

    const target = zoom <= MIN_ZOOM + 0.001
        ? 1
        : Math.min(MAX_ZOOM, Math.ceil(zoom * 2) / 2);

    if (target === renderZoom) return;

    renderZoom = target;
    await repaintView();
}

zoomOutButton.addEventListener('click', () => changeZoom(1 / BUTTON_ZOOM_STEP));
zoomInButton.addEventListener('click', () => changeZoom(BUTTON_ZOOM_STEP));
zoomResetButton.addEventListener('click', () => resetZoom(true));

/* ------------------------------------------------------------------ */
/*  Menú de animaciones de giro                                       */
/* ------------------------------------------------------------------ */

const effectWrap = $('effectWrap');
const effectButton = $('effectButton');
const effectMenu = $('effectMenu');

function renderEffectMenu() {
    effectMenu.textContent = '';

    EFFECTS.forEach(effect => {
        const option = document.createElement('button');
        const selected = effect.id === selectedEffect;

        option.type = 'button';
        option.className = 'effect-option';
        option.dataset.effect = effect.id;
        option.setAttribute('role', 'menuitemradio');
        option.setAttribute('aria-checked', String(selected));

        const mark = document.createElement('span');
        mark.className = 'effect-mark';
        mark.setAttribute('aria-hidden', 'true');

        const text = document.createElement('span');
        text.className = 'effect-text';

        const name = document.createElement('span');
        name.className = 'effect-name';
        name.textContent = effect.label;

        const hint = document.createElement('span');
        hint.className = 'effect-hint';
        hint.textContent = effect.hint;

        text.append(name, hint);
        option.append(mark, text);
        effectMenu.appendChild(option);
    });

    const row = document.createElement('div');
    row.className = 'speed-row';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Velocidad del giro');

    const caption = document.createElement('span');
    caption.className = 'speed-caption';
    caption.textContent = 'Velocidad';
    row.appendChild(caption);

    SPEEDS.forEach(speed => {
        const button = document.createElement('button');

        button.type = 'button';
        button.className = 'speed-option';
        button.dataset.speed = speed.id;
        button.setAttribute('role', 'menuitemradio');
        button.setAttribute('aria-checked', String(speed.id === selectedSpeed));
        button.textContent = speed.label;
        row.appendChild(button);
    });

    effectMenu.appendChild(row);
}

function openEffectMenu() {
    renderEffectMenu();
    effectMenuOpen = true;
    effectMenu.hidden = false;
    effectButton.setAttribute('aria-expanded', 'true');

    // Mientras el menú está abierto, la barra no se oculta sola.
    clearTimeout(uiTimer);
    app.classList.remove('ui-hidden');
}

function closeEffectMenu() {
    if (!effectMenuOpen) return;

    effectMenuOpen = false;
    effectMenu.hidden = true;
    effectButton.setAttribute('aria-expanded', 'false');
    restartUITimer();
}

effectButton.addEventListener('click', () => {
    if (effectMenuOpen) {
        closeEffectMenu();
    } else {
        openEffectMenu();
    }
});

effectMenu.addEventListener('click', event => {
    const speed = event.target.closest('.speed-option');

    if (speed) {
        selectedSpeed = speedById(speed.dataset.speed).id;
        saveSpeedId(selectedSpeed);
        updateTurnDuration();
        closeEffectMenu();
        return;
    }

    const option = event.target.closest('.effect-option');

    if (!option) return;

    selectedEffect = effectById(option.dataset.effect).id;
    saveEffectId(selectedEffect);
    closeEffectMenu();
});

// Tocar fuera del menú lo cierra (y ese toque no pasa de página).
document.addEventListener('pointerdown', event => {
    if (effectMenuOpen && !effectWrap.contains(event.target)) {
        closeEffectMenu();
        swallowTapUntil = Date.now() + 450;
    }
}, true);

window.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeEffectMenu();
});

/* ------------------------------------------------------------------ */
/*  Cambio de página: hoja curva tipo revista (ver pageCurl.js)       */
/* ------------------------------------------------------------------ */

/*
 * El efecto de giro es intercambiable (ver effects/index.js). El motor
 * activo se resuelve al preparar cada giro, de modo que cambiar de
 * animación nunca interrumpe un giro o un arrastre en curso.
 */
const EFFECT_KEY = 'flip.pageEffect';

function loadEffectId() {
    try {
        const saved = localStorage.getItem(EFFECT_KEY);
        if (EFFECTS.some(effect => effect.id === saved)) return saved;
    } catch (error) { /* sin almacenamiento: se usa la animación por defecto */ }

    return DEFAULT_EFFECT;
}

function saveEffectId(id) {
    try {
        localStorage.setItem(EFFECT_KEY, id);
    } catch (error) { /* la preferencia simplemente no se recuerda */ }
}

const SPEED_KEY = 'flip.pageSpeed';

function loadSpeedId() {
    try {
        const saved = localStorage.getItem(SPEED_KEY);
        if (SPEEDS.some(speed => speed.id === saved)) return saved;
    } catch (error) { /* sin almacenamiento: velocidad normal */ }

    return DEFAULT_SPEED;
}

function saveSpeedId(id) {
    try {
        localStorage.setItem(SPEED_KEY, id);
    } catch (error) { /* la preferencia simplemente no se recuerda */ }
}

let selectedEffect = loadEffectId();
let selectedSpeed = loadSpeedId();

// Con "quitar animaciones" activo en Android el giro se acorta, pero
// sigue siendo visible: el giro es la función principal de la app.
const REDUCED_TURN_MS = 700;

function updateTurnDuration() {
    const base = REDUCED_MOTION ? REDUCED_TURN_MS : effectById(selectedEffect).turnMs;

    TURN_MS = Math.round(base * speedById(selectedSpeed).factor);
}
let engine = null;
let engineId = '';

function useSelectedEffect() {
    if (engine && engineId === selectedEffect) return;

    if (engine) engine.dispose();

    const definition = effectById(selectedEffect);

    engine = definition.create(curlCanvas);
    engineId = definition.id;
}

const curl = {
    setup(options) {
        useSelectedEffect();
        updateTurnDuration();
        engine.setup(options);
    },
    draw(progress) {
        if (engine) engine.draw(progress);
    },
    dispose() {
        if (engine) engine.dispose();
    }
};

const REDUCED_MOTION = Boolean(
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

let TURN_MS = 1500;   // se recalcula en cada giro (efecto y velocidad elegidos)
const DRAG_START = 12;       // px antes de empezar a arrastrar la hoja
const FLICK_SPEED = 0.45;    // px/ms para completar con un gesto rápido

// Curva cuadrática: reparte el movimiento a lo largo de todo el giro.
const easeInOut = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const easeOut = t => 1 - Math.pow(1 - t, 3);

function hideCurl() {
    book.classList.remove('curling');
    curlCanvas.hidden = true;
    curl.dispose();
}

function showCurl(progress) {
    curl.draw(progress);
    curlCanvas.hidden = false;
    book.classList.add('curling');
}

/*
 * Reúne las cuatro caras que intervienen en el giro:
 *   front     → cara delantera de la hoja que gira
 *   back      → su reverso (la página que quedará a la izquierda)
 *   leftBase  → página que hay debajo, a la izquierda
 *   rightBase → página que hay debajo, a la derecha
 */
async function prepareCurl(direction, target) {
    const double = mode === 'double';
    const now = viewPages(currentPage);
    const next = viewPages(target);

    const pages = direction > 0
        ? {
            front: now.right,
            back: double ? next.left : null,
            leftBase: double ? now.left : null,
            rightBase: next.right
        }
        : {
            front: next.right,
            back: double ? now.left : null,
            leftBase: double ? next.left : null,
            rightBase: now.right
        };

    const keys = Object.keys(pages);
    const bitmaps = await Promise.all(
        keys.map(key => (pages[key] ? getBitmap(pages[key]) : null))
    );

    const map = {};
    keys.forEach((key, index) => { map[key] = bitmaps[index]; });

    curl.setup({
        W: layout.slotW,
        H: layout.slotH,
        double,
        pages: map
    });

    return {
        direction,
        target,
        targetBitmaps: direction > 0
            ? { L: map.back, R: map.rightBase }
            : { L: map.leftBase, R: map.front }
    };
}

// Deja las hojas estáticas con el contenido de la vista de destino.
function commitCurl(state) {
    currentPage = state.target;

    blit(canvases.leafL, mode === 'double' ? state.targetBitmaps.L : null);
    blit(canvases.leafR, state.targetBitmaps.R);
    blit(canvases.underL, null);
    blit(canvases.underR, null);

    hideCurl();
    refreshAnnotationLayers().catch(() => {});
}

function animateCurl(from, to, duration, ease) {
    return new Promise(resolve => {
        const start = performance.now();
        let done = false;
        let guard = 0;

        const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(guard);
            curl.draw(to);
            resolve();
        };

        const step = now => {
            if (done) return;

            const t = Math.min(1, (now - start) / duration);
            curl.draw(from + (to - from) * ease(t));

            if (t < 1) {
                requestAnimationFrame(step);
            } else {
                finish();
            }
        };

        // Si el WebView pausa las animaciones, el giro termina igualmente.
        guard = setTimeout(finish, duration + 500);
        requestAnimationFrame(step);
    });
}

function endBusy() {
    busy = false;
    updateControls();
    warmNeighbors();

    if (pendingLayout) {
        pendingLayout = false;
        scheduleLayout(0);
    }
}

async function turn(direction) {
    if (!pdfDocument || busy || annotationMode) return;

    const target = direction > 0
        ? nextStart(currentPage)
        : prevStart(currentPage);

    if (direction > 0 ? target > numPages : currentPage <= 1) return;

    busy = true;
    clearTimeout(settleTimer);
    updateControls();
    restartUITimer();

    try {
        // Al pasar de página se vuelve a la vista completa.
        if (zoom !== 1 || panX !== 0 || panY !== 0) {
            zoom = 1;
            panX = 0;
            panY = 0;
            renderZoom = 1;
            setSmooth(false);
            applyTransform();
            updateZoomControls();
        }

        const state = await prepareCurl(direction, target);

        const from = direction > 0 ? 0 : 1;
        const to = direction > 0 ? 1 : 0;

        showCurl(from);
        await animateCurl(from, to, TURN_MS, easeInOut);
        commitCurl(state);

    } catch (error) {
        hideCurl();
        showMessage('No se pudo completar el cambio de página.', true);
        await repaintView();
    } finally {
        endBusy();
    }
}

/* ---------- Arrastre de la hoja con el dedo ---------- */

let drag = null;

function dragSpan() {
    return layout.slotW * (mode === 'double' ? 1.25 : 0.95);
}

// Progreso físico de la hoja (0 = a la derecha, 1 = a la izquierda).
function dragProgress(d, x) {
    const moved = d.dir > 0 ? d.startX - x : x - d.startX;
    const q = clamp(moved / dragSpan(), 0, 1);

    return d.dir > 0 ? q : 1 - q;
}

function beginDrag(dir, startX) {
    if (!pdfDocument || busy || drag) return false;

    const target = dir > 0 ? nextStart(currentPage) : prevStart(currentPage);

    if (dir > 0 ? target > numPages : currentPage <= 1) return false;

    busy = true;
    clearTimeout(settleTimer);
    updateControls();
    restartUITimer();

    const d = {
        dir,
        target,
        startX,
        p: dir > 0 ? 0 : 1,
        state: null,
        raf: 0,
        ending: false,
        samples: [{ t: performance.now(), x: startX }]
    };

    d.prepared = prepareCurl(dir, target)
        .then(state => {
            d.state = state;
            showCurl(d.p);
            return state;
        })
        .catch(error => {
            return null;
        });

    drag = d;
    return true;
}

function updateDrag(x) {
    const d = drag;
    if (!d || d.ending) return;

    d.p = dragProgress(d, x);

    d.samples.push({ t: performance.now(), x });
    if (d.samples.length > 8) d.samples.shift();

    if (d.state && !d.raf) {
        d.raf = requestAnimationFrame(() => {
            d.raf = 0;
            if (!d.ending) curl.draw(d.p);
        });
    }
}

async function endDrag(cancelled) {
    const d = drag;
    if (!d || d.ending) return;

    d.ending = true;
    cancelAnimationFrame(d.raf);

    try {
        const state = await d.prepared;

        if (!state) {
            hideCurl();
            await repaintView();
            return;
        }

        const q = d.dir > 0 ? d.p : 1 - d.p;

        // Velocidad reciente del dedo (px/ms), positiva hacia completar.
        const now = performance.now();
        const recent = d.samples.filter(s => now - s.t < 120);
        let toward = 0;

        if (recent.length >= 2) {
            const a = recent[0];
            const b = recent[recent.length - 1];
            const v = (b.x - a.x) / Math.max(1, b.t - a.t);
            toward = d.dir > 0 ? -v : v;
        }

        const complete = !cancelled && (
            (q > 0.35 && toward > -0.25) ||
            (toward > FLICK_SPEED && q > 0.05)
        );

        const to = complete ? (d.dir > 0 ? 1 : 0) : (d.dir > 0 ? 0 : 1);
        const remaining = Math.abs(to - d.p);

        await animateCurl(
            d.p,
            to,
            Math.max(160, TURN_MS * 0.75 * remaining),
            easeOut
        );

        if (complete) {
            commitCurl(state);
        } else {
            hideCurl();
        }

    } catch (error) {
        hideCurl();
        showMessage('No se pudo completar el gesto de cambio de página.', true);
        await repaintView();
    } finally {
        drag = null;
        endBusy();
    }
}

$('prevButton').addEventListener('click', () => turn(-1));
$('nextButton').addEventListener('click', () => turn(1));

/* ------------------------------------------------------------------ */
/*  Ir a una página                                                   */
/* ------------------------------------------------------------------ */

const jumpOverlay = $('jumpOverlay');
const jumpInput = $('jumpInput');
const jumpError = $('jumpError');

function openJump() {
    if (!pdfDocument || busy) return;

    jumpOpen = true;
    clearTimeout(uiTimer);

    jumpInput.value = '';
    jumpInput.placeholder = pageLabel();
    $('jumpTotal').textContent = `/ ${numPages}`;
    jumpError.hidden = true;
    jumpOverlay.hidden = false;

    jumpInput.focus();
}

function closeJump() {
    if (!jumpOpen) return;

    jumpOpen = false;
    jumpOverlay.hidden = true;
    jumpInput.blur();

    restartUITimer();

    // El teclado puede haber cambiado el tamaño de la pantalla.
    scheduleLayout(350);
}

function submitJump() {
    const text = jumpInput.value.trim();
    const number = Number(text);

    if (!/^\d+$/.test(text) || number < 1 || number > numPages) {
        jumpError.textContent = `Escribe un número entre 1 y ${numPages}.`;
        jumpError.hidden = false;
        jumpInput.select();
        return;
    }

    closeJump();
    goToPage(number);
}

async function goToPage(number) {
    if (!pdfDocument || busy) return;

    const target = normalize(number);

    if (target === currentPage) return;

    if (target === nextStart(currentPage) && hasNext()) {
        await turn(1);
        return;
    }

    if (target === prevStart(currentPage) && hasPrev()) {
        await turn(-1);
        return;
    }

    // Salto lejano: cambio directo con un fundido breve.
    busy = true;
    updateControls();

    try {
        stage.classList.add('fading');
        await new Promise(resolve => setTimeout(resolve, 120));

        zoom = 1;
        panX = 0;
        panY = 0;
        renderZoom = 1;
        setSmooth(false);
        applyTransform();

        currentPage = target;
        await repaintView();
    } finally {
        stage.classList.remove('fading');
        busy = false;
        updateControls();
        warmNeighbors();
        restartUITimer();

        if (pendingLayout) {
            pendingLayout = false;
            scheduleLayout(0);
        }
    }
}

$('pageButton').addEventListener('click', openJump);
$('jumpGo').addEventListener('click', submitJump);
$('jumpCancel').addEventListener('click', closeJump);

jumpOverlay.addEventListener('click', event => {
    if (event.target === jumpOverlay) closeJump();
});

jumpInput.addEventListener('input', () => {
    jumpInput.value = jumpInput.value.replace(/\D/g, '');
    jumpError.hidden = true;
});

jumpInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
        event.preventDefault();
        submitJump();
    }
});

/* ------------------------------------------------------------------ */
/*  Orientación: una página en vertical, libro abierto en horizontal   */
/* ------------------------------------------------------------------ */

let layoutTimer = 0;

function scheduleLayout(delay = 80) {
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(runLayout, delay);
}

async function layoutAndRender() {
    const landscape = window.innerWidth > window.innerHeight;
    const nextMode = landscape ? 'double' : 'single';
    const modeChanged = nextMode !== mode;

    isLandscape = landscape;
    app.classList.toggle('landscape', landscape);

    if (modeChanged) {
        mode = nextMode;
        zoom = 1;
        panX = 0;
        panY = 0;
        renderZoom = 1;
        setSmooth(false);
    }

    currentPage = normalize(currentPage);

    computeLayout();
    clampPan();
    applyTransform();
    clearBitmapCache();

    lastSignature = `${mode}|${layout.stageW}x${layout.stageH}|${refAspect}`;

    blit(canvases.leafL, null);
    blit(canvases.leafR, null);
    blit(canvases.underL, null);
    blit(canvases.underR, null);

    updateControls();
    syncUIWithOrientation();

    await repaintView();
    warmNeighbors();
}

async function runLayout() {
    if (!pdfDocument || reader.hidden) return;

    if (busy || jumpOpen) {
        pendingLayout = true;
        return;
    }

    const landscape = window.innerWidth > window.innerHeight;
    const signature =
        `${landscape ? 'double' : 'single'}|` +
        `${stage.clientWidth}x${stage.clientHeight}|${refAspect}`;

    if (signature === lastSignature && landscape === isLandscape) return;

    busy = true;
    updateControls();

    try {
        await layoutAndRender();
    } finally {
        busy = false;
        updateControls();
    }
}

window.addEventListener('resize', () => scheduleLayout(100));

if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => scheduleLayout(100)).observe(stage);
}

/* ------------------------------------------------------------------ */
/*  Abrir PDF                                                         */
/* ------------------------------------------------------------------ */

function openPicker() {
    if (busy) return;
    if (unsavedAnnotations &&
        !window.confirm('Tienes resaltados sin guardar. ¿Abrir otro PDF y descartarlos?')) return;
    fileInput.click();
}

$('openButton').addEventListener('click', openPicker);
$('welcomeOpenButton').addEventListener('click', openPicker);
$('changeFileButton').addEventListener('click', openPicker);

fileInput.addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Evita que una selección anterior termine sobrescribiendo una más reciente.
    const generation = ++pdfLoadGeneration;
    const previousTask = pdfLoadingTask;
    pdfLoadingTask = null;

    if (previousTask) {
        try { await previousTask.destroy(); } catch (_) { /* cancelación best-effort */ }
    }
    if (generation !== pdfLoadGeneration) return;

    const hasPdfExtension = file.name.toLowerCase().endsWith('.pdf');
    if (file.type !== 'application/pdf' && !hasPdfExtension) {
        showMessage('Selecciona un archivo PDF válido.', true);
        fileInput.value = '';
        busy = false;
        updateControls();
        return;
    }

    if (!Number.isFinite(file.size) || file.size <= 0) {
        showMessage('El archivo está vacío o no tiene un tamaño válido.', true);
        fileInput.value = '';
        busy = false;
        updateControls();
        return;
    }

    busy = true;
    updateControls();
    showMessage('Validando y abriendo PDF…', false, { sticky: true });

    let localLoadingTask = null;
    let newDocument = null;

    try {
        // La extensión y el MIME son indicios, no una validación del formato.
        const initialData = new Uint8Array(await file.slice(
            0,
            Math.min(file.size, PDF_RANGE_CHUNK_SIZE)
        ).arrayBuffer());
        if (generation !== pdfLoadGeneration) return;

        const header = new TextDecoder().decode(initialData.subarray(0, 1024));
        if (!header.includes('%PDF-')) throw new Error('INVALID_PDF');

        const rangeTransport = new LocalFileRangeTransport(file, initialData);

        localLoadingTask = pdfjsLib.getDocument({
            range: rangeTransport,
            rangeChunkSize: PDF_RANGE_CHUNK_SIZE,
            disableStream: true,
            disableAutoFetch: true,
            isEvalSupported: false,
            enableXfa: false,
            stopAtErrors: true
        });
        pdfLoadingTask = localLoadingTask;

        newDocument = await localLoadingTask.promise;
        if (pdfLoadingTask === localLoadingTask) pdfLoadingTask = null;
        if (generation !== pdfLoadGeneration) {
            await newDocument.destroy();
            return;
        }

        if (!Number.isInteger(newDocument.numPages) ||
            newDocument.numPages < 1) {
            await newDocument.destroy();
            newDocument = null;
            throw new Error('INVALID_PAGE_COUNT');
        }

        // Cargar la primera página antes de sustituir el documento actualmente visible.
        const firstPage = await newDocument.getPage(1);
        if (generation !== pdfLoadGeneration) {
            await newDocument.destroy();
            newDocument = null;
            return;
        }
        const firstViewport = firstPage.getViewport({ scale: 1 });

        const oldDocument = pdfDocument;
        docId += 1;
        clearBitmapCache();
        pageSizes.clear();

        refAspect = firstViewport.width / firstViewport.height;
        pageSizes.set(1, { w: firstViewport.width, h: firstViewport.height });

        pdfDocument = newDocument;
        currentPdfFile = file;
        numPages = newDocument.numPages;
        annotationMode = false;
        annotationTool = null;
        annotationStrokes = new Map();
        annotationCounter = 0;
        hasAnnotations = false;
        unsavedAnnotations = false;
        activeStroke = null;
        $('inkSaveButton').hidden = true;
        $('inkTools').hidden = true;
        $('inkButton').setAttribute('aria-pressed', 'false');
        $('inkButton').setAttribute('aria-label', 'Activar resaltador');
        $('inkEraseButton').setAttribute('aria-pressed', 'false');
        $('inkEraseButton').setAttribute('aria-label', 'Activar borrador');
        app.classList.remove('annotation-mode', 'annotation-erase-mode');
        newDocument = null;

        // La limpieza del anterior no bloquea la inicialización del documento nuevo.
        if (oldDocument) oldDocument.destroy().catch(() => {});

        currentPage = 1;
        zoom = 1;
        panX = 0;
        panY = 0;
        renderZoom = 1;
        lastSignature = '';

        $('documentName').textContent = file.name;
        hideCurl();

        welcome.hidden = true;
        reader.hidden = false;

        await layoutAndRender();
        if (generation === pdfLoadGeneration) showMessage('');

    } catch (_) {
        if (generation === pdfLoadGeneration) {
            showMessage(
                'No se pudo abrir el PDF. Comprueba que el archivo sea válido y que pueda leerse.',
                true
            );
        }
    } finally {
        if (newDocument) {
            try { await newDocument.destroy(); } catch (_) { /* limpieza best-effort */ }
        }
        if (pdfLoadingTask === localLoadingTask) pdfLoadingTask = null;

        if (generation === pdfLoadGeneration) {
            busy = false;
            fileInput.value = '';
            updateControls();

            if (pendingLayout) {
                pendingLayout = false;
                scheduleLayout(0);
            }
        }
    }
});

/* ------------------------------------------------------------------ */
/*  Gestos: toque lateral, pellizco (lupa) y arrastre                  */
/* ------------------------------------------------------------------ */

let gesture = null;
let suppressClickUntil = 0;
let swallowTapUntil = 0;

function distance(a, b) {
    return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
}

function midpoint(a, b) {
    return {
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2
    };
}

function startPan(touch, moved) {
    gesture = {
        mode: 'pan',
        lastX: touch.clientX,
        lastY: touch.clientY,
        moved
    };
}

// Toque simple: izquierda = anterior, derecha = siguiente.
// En horizontal, el centro muestra u oculta los botones.
function handleTap(clientX) {
    if (!pdfDocument || busy || annotationMode) return;

    // El toque que cerró el menú de animaciones no debe pasar de página.
    if (Date.now() < swallowTapUntil) return;

    if (zoom > MIN_ZOOM + 0.001) {
        if (isLandscape) toggleUI();
        return;
    }

    const rect = stage.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;

    if (ratio < 1 / 3) {
        turn(-1);
    } else if (ratio > 2 / 3) {
        turn(1);
    } else if (isLandscape) {
        toggleUI();
    }
}

stage.addEventListener('touchstart', event => {
    if (!pdfDocument || busy || annotationMode) return;

    if (event.touches.length === 2) {
        const a = event.touches[0];
        const b = event.touches[1];
        const mid = midpoint(a, b);
        const point = stagePoint(mid.x, mid.y);

        setSmooth(false);
        clearTimeout(settleTimer);

        gesture = {
            mode: 'pinch',
            startDistance: Math.max(1, distance(a, b)),
            startZoom: zoom,
            // Punto de la página bajo los dedos: es el foco de la lupa.
            anchorX: (point.x - panX) / zoom,
            anchorY: (point.y - panY) / zoom,
            moved: true
        };
    } else if (event.touches.length === 1) {
        const touch = event.touches[0];

        setSmooth(false);
        clearTimeout(settleTimer);

        gesture = {
            mode: zoom > MIN_ZOOM + 0.001 ? 'pan' : 'tap',
            startX: touch.clientX,
            startY: touch.clientY,
            lastX: touch.clientX,
            lastY: touch.clientY,
            startTime: Date.now(),
            moved: false
        };
    }
}, { passive: true });

stage.addEventListener('touchmove', event => {
    if (annotationMode) { event.preventDefault(); return; }
    if (drag) {
        if (event.touches.length === 1) {
            event.preventDefault();
            updateDrag(event.touches[0].clientX);
        }
        return;
    }

    if (!gesture || !pdfDocument || busy) return;

    if (event.touches.length === 2 && gesture.mode === 'pinch') {
        event.preventDefault();

        const a = event.touches[0];
        const b = event.touches[1];
        const mid = midpoint(a, b);
        const point = stagePoint(mid.x, mid.y);

        zoom = clamp(
            gesture.startZoom * distance(a, b) / gesture.startDistance,
            MIN_ZOOM,
            MAX_ZOOM
        );

        panX = point.x - gesture.anchorX * zoom;
        panY = point.y - gesture.anchorY * zoom;

        clampPan();
        applyTransform();
        updateZoomControls();

    } else if (event.touches.length === 1 && gesture.mode === 'pan') {
        event.preventDefault();

        const touch = event.touches[0];

        panX += touch.clientX - gesture.lastX;
        panY += touch.clientY - gesture.lastY;

        gesture.lastX = touch.clientX;
        gesture.lastY = touch.clientY;
        gesture.moved = true;

        clampPan();
        applyTransform();

    } else if (event.touches.length === 1 && gesture.mode === 'tap') {
        const touch = event.touches[0];
        const dx = touch.clientX - gesture.startX;
        const dy = touch.clientY - gesture.startY;

        if (Math.hypot(dx, dy) > TAP_MAX_MOVE) {
            gesture.moved = true;
        }

        // Movimiento horizontal: se despega la hoja y sigue al dedo.
        if (Math.abs(dx) > DRAG_START && Math.abs(dx) > Math.abs(dy) * 1.2) {
            if (beginDrag(dx < 0 ? 1 : -1, gesture.startX)) {
                gesture.mode = 'drag';
                updateDrag(touch.clientX);
                event.preventDefault();
            }
        }
    }
}, { passive: false });

stage.addEventListener('touchend', event => {
    if (annotationMode) { event.preventDefault(); return; }
    if (!gesture) return;

    const previous = gesture;
    suppressClickUntil = Date.now() + 600;

    if (drag) {
        if (event.touches.length === 0) {
            gesture = null;
            endDrag(false);
        }

        if (event.cancelable) event.preventDefault();
        return;
    }

    if (previous.mode === 'tap') {
        const touch = event.changedTouches[0];
        const dx = touch.clientX - previous.startX;
        const dy = touch.clientY - previous.startY;

        if (event.touches.length === 0) {
            if (!previous.moved &&
                Date.now() - previous.startTime < TAP_MAX_TIME) {
                handleTap(touch.clientX);
            } else if (Math.abs(dx) > SWIPE_MIN &&
                       Math.abs(dx) > Math.abs(dy) * 1.5) {
                turn(dx < 0 ? 1 : -1);
            }

            gesture = null;
        }

        if (event.cancelable) event.preventDefault();
        return;
    }

    if (event.touches.length === 1 && zoom > MIN_ZOOM + 0.001) {
        // Un dedo queda tras el pellizco: continúa como arrastre.
        startPan(event.touches[0], true);
    } else if (event.touches.length === 0) {
        gesture = null;

        if (zoom < 1.03 && zoom !== MIN_ZOOM) {
            resetZoom(true);
        } else {
            scheduleSettle(160);
        }
    }

    if (event.cancelable) event.preventDefault();
}, { passive: false });

stage.addEventListener('touchcancel', () => {
    if (annotationMode) return;
    gesture = null;

    if (drag) {
        endDrag(true);
        return;
    }

    scheduleSettle(160);
}, { passive: true });

// Ratón (pruebas en escritorio). Los toques ya se atendieron arriba.
stage.addEventListener('click', event => {
    if (annotationMode || Date.now() < suppressClickUntil) return;
    handleTap(event.clientX);
});

stage.addEventListener('wheel', event => {
    if (!pdfDocument || busy || annotationMode || !event.ctrlKey) return;

    event.preventDefault();
    zoomAt(zoom * Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY);
}, { passive: false });

window.addEventListener('keydown', event => {
    if (jumpOpen) {
        if (event.key === 'Escape') closeJump();
        return;
    }

    if (reader.hidden || busy) return;

    if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        turn(1);
    }

    if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        turn(-1);
    }

    if (event.key === '+' || event.key === '=') {
        changeZoom(BUTTON_ZOOM_STEP);
    }

    if (event.key === '-') {
        changeZoom(1 / BUTTON_ZOOM_STEP);
    }

    if (event.key === 'Escape') {
        resetZoom(true);
    }
});

updateControls();

const legalPanel = document.createElement('section');
legalPanel.id = 'flipLegalPanel';
legalPanel.className = 'legal-overlay';
legalPanel.hidden = true;
legalPanel.setAttribute('role', 'dialog');
legalPanel.setAttribute('aria-modal', 'true');
legalPanel.setAttribute('aria-labelledby', 'flipLegalTitle');

legalPanel.innerHTML = `
    <div class="legal-dialog">
        <header class="legal-header">
            <div>
                <h2 id="flipLegalTitle">Acerca de FLiP</h2>
                <p>SecOpsMx - G.C.M.</p>
            </div>
            <button id="flipLegalClose" type="button"
                aria-label="Cerrar información legal">×</button>
        </header>
        <div class="legal-body">
            <p class="legal-intro">
                Información del proyecto, autoría y condiciones de uso.
            </p>
            <nav class="legal-links" aria-label="Documentos legales">
                <button type="button" data-legal="LICENSE.txt">
                    <span>Licencia del código</span>
                    <small>MIT License</small>
                </button>
                <button type="button" data-legal="DOCUMENTATION_LICENSE.txt">
                    <span>Licencia de documentación</span>
                    <small>Creative Commons BY 4.0</small>
                </button>
                <button type="button" data-legal="BRAND.txt">
                    <span>Política de marca</span>
                    <small>Nombre, logotipo e identidad</small>
                </button>
                <button type="button" data-legal="NOTICE.txt">
                    <span>Avisos del proyecto</span>
                    <small>Autoría y derechos</small>
                </button>
                <button type="button" data-legal="THIRD_PARTY_NOTICES.txt">
                    <span>Licencias de terceros</span>
                    <small>Dependencias y atribuciones</small>
                </button>
            </nav>
            <section id="flipLegalDocument" class="legal-document" hidden>
                <button id="flipLegalBack" type="button" class="legal-back">
                    ← Volver a documentos
                </button>
                <h3 id="flipLegalDocumentTitle"></h3>
                <pre id="flipLegalText"></pre>
            </section>
        </div>
        <footer class="legal-footer">
            FLiP · Versión 1.4.0
        </footer>
    </div>
`;

document.querySelector('.topbar').appendChild(
    Object.assign(document.createElement('button'), {
        id: 'flipLegalOpen',
        className: 'legal-open-button',
        type: 'button',
        textContent: 'ⓘ',
        title: 'Información de FLiP',
        ariaLabel: 'Información legal de FLiP'
    })
);

document.querySelector('.app-shell').appendChild(legalPanel);

const legalOpen = $('flipLegalOpen');
const legalClose = $('flipLegalClose');
const legalDocument = $('flipLegalDocument');
const legalLinks = legalPanel.querySelector('.legal-links');
const legalText = $('flipLegalText');
const legalDocumentTitle = $('flipLegalDocumentTitle');

const legalTitles = {
    'LICENSE.txt': 'Licencia MIT del código',
    'DOCUMENTATION_LICENSE.txt': 'Licencia de documentación',
    'BRAND.txt': 'Política de marca',
    'NOTICE.txt': 'Avisos del proyecto',
    'THIRD_PARTY_NOTICES.txt': 'Licencias de terceros'
};

function openLegalPanel() {
    legalPanel.hidden = false;
    legalLinks.hidden = false;
    legalDocument.hidden = true;
    legalClose.focus();
}

function closeLegalPanel() {
    legalPanel.hidden = true;
    legalOpen.focus();
}

legalOpen.addEventListener('click', openLegalPanel);
legalClose.addEventListener('click', closeLegalPanel);

legalPanel.addEventListener('click', event => {
    if (event.target === legalPanel) closeLegalPanel();
});

$('flipLegalBack').addEventListener('click', () => {
    legalDocument.hidden = true;
    legalLinks.hidden = false;
});

legalLinks.addEventListener('click', async event => {
    const button = event.target.closest('[data-legal]');
    if (!button) return;

    const filename = button.dataset.legal;
    legalDocumentTitle.textContent = legalTitles[filename] || filename;
    legalText.textContent = 'Cargando documento…';
    legalLinks.hidden = true;
    legalDocument.hidden = false;

    try {
        const response = await fetch(`./legal/${filename}`);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        legalText.textContent = await response.text();
    } catch (error) {
        legalText.textContent =
            'No se pudo cargar el documento solicitado.';
    }
});

window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !legalPanel.hidden) {
        closeLegalPanel();
    }
});

// FLIP_LEGAL_PANEL_START
