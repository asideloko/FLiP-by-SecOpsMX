import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import './style.css';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

const $ = id => document.getElementById(id);

const fileInput = $('fileInput');
const welcome = $('welcome');
const reader = $('reader');
const message = $('message');
const book = $('book');
const turnCanvas = $('pageCanvas');
const underCanvas = $('underCanvas');
const turnPage = $('turnPage');

let pdfDocument = null;
let currentPage = 1;
let busy = false;

let zoom = 1;
let panX = 0;
let panY = 0;

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

const renderTasks = new WeakMap();

function showMessage(text = '', isError = false) {
    message.textContent = text;
    message.classList.toggle('error', isError);
    message.classList.toggle('visible', Boolean(text));
}

function openPicker() {
    fileInput.click();
}

$('openButton').addEventListener('click', openPicker);
$('welcomeOpenButton').addEventListener('click', openPicker);
$('changeFileButton').addEventListener('click', openPicker);

// Controles de ampliación.
const zoomControls = document.createElement('div');
zoomControls.className = 'zoom-controls';
zoomControls.innerHTML = `
    <button type="button" aria-label="Reducir zoom">−</button>
    <span class="zoom-value">100%</span>
    <button type="button" aria-label="Aumentar zoom">+</button>
    <button type="button" aria-label="Restablecer zoom">↺</button>
`;
reader.appendChild(zoomControls);

const zoomButtons = zoomControls.querySelectorAll('button');
const zoomValue = zoomControls.querySelector('.zoom-value');

function updateZoomControls() {
    zoomValue.textContent = `${Math.round(zoom * 100)}%`;
    zoomButtons[0].disabled = zoom <= MIN_ZOOM;
    zoomButtons[1].disabled = zoom >= MAX_ZOOM;
}

function setZoomAt(nextZoom, x, y) {
    nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));

    const rect = book.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    // Mantiene fijo el punto situado bajo los dedos.
    const anchorX = (x - rect.left - centerX - panX) / zoom;
    const anchorY = (y - rect.top - centerY - panY) / zoom;

    panX = x - rect.left - centerX - anchorX * nextZoom;
    panY = y - rect.top - centerY - anchorY * nextZoom;

    zoom = nextZoom;

    if (zoom === 1) {
        panX = 0;
        panY = 0;
    }

    updateZoomControls();
    scheduleRedraw();
}

function changeZoom(factor) {
    const rect = book.getBoundingClientRect();
    setZoomAt(
        zoom * factor,
        rect.left + rect.width / 2,
        rect.top + rect.height / 2
    );
}

function resetZoom() {
    zoom = 1;
    panX = 0;
    panY = 0;
    updateZoomControls();
    scheduleRedraw();
}

zoomButtons[0].addEventListener('click', () => changeZoom(1 / 1.25));
zoomButtons[1].addEventListener('click', () => changeZoom(1.25));
zoomButtons[2].addEventListener('click', resetZoom);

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
        pdfDocument = newDocument;
        currentPage = 1;

        zoom = 1;
        panX = 0;
        panY = 0;
        updateZoomControls();

        if (oldDocument) {
            oldDocument.destroy();
        }

        $('documentName').textContent = file.name;
        $('pageCount').textContent = pdfDocument.numPages;

        turnPage.classList.remove('turn-prev', 'turn-next');

        welcome.hidden = true;
        reader.hidden = false;

        await drawPage(1, turnCanvas);

        if (pdfDocument.numPages > 1) {
            await drawPage(2, underCanvas);
        } else {
            clearCanvas(underCanvas);
        }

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
    }
});

function clearCanvas(canvas) {
    const task = renderTasks.get(canvas);
    if (task) task.cancel();

    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
}


