import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse');

export interface ExtractedPage {
    pageNumber: number;
    text: string;
}

/**
 * Extracts text from a PDF buffer, yielding text page by page.
 * Supports both the new class-based and legacy function-based pdf-parse APIs.
 */
export async function extractTextByPage(pdfBuffer: Buffer): Promise<ExtractedPage[]> {
    const pdfModule = (pdfParse.default || pdfParse);

    // Path 1: Modern class-based API (v2.x+)
    if (typeof pdfModule.PDFParse === 'function') {
        try {
            const parser = new pdfModule.PDFParse({ data: pdfBuffer });
            const result = await parser.getText();
            return (result.pages || []).map((p: any) => ({
                pageNumber: p.num || 0,
                text: p.text.trim().replace(/\s+/g, ' ')
            }));
        } catch (err: any) {
            console.error('[pdfExtractor] Modern parse failed:', err.message);
            return [];
        }
    }

    // Path 2: Legacy function-based API (v1.x) or compatibility layer
    const pages: ExtractedPage[] = [];
    const renderPage = async (pageData: any) => {
        const textContent = await pageData.getTextContent();
        let lastY: number | undefined;
        let text = '';
        for (const item of textContent.items) {
            if (lastY === item.transform[5] || !lastY) {
                text += item.str;
            } else {
                text += '\n' + item.str;
            }
            lastY = item.transform[5];
        }
        pages.push({
            pageNumber: pages.length + 1,
            text: text.trim().replace(/\s+/g, ' ')
        });
        return text;
    };

    try {
        const fn = (typeof pdfParse === 'function') ? pdfParse : (pdfParse.default || pdfParse);
        await fn(pdfBuffer, { pagerender: renderPage });
        return pages;
    } catch (err: any) {
        console.error('[pdfExtractor] Legacy parse failed:', err.message);
        return [];
    }
}
