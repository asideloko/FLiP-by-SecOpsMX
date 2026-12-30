// Geometry helpers for selecting a PDF Ink stroke with the eraser.
function distanceToSegment(point, start, end) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);
    const projection = Math.max(0, Math.min(1,
        ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
    return Math.hypot(
        point.x - (start.x + projection * dx),
        point.y - (start.y + projection * dy)
    );
}

/** Return the index of the nearest stroke within radius CSS pixels, or -1. */
export function findStrokeToErase(strokes, point, projectPoint, radius = 18) {
    let selectedIndex = -1;
    let selectedDistance = radius;

    strokes.forEach((stroke, index) => {
        const values = stroke.points;
        if (!Array.isArray(values) || values.length < 4 || values.length % 2 !== 0) return;
        let previous = projectPoint(values[0], values[1]);
        let distance = Math.hypot(point.x - previous.x, point.y - previous.y);
        for (let i = 2; i < values.length; i += 2) {
            const current = projectPoint(values[i], values[i + 1]);
            distance = Math.min(distance, distanceToSegment(point, previous, current));
            previous = current;
        }
        if (distance <= selectedDistance) {
            selectedDistance = distance;
            selectedIndex = index;
        }
    });

    return selectedIndex;
}
