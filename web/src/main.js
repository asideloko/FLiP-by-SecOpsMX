import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import './style.css';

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

const canvases = {
    leafL: leaf.L.querySelector('canvas'),
    leafR: leaf.R.querySelector('canvas'),
    underL: under.L.querySelector('canvas'),
    underR: under.R.querySelector('canvas')
};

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

const MAX_PIXELS = 10_000_000;
const MAX_DIMENSION = 8192;
const CACHE_MAX_ENTRIES = 8;
const CACHE_MAX_BYTES = 160 * 1024 * 1024;

let pdfDocument = null;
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

function showMessage(text = '', isError = false) {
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

async function pageBase(number) {
    let size = pageSizes.get(number);
    if (size) return size;

    const page = await pdfDocument.getPage(number);
    const viewport = page.getViewport({ scale: 1 });

    size = { w: viewport.width, h: viewport.height };
    pageSizes.set(number, size);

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

async function renderBitmap(number, fit, ratio, token) {
    const page = await pdfDocument.getPage(number);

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
    const base = await pageBase(number);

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
        promise = renderBitmap(number, fit, ratio, token)
            .then(canvas => {
                if (token === docId) storeBitmap(key, canvas);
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
            console.error('Error al renderizar la página:', error);
        }
    }
}

async function repaintView() {
    const { left, right } = viewPages(currentPage);

    await Promise.all([
        paint(canvases.leafL, mode === 'double' ? left : null),
        paint(canvases.leafR, right)
    ]);
}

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

    $('prevButton').disabled = busy || !hasPrev();
    $('nextButton').disabled = busy || !hasNext();
    $('pageButton').disabled = !loaded;

    updateZoomControls();
}

/* ------------------------------------------------------------------ */
/*  Botones flotantes en horizontal                                   */
/* ------------------------------------------------------------------ */

let uiTimer = 0;

function hideUI() {
    if (isLandscape && pdfDocument && !jumpOpen && !isLegalOpen()) {
        app.classList.add('ui-hidden');
    }
}

function restartUITimer() {
    clearTimeout(uiTimer);

    if (!isLandscape || !pdfDocument || jumpOpen || isLegalOpen()) return;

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
/*  Cambio de página con la animación de giro                         */
/* ------------------------------------------------------------------ */

function waitForFlip(element) {
    return new Promise(resolve => {
        let finished = false;

        const finish = () => {
            if (finished) return;
            finished = true;
            element.removeEventListener('animationend', onEnd);
            clearTimeout(fallback);
            resolve();
        };

        const onEnd = event => {
            if (event.target === element) finish();
        };

        const fallback = setTimeout(finish, 1100);
        element.addEventListener('animationend', onEnd);
    });
}

function clearTurnClasses() {
    [leaf.L, leaf.R].forEach(element => {
        element.classList.remove('turn-next', 'turn-prev');
    });
}

async function turn(direction) {
    if (!pdfDocument || busy) return;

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

        const view = viewPages(target);

        const [bitmapL, bitmapR] = await Promise.all([
            mode === 'double' ? getBitmap(view.left) : null,
            getBitmap(view.right)
        ]);

        let moving;
        let className;

        if (direction > 0) {
            // La hoja derecha gira hacia el lomo y deja ver la siguiente.
            blit(canvases.underR, bitmapR);
            moving = leaf.R;
            className = 'turn-next';
        } else if (mode === 'double') {
            // La hoja izquierda gira hacia la derecha.
            blit(canvases.underL, bitmapL);
            moving = leaf.L;
            className = 'turn-prev';
        } else {
            blit(canvases.underR, bitmapR);
            moving = leaf.R;
            className = 'turn-prev';
        }

        clearTurnClasses();
        void moving.offsetWidth;
        moving.classList.add(className);

        await waitForFlip(moving);

        // El relevo de contenido y el fin de la animación ocurren juntos.
        currentPage = target;
        blit(canvases.leafL, mode === 'double' ? bitmapL : null);
        blit(canvases.leafR, bitmapR);
        clearTurnClasses();
        blit(canvases.underL, null);
        blit(canvases.underR, null);

    } catch (error) {
        console.error('Error al pasar página:', error);
        clearTurnClasses();
        showMessage('Error al cambiar de página: ' + error.message, true);
        await repaintView();
    } finally {
        busy = false;
        updateControls();
        warmNeighbors();

        if (pendingLayout) {
            pendingLayout = false;
            scheduleLayout(0);
        }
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
    jumpInput.value = jumpInput.value.replace(/\D/g, '').slice(0, 6);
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
    fileInput.click();
}

$('openButton').addEventListener('click', openPicker);
$('welcomeOpenButton').addEventListener('click', openPicker);
$('changeFileButton').addEventListener('click', openPicker);

fileInput.addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.type !== 'application/pdf' &&
        !file.name.toLowerCase().endsWith('.pdf')) {
        showMessage('Selecciona un archivo PDF válido.', true);
        return;
    }

    busy = true;
    updateControls();
    showMessage('Abriendo PDF…');

    try {
        const bytes = new Uint8Array(await file.arrayBuffer());

        const loadingTask = pdfjsLib.getDocument({ data: bytes });
        const newDocument = await loadingTask.promise;

        const oldDocument = pdfDocument;

        docId += 1;
        clearBitmapCache();
        pageSizes.clear();

        pdfDocument = newDocument;
        numPages = newDocument.numPages;

        if (oldDocument) oldDocument.destroy();

        const firstPage = await newDocument.getPage(1);
        const firstViewport = firstPage.getViewport({ scale: 1 });

        refAspect = firstViewport.width / firstViewport.height;
        pageSizes.set(1, { w: firstViewport.width, h: firstViewport.height });

        currentPage = 1;
        zoom = 1;
        panX = 0;
        panY = 0;
        renderZoom = 1;
        lastSignature = '';

        $('documentName').textContent = file.name;
        clearTurnClasses();

        welcome.hidden = true;
        reader.hidden = false;

        await layoutAndRender();

        showMessage('');

    } catch (error) {
        console.error('Error al abrir PDF:', error);
        showMessage(
            'No se pudo abrir el PDF: ' + (error.message || 'Error desconocido'),
            true
        );
    } finally {
        busy = false;
        fileInput.value = '';
        updateControls();

        if (pendingLayout) {
            pendingLayout = false;
            scheduleLayout(0);
        }
    }
});

