import fs from 'fs';
import path from 'path';
import os from 'os';

export interface MobileCaptureSession {
    code: string;
    type: string;
    props: Record<string, any>;
    html?: string;
    createdAt: number;
    lastSeen: number;
    status: 'waiting' | 'connected' | 'uploading' | 'completed';
}

const CAPTURE_DIR = path.join(os.tmpdir(), 'svelteframe-mobile-capture');
if (!fs.existsSync(CAPTURE_DIR)) {
    try {
        fs.mkdirSync(CAPTURE_DIR, { recursive: true });
    } catch (e) {
        console.error('[CaptureSession] Failed to create capture temp directory:', e);
    }
}

function getMetaPath(code: string) {
    return path.join(CAPTURE_DIR, `${code}.meta.json`);
}

function getResultPath(code: string) {
    return path.join(CAPTURE_DIR, `${code}.result.json`);
}

function getUploadingPath(code: string) {
    return path.join(CAPTURE_DIR, `${code}.uploading`);
}

const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes

// Periodic cleanup task
const g = globalThis as any;
if (!g.__capture_cleanup_initialized) {
    setInterval(() => {
        try {
            if (!fs.existsSync(CAPTURE_DIR)) return;
            const files = fs.readdirSync(CAPTURE_DIR);
            const now = Date.now();
            for (const file of files) {
                const filePath = path.join(CAPTURE_DIR, file);
                try {
                    const stats = fs.statSync(filePath);
                    if (now - stats.mtimeMs > SESSION_TTL_MS) {
                        fs.unlinkSync(filePath);
                        console.log(`[CaptureSession:Cleanup] Removed expired file: ${file}`);
                    }
                } catch { }
            }
        } catch (e) {
            console.error('[CaptureSession:Cleanup] Error during session cleanup:', e);
        }
    }, 60000);
    g.__capture_cleanup_initialized = true;
}

export function createCaptureSession(code: string, type: string, props: Record<string, any> = {}, html: string = '') {
    deleteCaptureSession(code); // Clean up any existing session with same code
    const now = Date.now();
    const meta: MobileCaptureSession = {
        code,
        type,
        props,
        html,
        createdAt: now,
        lastSeen: now,
        status: 'waiting'
    };
    try {
        fs.writeFileSync(getMetaPath(code), JSON.stringify(meta, null, 2), 'utf-8');
        console.log(`[CaptureSession:${code}] Created disk session (type: ${type})`);
    } catch (e) {
        console.error(`[CaptureSession:${code}] Failed to write meta file:`, e);
    }
}

export function touchSession(code: string): boolean {
    const metaPath = getMetaPath(code);
    if (!fs.existsSync(metaPath)) {
        console.warn(`[CaptureSession:${code}] Keepalive touch failed — meta file not found`);
        return false;
    }
    try {
        const meta: MobileCaptureSession = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
        meta.lastSeen = Date.now();
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf-8');
        console.log(`[CaptureSession:${code}] Keepalive touch (status: ${meta.status})`);
        return true;
    } catch (e) {
        console.error(`[CaptureSession:${code}] Failed to touch session:`, e);
        return false;
    }
}

export function updateCaptureStatus(code: string, status: MobileCaptureSession['status']): boolean {
    const metaPath = getMetaPath(code);
    if (!fs.existsSync(metaPath)) {
        console.warn(`[CaptureSession:${code}] Update status to '${status}' failed — meta file not found`);
        return false;
    }
    try {
        const meta: MobileCaptureSession = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
        const oldStatus = meta.status;
        meta.status = status;
        meta.lastSeen = Date.now();
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf-8');
        console.log(`[CaptureSession:${code}] Status updated: ${oldStatus} -> ${status}`);
        return true;
    } catch (e) {
        console.error(`[CaptureSession:${code}] Failed to update status:`, e);
        return false;
    }
}

export function getCaptureSession(code: string) {
    const metaPath = getMetaPath(code);
    if (!fs.existsSync(metaPath)) return null;
    try {
        const meta: MobileCaptureSession = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
        const resultPath = getResultPath(code);
        const uploadingPath = getUploadingPath(code);

        let result: any = undefined;
        if (fs.existsSync(resultPath)) {
            try {
                result = JSON.parse(fs.readFileSync(resultPath, 'utf-8'));
            } catch (e) {
                console.error(`[CaptureSession:${code}] Failed reading result file:`, e);
            }
        }

        let bytesUploaded = 0;
        if (fs.existsSync(uploadingPath)) {
            try {
                bytesUploaded = fs.statSync(uploadingPath).size;
            } catch { }
        }

        return {
            ...meta,
            result,
            bytesUploaded
        };
    } catch (e) {
        console.error(`[CaptureSession:${code}] Failed reading meta session file:`, e);
        return null;
    }
}

export function writeUploadingChunk(code: string, chunk: Buffer) {
    const uploadingPath = getUploadingPath(code);
    try {
        fs.appendFileSync(uploadingPath, chunk);
        updateCaptureStatus(code, 'uploading');
    } catch (e) {
        console.error(`[CaptureSession:${code}] Failed writing upload chunk:`, e);
    }
}

export function submitCaptureResult(code: string, result: any) {
    const metaPath = getMetaPath(code);
    if (!fs.existsSync(metaPath)) {
        console.warn(`[CaptureSession:${code}] Submit result failed — meta file not found`);
        return false;
    }
    try {
        const resultPath = getResultPath(code);
        const uploadingPath = getUploadingPath(code);

        fs.writeFileSync(resultPath, JSON.stringify(result), 'utf-8');

        // Delete uploading temp file if it exists
        if (fs.existsSync(uploadingPath)) {
            try { fs.unlinkSync(uploadingPath); } catch { }
        }

        updateCaptureStatus(code, 'completed');
        const sizeStr = typeof result === 'string' ? `${result.length} chars` : typeof result === 'object' ? `${JSON.stringify(result).length} chars` : typeof result;
        console.log(`[CaptureSession:${code}] Submitted result to disk (${sizeStr})`);
        return true;
    } catch (e) {
        console.error(`[CaptureSession:${code}] Failed writing result to disk:`, e);
        return false;
    }
}

export function deleteCaptureSession(code: string) {
    const metaPath = getMetaPath(code);
    const resultPath = getResultPath(code);
    const uploadingPath = getUploadingPath(code);

    try { if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath); } catch { }
    try { if (fs.existsSync(resultPath)) fs.unlinkSync(resultPath); } catch { }
    try { if (fs.existsSync(uploadingPath)) fs.unlinkSync(uploadingPath); } catch { }
    console.log(`[CaptureSession:${code}] Disk files cleaned up`);
}
