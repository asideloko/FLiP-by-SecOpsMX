import test from 'node:test';
import assert from 'node:assert/strict';
import { createInkAnnotationData, hexToRgb, constrainToHorizontal } from '../src/inkAnnotations.js';

test('creates a PDF.js Ink editor record in PDF coordinates', () => {
    const record = createInkAnnotationData({
        pageIndex: 2,
        points: [10, 20, 40, 50, 30, 80],
        color: [255, 235, 59],
        opacity: 0.4,
        thickness: 6,
        rotation: 90
    });
    assert.equal(record.annotationType, 15);
    assert.equal(record.pageIndex, 2);
    assert.equal(record.rotation, 90);
    assert.deepEqual(record.rect, [7, 17, 43, 83]);
    assert.deepEqual(record.paths.points, [[10, 20, 40, 50, 30, 80]]);
    assert.deepEqual(record.paths.lines, [[
        NaN, NaN, NaN, NaN, 10, 20,
        NaN, NaN, NaN, NaN, 40, 50,
        NaN, NaN, NaN, NaN, 30, 80
    ]]);
    assert.equal(record.opacity, 0.4);
});

test('converts hex colors to RGB', () => {
    assert.deepEqual(hexToRgb('#ffeb3b'), [255, 235, 59]);
});

test('clamps opacity to the PDF.js-supported range', () => {
    const record = createInkAnnotationData({
        pageIndex: 0, points: [1, 2, 3, 4], color: [0, 0, 0], opacity: 2
    });
    assert.equal(record.opacity, 1);
});

test('rejects malformed paths and invalid color/opacity values', () => {
    assert.throws(() => createInkAnnotationData({
        pageIndex: 0, points: [1, 2], color: [0, 0, 0]
    }));
    assert.throws(() => createInkAnnotationData({
        pageIndex: 0, points: [1, 2, 3, 4], color: [0, 0.5, 0]
    }));
    assert.throws(() => createInkAnnotationData({
        pageIndex: 0, points: [1, 2, 3, 4], color: [0, 0, 0], opacity: NaN
    }));
    assert.throws(() => createInkAnnotationData({
        pageIndex: 0, points: [1, 2, 3, 4], color: [0, 0, 0], rotation: 45
    }));
});

import { findStrokeToErase } from '../src/inkEraser.js';

test('eraser selects the nearest stroke within its hit radius', () => {
    const strokes = [
        { points: [0, 0, 100, 0] },
        { points: [0, 30, 100, 30] }
    ];
    const identity = (x, y) => ({ x, y });
    assert.equal(findStrokeToErase(strokes, { x: 40, y: 27 }, identity, 8), 1);
    assert.equal(findStrokeToErase(strokes, { x: 40, y: 14 }, identity, 8), -1);
});

test('eraser handles a single-point segment and ignores malformed strokes', () => {
    const strokes = [
        { points: [NaN, 0, 10, 0] },
        { points: [5, 5, 5, 5] }
    ];
    assert.equal(findStrokeToErase(strokes, { x: 6, y: 5 }, (x, y) => ({ x, y }), 3), 1);
});


test('keeps underline horizontal while following the finger horizontally', () => {
    const start = { x: 12, y: 48 };
    assert.deepEqual(constrainToHorizontal(start, { x: 35, y: 53 }), { x: 35, y: 48 });
    assert.deepEqual(constrainToHorizontal(start, { x: 70, y: 39 }), { x: 70, y: 48 });
});

test('rejects invalid points for horizontal underline constraint', () => {
    assert.throws(() => constrainToHorizontal({ x: 0, y: NaN }, { x: 2, y: 3 }));
    assert.throws(() => constrainToHorizontal({ x: 0, y: 1 }, { x: Infinity, y: 3 }));
});