/* ------------------------------------------------------------------ */
/*  Gestos: toque lateral, pellizco (lupa) y arrastre                  */
/* ------------------------------------------------------------------ */

let gesture = null;
let suppressClickUntil = 0;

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
    if (!pdfDocument || busy) return;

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
    if (!pdfDocument || busy) return;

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

        if (Math.hypot(
            touch.clientX - gesture.startX,
            touch.clientY - gesture.startY
        ) > TAP_MAX_MOVE) {
            gesture.moved = true;
        }
    }
}, { passive: false });

stage.addEventListener('touchend', event => {
    if (!gesture) return;

    const previous = gesture;
    suppressClickUntil = Date.now() + 600;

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
    gesture = null;
    scheduleSettle(160);
}, { passive: true });

// Ratón (pruebas en escritorio). Los toques ya se atendieron arriba.
stage.addEventListener('click', event => {
    if (Date.now() < suppressClickUntil) return;
    handleTap(event.clientX);
});

stage.addEventListener('wheel', event => {
    if (!pdfDocument || busy || !event.ctrlKey) return;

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
            FLiP · Versión 0.1.0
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
            'No se pudo cargar el documento. ' + error.message;
    }
});

window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !legalPanel.hidden) {
        closeLegalPanel();
    }
});

// FLIP_LEGAL_PANEL_START
