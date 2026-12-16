import { promises as fs } from 'fs';
import path from 'path';
import { json } from '@sveltejs/kit';
import { spawn } from 'child_process';
import { Jimp } from 'jimp';
import type { RequestHandler } from './$types';
import { hasPermission } from '$routes/svelteframe/lib/client/access';
import { writeFileAtomic } from '$routes/svelteframe/lib/server/file-utils';

export const POST: RequestHandler = async ({ request, locals }: any) => {
    const { user } = locals;

    const formData = await request.formData();
    const files = formData.getAll('files') as File[];
    const targetDir = (formData.get('targetDir') as string) || 'static/images';
    const optimize = formData.get('optimize') === 'true';

    // Permission check
    if (!user || !hasPermission(user, targetDir.endsWith('/') ? targetDir : targetDir + '/', 'W')) {
        return json({ error: 'Permission denied.' }, { status: 403 });
    }

    const results = [];

    for (const file of files) {
        console.log(`[Media API] Processing file: ${file.name}`);
        try {
            const filename = file.name;
            const absoluteBase = path.resolve(process.cwd(), targetDir);
            const destinationPath = path.join(absoluteBase, filename);
            const destDir = path.dirname(destinationPath);

            await fs.mkdir(destDir, { recursive: true });

            const buffer = Buffer.from(await file.arrayBuffer());
            await writeFileAtomic(destinationPath, buffer);
            console.log(`[Media API] Saved: ${filename}`);

            if (optimize) {
                const ext = path.extname(filename).toLowerCase();
                if (ext === '.pdf') {
                    console.log(`[Media API] Starting PDF Optimization: ${filename}`);
                    await optimizePdf(destinationPath);
                } else if (['.jpg', '.jpeg', '.png'].includes(ext)) {
                    console.log(`[Media API] Starting Image Optimization: ${filename}`);
                    await optimizeImage(destinationPath);
                }
            }

            results.push({ name: filename, success: true });
        } catch (e: any) {
            console.error(`Upload/Optimize failed for ${file.name}:`, e);
            results.push({ name: file.name, success: false, error: e.message });
        }
    }

    console.log(`[Media API] POST Upload Done. Returning Response.`);
    return json({ success: true, results });
};

async function optimizePdf(filePath: string) {
    const dir = path.dirname(filePath);
    const ext = path.extname(filePath);
    const base = path.basename(filePath, ext);
    const tempPath = path.join(dir, `${base}_opt${ext}`);

    console.log(`[GS] Calling ghostscript for: ${filePath}`);

    try {
        await new Promise<void>((resolve, reject) => {
            const gs = spawn('gs', [
                '-sDEVICE=pdfwrite',
                '-dCompatibilityLevel=1.4',
                '-dPDFSETTINGS=/ebook',
                '-dNOPAUSE',
                '-dQUIET',
                '-dBATCH',
                `-sOutputFile=${tempPath}`,
                filePath
            ]);

            gs.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(`Ghostscript exited with code ${code}`));
            });

            gs.on('error', (err) => {
                reject(err);
            });
        });

        const oldStats = await fs.stat(filePath);
        const newStats = await fs.stat(tempPath);

        if (newStats.size < oldStats.size) {
            await fs.rename(tempPath, filePath);
            console.log(`[Media API] PDF Optimized: ${filePath} (${oldStats.size} -> ${newStats.size})`);
        } else {
            await fs.unlink(tempPath);
            console.log(`[Media API] PDF optimization did not reduce size: ${filePath}`);
        }
    } catch (err) {
        console.error(`[Media API] GS execution failed:`, err);
        throw err;
    }
}

async function optimizeImage(filePath: string) {
    const image = await Jimp.read(filePath);
    const { width: originalWidth } = image.bitmap;
    const dir = path.dirname(filePath);
    const ext = path.extname(filePath);
    const name = path.basename(filePath, ext);

    const widths = [1600, 1000, 800, 500];
    for (const width of widths) {
        if (originalWidth > width) {
            const resized = image.clone().resize({ w: width });
            const jpgFilename = `${name}-p-${width}.jpg`;
            const jpgPath = path.join(dir, jpgFilename);
            const jpgBuffer = await resized.getBuffer('image/jpeg', { quality: 80 });
            await writeFileAtomic(jpgPath, jpgBuffer);

            // Try WebP if possible? 
            // Jimp v1+ supports webp partially? Let's stick to JPG for reliability as per existing code.
        }
    }
}
