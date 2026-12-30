function toLine(points) {
    const line = [];
    for (let index = 0; index < points.length; index += 2) {
        line.push(NaN, NaN, NaN, NaN, points[index], points[index + 1]);
    }
    return line;
}

/**
 * Build the serialized Ink editor record consumed by PDF.js saveDocument().
 * Coordinates are PDF user-space points (not CSS pixels).
 */
export function createInkAnnotationData({
    pageIndex,
    points,
    color,
    opacity = 0.38,
    thickness = 6,
    rotation = 0,
    id = null
}) {
    if (!Number.isInteger(pageIndex) || pageIndex < 0) {
        throw new TypeError('pageIndex must be a non-negative integer');
    }
    if (!Array.isArray(points) || points.length < 4 || points.length % 2 !== 0) {
        throw new TypeError('An ink path needs at least two coordinate pairs');
    }
    if (!Array.isArray(color) || color.length !== 3 ||
        color.some(value => !Number.isInteger(value) || value < 0 || value > 255)) {
        throw new TypeError('color must contain three RGB values');
    }
    if (!Number.isFinite(thickness) || thickness <= 0) {
        throw new TypeError('thickness must be positive');
    }
    if (!Number.isFinite(opacity)) {
        throw new TypeError('opacity must be finite');
    }
    if (![0, 90, 180, 270].includes(rotation)) {
        throw new TypeError('rotation must be 0, 90, 180, or 270 degrees');
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let index = 0; index < points.length; index += 2) {
        const x = points[index];
        const y = points[index + 1];
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            throw new TypeError('Ink coordinates must be finite');
        }
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
    }

    const margin = thickness / 2;
    const rect = [minX - margin, minY - margin, maxX + margin, maxY + margin];

    return {
        annotationType: 15, // AnnotationEditorType.INK in PDF.js.
        pageIndex,
        rect,
        rotation,
        structTreeParentId: null,
        popupRef: '',
        id,
        deleted: false,
        color: [...color],
        opacity: Math.max(0, Math.min(1, opacity)),
        thickness,
        paths: {
            // saveDocument() draws the appearance from `lines`: six values per
            // vertex, with NaN control points meaning a straight segment.
            lines: [toLine(points)],
            points: [[...points]]
        }
    };
}

export function hexToRgb(hex) {
    const match = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
    if (!match) throw new TypeError('Invalid RGB hex color');
    return match.slice(1).map(value => Number.parseInt(value, 16));
}

/** Keep the underline on its initial baseline while following horizontal finger movement. */
export function constrainToHorizontal(startPoint, currentPoint) {
    if (!startPoint || !currentPoint ||
        !Number.isFinite(startPoint.y) || !Number.isFinite(currentPoint.x)) {
        throw new TypeError('A valid start and current point are required');
    }
    return { x: currentPoint.x, y: startPoint.y };
}
