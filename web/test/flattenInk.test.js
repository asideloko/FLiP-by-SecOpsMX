import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import { flattenInk } from '../src/flattenInk.js';

test('writes highlights into the page content, not as annotations', async () => {
    const source = await PDFDocument.create();
    source.addPage([400, 400]);
    const bytes = await flattenInk(await source.save(), new Map([[1, [{
        points: [50, 195, 200, 195], color: '#ffeb3b', opacity: 0.38, thickness: 8
    }]]]));
    const page = (await PDFDocument.load(bytes)).getPage(0);
    assert.ok(page.node.get(PDFName.of('Contents')));
    assert.equal(page.node.get(PDFName.of('Annots'))?.size() ?? 0, 0);
});
