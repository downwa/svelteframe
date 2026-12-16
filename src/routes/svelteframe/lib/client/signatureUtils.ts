export interface Point {
    x: number;
    y: number;
}

export function getXY(p: any): Point | null {
    if (Array.isArray(p)) return { x: p[0], y: p[1] };
    if (p && typeof p.x === 'number' && typeof p.y === 'number') return { x: p.x, y: p.y };
    return null;
}

export function scaleShapes(
    shapes: any[],
    originX: number,
    originY: number,
    scale: number,
    offsetX: number,
    offsetY: number
) {
    for (const s of shapes) {
        if (!s.data) continue;

        // Handle Pencil/Stroke shapes
        for (const key of ['pointCoordinatePairs', 'smoothedPointCoordinatePairs']) {
            if (s.data[key]) {
                s.data[key] = s.data[key].map((p: any) => {
                    const pt = getXY(p);
                    if (!pt) return p;
                    const nx = Math.round((pt.x - originX) * scale + offsetX);
                    const ny = Math.round((pt.y - originY) * scale + offsetY);
                    return Array.isArray(p) ? [nx, ny] : { x: nx, y: ny };
                });
            }
        }

        // Handle shapes with x, y (Text, Image, Rectangle, Ellipse, Line)
        if (s.data.x !== undefined && s.data.y !== undefined) {
            s.data.x = Math.round((s.data.x - originX) * scale + offsetX);
            s.data.y = Math.round((s.data.y - originY) * scale + offsetY);

            if (s.data.width !== undefined) s.data.width = Math.round(s.data.width * scale);
            if (s.data.height !== undefined) s.data.height = Math.round(s.data.height * scale);
            if (s.data.x1 !== undefined)
                s.data.x1 = Math.round((s.data.x1 - originX) * scale + offsetX);
            if (s.data.y1 !== undefined)
                s.data.y1 = Math.round((s.data.y1 - originY) * scale + offsetY);
            if (s.data.x2 !== undefined)
                s.data.x2 = Math.round((s.data.x2 - originX) * scale + offsetX);
            if (s.data.y2 !== undefined)
                s.data.y2 = Math.round((s.data.y2 - originY) * scale + offsetY);
        }

        if (s.data.pointSize) {
            s.data.pointSize = Math.max(1, s.data.pointSize * scale);
        }
    }
}

export function getShapesBounds(shapes: any[]) {
    let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
    for (const s of shapes) {
        // Skip our transparent "Reference Frame" when detecting user drawing bounds
        if (s.data?.isReferenceFrame) continue;

        // Skip other standard background rectangles
        if (s.className === 'Rectangle' && s.data?.x === 0 && s.data?.y === 0) continue;

        // Handle Pencil/Stroke shapes
        for (const key of ['pointCoordinatePairs', 'smoothedPointCoordinatePairs']) {
            if (s.data?.[key]) {
                for (const p of s.data[key]) {
                    const pt = getXY(p);
                    if (!pt) continue;
                    if (pt.x < minX) minX = pt.x;
                    if (pt.y < minY) minY = pt.y;
                    if (pt.x > maxX) maxX = pt.x;
                    if (pt.y > maxY) maxY = pt.y;
                }
            }
        }
        // Handle other shapes that might have x, y, width, height (e.g. Text, Images)
        if (s.data?.x !== undefined && s.data?.y !== undefined) {
            const sx = s.data.x;
            const sy = s.data.y;
            const sw = s.data.width || 0;
            const sh = s.data.height || 0;
            if (sx < minX) minX = sx;
            if (sy < minY) minY = sy;
            if (sx + sw > maxX) maxX = sx + sw;
            if (sy + sh > maxY) maxY = sy + sh;
        }
    }
    return { minX, minY, maxX, maxY };
}

/** Scale a snapshot's strokes to fit within the given target image space */
export function fitSnapshotToContainer(
    inputSnap: any,
    targetW: number,
    targetH: number
): any {
    if (!inputSnap || !inputSnap.shapes) return inputSnap;

    // Deep copy
    const snap = JSON.parse(JSON.stringify(inputSnap));

    // Remove any old reference frames
    snap.shapes = snap.shapes.filter(
        (s: any) =>
            !s.data?.isReferenceFrame &&
            !(s.className === 'Rectangle' && s.data?.x === 0 && s.data?.y === 0)
    );

    const bounds = getShapesBounds(snap.shapes);

    // If no USER shapes, provide an empty space and exit
    if (bounds.minX >= Infinity) {
        snap.imageSize = { width: targetW, height: targetH };
        snap.position = { x: 0, y: 0 };
        snap.scale = 1;
        return snap;
    }

    const drawW = bounds.maxX - bounds.minX || 1;
    const drawH = bounds.maxY - bounds.minY || 1;

    // 5% margin to prevent touching borders
    const margin = Math.round(Math.min(targetW, targetH) * 0.05);
    const availW = targetW - margin * 2;
    const availH = targetH - margin * 2;

    let scale = Math.min(availW / drawW, availH / drawH);
    if (scale > 5) scale = 5;

    const finalOffX = Math.round(margin + (availW - drawW * scale) / 2);
    const finalOffY = Math.round(margin + (availH - drawH * scale) / 2);
    console.log(`fitSnapshot: draw=${drawW}x${drawH}, scale=${scale.toFixed(4)}, offset=${finalOffX},${finalOffY}`);
    scaleShapes(snap.shapes, bounds.minX, bounds.minY, scale, finalOffX, finalOffY);

    snap.imageSize = { width: targetW, height: targetH };
    snap.position = { x: 0, y: 0 };
    snap.scale = 1;
    if (!snap.colors) snap.colors = {};
    snap.colors.background = '#ffffff';

    return snap;
}
