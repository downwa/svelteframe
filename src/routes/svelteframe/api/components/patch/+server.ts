import { json } from '@sveltejs/kit';
import { readFile } from 'fs/promises';
import { join } from 'path';
import type { RequestHandler } from './$types';
import { createBackup, writeFileAtomic } from '$routes/svelteframe/lib/server/file-utils';
import * as svelte from 'svelte/compiler';
import { recordModifiedFile } from '$routes/svelteframe/lib/server/live-registry';

export const POST: RequestHandler = async ({ request, locals }: any) => {
    try {
        const { filePath, start, end, newContent, expectedContent, outputSuffix = '', fullReplace = false } = await request.json();

        if (!filePath || newContent === undefined) {
            return json({ success: false, error: 'Missing parameters' }, { status: 400 });
        }

        if (!fullReplace && (start === undefined || end === undefined)) {
            return json({ success: false, error: 'Missing range for partial patch' }, { status: 400 });
        }

        const absolutePath = join(process.cwd(), filePath);

        // 1. Read Original (needed for partial patch or size validation)
        const originalContent = await readFile(absolutePath, 'utf-8');

        if (!fullReplace && (start < 0 || end > originalContent.length || start > end)) {
            return json({ success: false, error: 'Invalid range' }, { status: 400 });
        }

        // Refuse to splice at stale offsets: if the caller knows what
        // the range should currently contain and it doesn't, the file
        // changed since the segment was analyzed (e.g. an earlier save
        // shifted offsets) and writing would corrupt surrounding markup.
        if (!fullReplace && expectedContent !== undefined && originalContent.slice(start, end) !== expectedContent) {
            console.error(`[PATCH] Stale segment range for ${filePath} [${start}, ${end}); refusing to write.`);
            return json({
                success: false,
                code: 'stale-segment',
                error: 'The page changed since this content was loaded, so the edit was not saved. The editor has been reloaded; please make the edit again.'
            }, { status: 409 });
        }

        console.log(`[PATCH] ${fullReplace ? 'Full Replace' : 'Partial Patch'} File:`, filePath);

        // 2. Create Backup (if overwriting actual file)
        if (!outputSuffix) {
            const backupPath = await createBackup(absolutePath);
            if (backupPath) {
                console.log(`[PATCH] Backup created: ${backupPath}`);
            }
        }

        // 3. Determine Content
        const patchedContent = fullReplace ? newContent : originalContent.slice(0, start) + newContent + originalContent.slice(end);

        // Never write a .svelte file that no longer parses.
        if (filePath.endsWith('.svelte')) {
            try {
                svelte.parse(patchedContent);
            } catch (parseError: any) {
                console.error(`[PATCH] Refusing to write unparseable ${filePath}:`, parseError);
                return json({
                    success: false,
                    code: 'invalid-result',
                    error: 'That change would have broken the page, so it was not saved. Details are in the server log; please report this to the developer so it can be fixed.'
                }, { status: 422 });
            }
        }

        // 4. Determine Output Path
        const outputPath = outputSuffix ? absolutePath + outputSuffix : absolutePath;

        // 5. Atomic Write
        await writeFileAtomic(outputPath, patchedContent);
        await recordModifiedFile(filePath, locals?.user?.username || null).catch(() => {});

        return json({
            success: true,
            outputPath: outputPath.substring(process.cwd().length + 1).replace(/\\/g, '/')
        });
    } catch (e: any) {
        console.error('Error patching component:', e);
        return json({ success: false, error: e.message }, { status: 500 });
    }
};