async function drawPage(pageNumber, targetCanvas) {
    if (!pdfDocument) return;

    const previousTask = renderTasks.get(targetCanvas);
    if (previousTask) previousTask.cancel();

    const page = await pdfDocument.getPage(pageNumber);

    try {
        const rect = book.getBoundingClientRect();
        const cssWidth = Math.round(rect.width);
        const cssHeight = Math.round(rect.height);

        if (!cssWidth || !cssHeight) {
            throw new Error("Dimensiones de lectura inválidas.");
        }

        const baseViewport = page.getViewport({ scale: 1 });

        const fitScale = Math.min(
            cssWidth / baseViewport.width,
            cssHeight / baseViewport.height
        );

        // El zoom se aplica al PDF original, no a una imagen existente.
        const viewport = page.getViewport({
            scale: fitScale * zoom
        });

        const deviceRatio = window.devicePixelRatio || 1;
        const maxPixels = 16_000_000;
        const maxDimension = 8192;

        const pixelRatio = Math.min(
            deviceRatio,
            Math.sqrt(maxPixels / (viewport.width * viewport.height)),
            maxDimension / viewport.width,
            maxDimension / viewport.height
        );

        // El Canvas tiene exactamente las proporciones de la página.
        targetCanvas.width = Math.max(
            1, Math.ceil(viewport.width * pixelRatio)
        );

        targetCanvas.height = Math.max(
            1, Math.ceil(viewport.height * pixelRatio)
        );

        targetCanvas.style.width = `${viewport.width}px`;
        targetCanvas.style.height = `${viewport.height}px`;

        // Centrado de la página y desplazamiento independiente.
        targetCanvas.style.left = `calc(50% + ${panX}px)`;
        targetCanvas.style.top = `calc(50% + ${panY}px)`;
        targetCanvas.style.transform = "translate(-50%, -50%)";
        targetCanvas.style.background = "#ffffff";

        const context = targetCanvas.getContext("2d", {
            alpha: true
        });

        if (!context) {
            throw new Error("No se pudo crear el contexto gráfico.");
        }

        // No pintar el fondo del contenedor.
        // El blanco pertenece únicamente a la página PDF.
        context.clearRect(
            0, 0, targetCanvas.width, targetCanvas.height
        );

        const renderTask = page.render({
            canvasContext: context,
            viewport,
            transform: [
                pixelRatio, 0,
                0, pixelRatio,
                0, 0
            ],
            background: "rgb(255,255,255)"
        });

        renderTasks.set(targetCanvas, renderTask);

        try {
            await renderTask.promise;
        } finally {
            if (renderTasks.get(targetCanvas) === renderTask) {
                renderTasks.delete(targetCanvas);
            }
        }

    } catch (error) {
        if (error.name !== "RenderingCancelledException") {
            throw error;
        }
    } finally {
        page.cleanup();
    }
}

function updateControls() {
    $('pageNumber').textContent = currentPage;

    $('prevButton').disabled =
        busy || !pdfDocument || currentPage <= 1;

    $('nextButton').disabled =
        busy || !pdfDocument || currentPage >= pdfDocument.numPages;
}

function waitForFlip() {
    return new Promise(resolve => {
        let finished = false;

        const finish = () => {
            if (finished) return;
            finished = true;
            turnPage.removeEventListener('animationend', onEnd);
            clearTimeout(fallback);
            resolve();
        };

        const onEnd = event => {
            if (event.target === turnPage) finish();
        };

        const fallback = setTimeout(finish, 1100);
        turnPage.addEventListener('animationend', onEnd);
    });
}

async function turn(direction) {
    if (!pdfDocument || busy) return;

    const target = currentPage + direction;

    if (target < 1 || target > pdfDocument.numPages) return;

    busy = true;
    updateControls();

    try {
        await drawPage(target, underCanvas);

        turnPage.classList.remove('turn-prev', 'turn-next');
        void turnPage.offsetWidth;

        turnPage.classList.add(
            direction > 0 ? 'turn-next' : 'turn-prev'
        );

        await waitForFlip();

        currentPage = target;
        await drawPage(currentPage, turnCanvas);

        turnPage.classList.remove('turn-prev', 'turn-next');

        const followingPage = currentPage + 1;

        if (followingPage <= pdfDocument.numPages) {
            await drawPage(followingPage, underCanvas);
        } else {
            clearCanvas(underCanvas);
        }

    } catch (error) {
        console.error('Error al pasar página:', error);
        turnPage.classList.remove('turn-prev', 'turn-next');
        showMessage('Error al cambiar de página: ' + error.message, true);
    } finally {
        busy = false;
        updateControls();
    }
}

$('prevButton').addEventListener('click', () => turn(-1));
$('nextButton').addEventListener('click', () => turn(1));

// Redibuja las dos páginas al cambiar el zoom o las dimensiones.
let redrawFrame = 0;

function scheduleRedraw() {
    if (!pdfDocument || busy) return;

    cancelAnimationFrame(redrawFrame);

    redrawFrame = requestAnimationFrame(async () => {
        if (!pdfDocument || busy) return;

        try {
            await drawPage(currentPage, turnCanvas);

            const nextPage = currentPage + 1;

            if (nextPage <= pdfDocument.numPages) {
                await drawPage(nextPage, underCanvas);
            } else {
                clearCanvas(underCanvas);
            }
        } catch (error) {
            console.error('Error al actualizar la resolución:', error);
        }
    });
}

