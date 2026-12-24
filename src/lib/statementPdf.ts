/**
 * Turns a PDF into lines of text, on this device. Pieces of text at the same height become one line,
 * left to right; a wide gap between two pieces (a new column) becomes three spaces.
 */

export type PdfResult =
    | { ok: true; lines: string[] }
    | { ok: false; reason: 'password' | 'wrong-password' | 'no-text' | 'unreadable' };

export interface TextPiece { text: string; x: number; y: number; width: number; size: number }

export function joinPieces(pieces: TextPiece[]): string[] {
    const rows: { y: number; pieces: TextPiece[] }[] = [];
    for (const p of [...pieces].filter((q) => q.text.trim()).sort((a, b) => b.y - a.y)) {
        const row = rows[rows.length - 1];
        if (row && Math.abs(row.y - p.y) <= Math.max(2, p.size * 0.35)) row.pieces.push(p);
        else rows.push({ y: p.y, pieces: [p] });
    }
    return rows.map((row) => {
        let line = '';
        let end = 0;
        for (const p of row.pieces.sort((a, b) => a.x - b.x)) {
            const gap = p.x - end;
            if (line) line += gap > p.size * 1.2 ? '   ' : gap > p.size * 0.12 ? ' ' : '';
            line += p.text;
            end = p.x + p.width;
        }
        return line.trim();
    }).filter(Boolean);
}

type PdfJs = typeof import('pdfjs-dist');

/** The PDF reader is large, so it's only loaded when a statement is opened. */
async function loadPdfJs(): Promise<PdfJs> {
    const [pdfjs, worker] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs') as unknown as Promise<PdfJs>,
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
}

/** `password` is only used to open this file; it isn't stored. */
export async function readPdfLines(data: ArrayBuffer, password?: string, load: () => Promise<PdfJs> = loadPdfJs): Promise<PdfResult> {
    let task: ReturnType<PdfJs['getDocument']> | undefined;
    try {
        const pdfjs = await load();
        // A copy: the reader takes over the memory it's given, and a locked file is opened twice
        task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), password: password || undefined });
        const pdf = await task.promise;
        const lines: string[] = [];
        for (let n = 1; n <= pdf.numPages; n++) {
            const content = await (await pdf.getPage(n)).getTextContent();
            const pieces: TextPiece[] = [];
            for (const item of content.items) {
                if (!('str' in item)) continue;
                const [, , c, d, x, y] = item.transform as number[];
                pieces.push({ text: item.str, x, y, width: item.width, size: Math.hypot(c, d) || item.height || 8 });
            }
            lines.push(...joinPieces(pieces));
        }
        return lines.length ? { ok: true, lines } : { ok: false, reason: 'no-text' };
    } catch (e) {
        if ((e as Error)?.name === 'PasswordException') return { ok: false, reason: password ? 'wrong-password' : 'password' };
        console.error(e);
        return { ok: false, reason: 'unreadable' };
    } finally {
        void task?.destroy();
    }
}
