import { PDFDocument, rgb, LineCapStyle, BlendMode } from 'pdf-lib';
import { hexToRgb } from './inkAnnotations.js';

/**
 * Draw the highlights into the page content so that every PDF reader shows them,
 * including those that ignore annotations. Throws for encrypted documents.
 * `strokesByPage` maps 1-based page numbers to strokes in PDF user space.
 */
export async function flattenInk(originalBytes, strokesByPage) {
    const pdf = await PDFDocument.load(originalBytes, { updateMetadata: false });
    for (const [pageNumber, strokes] of strokesByPage) {
        const page = pdf.getPage(pageNumber - 1);
        for (const stroke of strokes) {
            // Each stroke is a straight underline, so its two extremes define it.
            const xs = stroke.points.filter((_, index) => index % 2 === 0);
            const ys = stroke.points.filter((_, index) => index % 2 === 1);
            page.drawLine({
                start: { x: Math.min(...xs), y: Math.min(...ys) },
                end: { x: Math.max(...xs), y: Math.max(...ys) },
                thickness: stroke.thickness,
                color: rgb(...hexToRgb(stroke.color).map(value => value / 255)),
                opacity: stroke.opacity,
                lineCap: LineCapStyle.Round,
                blendMode: BlendMode.Multiply
            });
        }
    }
    return pdf.save();
}