window.addEventListener('resize', scheduleRedraw);

// Gestos: pellizco para ampliar, arrastre para desplazarse,
// deslizamiento horizontal para cambiar de página.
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

book.addEventListener('touchstart', event => {
    if (!pdfDocument || busy) return;

    if (event.touches.length === 2) {
        const a = event.touches[0];
        const b = event.touches[1];
        const mid = midpoint(a, b);

        gesture = {
            mode: 'pinch',
            startDistance: distance(a, b),
            startZoom: zoom,
            startPanX: panX,
            startPanY: panY,
            startMidX: mid.x,
            startMidY: mid.y,
            moved: true
        };
    } else if (event.touches.length === 1) {
        const touch = event.touches[0];

        gesture = {
            mode: zoom > 1 ? 'pan' : 'swipe',
            startX: touch.clientX,
            startY: touch.clientY,
            lastX: touch.clientX,
            lastY: touch.clientY,
            startPanX: panX,
            startPanY: panY,
            moved: false
        };
    }
}, { passive: true });

book.addEventListener('touchmove', event => {
    if (!gesture || !pdfDocument || busy) return;

    if (event.touches.length === 2 && gesture.mode === 'pinch') {
        event.preventDefault();

        const a = event.touches[0];
        const b = event.touches[1];
        const mid = midpoint(a, b);

        const ratio = distance(a, b) / gesture.startDistance;
        const nextZoom = Math.max(
            MIN_ZOOM,
            Math.min(MAX_ZOOM, gesture.startZoom * ratio)
        );

        const rect = book.getBoundingClientRect();
        const centerX = rect.width / 2;
        const centerY = rect.height / 2;

        const anchorX =
            (gesture.startMidX - rect.left - centerX - gesture.startPanX)
            / gesture.startZoom;

        const anchorY =
            (gesture.startMidY - rect.top - centerY - gesture.startPanY)
            / gesture.startZoom;

        zoom = nextZoom;
        panX = mid.x - rect.left - centerX - anchorX * zoom;
        panY = mid.y - rect.top - centerY - anchorY * zoom;

        if (zoom === 1) {
            panX = 0;
            panY = 0;
        }

        gesture.moved = true;
        updateZoomControls();
        scheduleRedraw();

    } else if (event.touches.length === 1 && gesture.mode === 'pan') {
        event.preventDefault();

        const touch = event.touches[0];
        const dx = touch.clientX - gesture.lastX;
        const dy = touch.clientY - gesture.lastY;

        panX += dx;
        panY += dy;

        gesture.lastX = touch.clientX;
        gesture.lastY = touch.clientY;
        gesture.moved = true;

        scheduleRedraw();
    } else if (event.touches.length === 1 && gesture.mode === 'swipe') {
        const touch = event.touches[0];

        if (Math.abs(touch.clientX - gesture.startX) > 12) {
            gesture.moved = true;
        }
    }
}, { passive: false });

book.addEventListener('touchend', event => {
    if (!gesture) return;

    if (gesture.mode === 'swipe' && gesture.moved) {
        const touch = event.changedTouches[0];
        const delta = touch.clientX - gesture.startX;

        if (Math.abs(delta) > 45) {
            turn(delta < 0 ? 1 : -1);
        }
    }

    if (gesture.moved) {
        suppressClickUntil = Date.now() + 500;
    }

    if (event.touches.length === 1 && zoom > 1) {
        const touch = event.touches[0];
        gesture = {
            mode: 'pan',
            lastX: touch.clientX,
            lastY: touch.clientY,
            moved: true
        };
    } else if (event.touches.length === 0) {
        gesture = null;
    }
}, { passive: true });

book.addEventListener('touchcancel', () => {
    gesture = null;
}, { passive: true });

book.addEventListener('click', event => {
    if (!pdfDocument || busy) return;
    if (Date.now() < suppressClickUntil) return;
    if (zoom > 1) return;

    const rect = book.getBoundingClientRect();
    const x = event.clientX - rect.left;

    if (x > rect.width * 0.58) {
        turn(1);
    } else if (x < rect.width * 0.42) {
        turn(-1);
    }
});

window.addEventListener('keydown', event => {
    if (reader.hidden || busy) return;

    if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        turn(1);
    }

    if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        turn(-1);
    }

    if (event.key === '+' || event.key === '=') {
        changeZoom(1.25);
    }

    if (event.key === '-') {
        changeZoom(1 / 1.25);
    }

    if (event.key === 'Escape') {
        resetZoom();
    }
});

updateZoomControls();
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
