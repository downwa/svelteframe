// FILE: src/routes/svelteframe/lib/server/file-utils.ts

import { promises as fs } from 'fs';
import fsSync from 'fs';
import path from 'path';

/**
 * Generates a local timestamp string in YYYY-MM-DD_HH-mm-ss format.
 */
export function getLocalTimestamp(date: Date = new Date()): string {
    const pad = (num: number) => num.toString().padStart(2, '0');
    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());
    const seconds = pad(date.getSeconds());
    const ms = date.getMilliseconds().toString().padStart(3, '0');
    return `${year}-${month}-${day}_${hours}-${minutes}-${seconds}_${ms}`;
}

/**
 * Creates a backup of a file using the naming convention:
 * backup-YYYY-MM-DD_HH-mm-ss_<filename>
 * 
 * @param filePath - The absolute path to the file to backup
 */
export async function createBackup(filePath: string): Promise<string | null> {
    try {
        const dir = path.dirname(filePath);
        const backupDir = path.join(dir, 'backups');
        await fs.mkdir(backupDir, { recursive: true });

        const fileName = path.basename(filePath);
        const timestamp = getLocalTimestamp();
        const backupFileName = `backup-${timestamp}_${fileName}`;
        const backupPath = path.join(backupDir, backupFileName);

        const content = await fs.readFile(filePath, 'utf-8');
        await fs.writeFile(backupPath, content, 'utf-8');

        return backupPath;
    } catch (error: any) {
        if (error.code !== 'ENOENT') {
            console.warn(`Failed to create backup for ${filePath}:`, error);
        }
        return null;
    }
}


/**
 * Restore the most recent editor backup of a file, used when the
 * current content no longer parses (a save corrupted it). Only
 * reverts when the newest backup was taken shortly before the file's
 * last modification (i.e. it really is the pre-save copy of the most
 * recent change), so a file broken by hand long after the last
 * editor save is not silently rolled back.
 *
 * Returns the backup file name restored, or null if none applied.
 */
export async function revertToLatestBackup(filePath: string): Promise<string | null> {
    try {
        const dir = path.dirname(filePath);
        const backupDir = path.join(dir, 'backups');
        const fileName = path.basename(filePath);
        const entries = await fs.readdir(backupDir);
        const backups = entries
            .filter((f) => f.startsWith('backup-') && f.endsWith(`_${fileName}`))
            .sort()
            .reverse();
        if (backups.length === 0) return null;

        const backupPath = path.join(backupDir, backups[0]);
        const [fileStat, backupStat] = await Promise.all([fs.stat(filePath), fs.stat(backupPath)]);
        const ageMs = fileStat.mtimeMs - backupStat.mtimeMs;
        if (ageMs < 0 || ageMs > 24 * 60 * 60 * 1000) return null;

        const [current, backup] = await Promise.all([
            fs.readFile(filePath, 'utf-8'),
            fs.readFile(backupPath, 'utf-8')
        ]);
        if (current === backup) return null;

        await writeFileAtomic(filePath, backup);
        return backups[0];
    } catch (error: any) {
        if (error.code !== 'ENOENT') {
            console.warn(`Failed to revert ${filePath} from backup:`, error);
        }
        return null;
    }
}

/**
 * Atomically write data to a file using temp file + rename pattern.
 * This prevents partial writes from corrupting the file.
 * 
 * The rename operation is atomic on most filesystems, meaning the file
 * will either be fully written or not written at all - no partial writes.
 * 
 * @param filePath - The target file path
 * @param data - The data to write (string or Buffer)
 * @param encoding - The encoding to use (default: 'utf-8')
 */
export async function writeFileAtomic(
    filePath: string,
    data: string | Buffer,
    encoding: BufferEncoding = 'utf-8'
): Promise<void> {
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    const tempPath = `${filePath}.tmp`;

    try {
        // Write to temp file
        if (typeof data === 'string') {
            await fs.writeFile(tempPath, data, encoding);
        } else {
            await fs.writeFile(tempPath, data);
        }

        // Atomic rename (this is the key operation)
        // On most filesystems, this is guaranteed to be atomic
        await fs.rename(tempPath, filePath);
    } catch (error) {
        // Clean up temp file if it exists
        try {
            await fs.unlink(tempPath);
        } catch {
            // Ignore cleanup errors - temp file might not exist
        }
        throw error;
    }
}

/**
 * Synchronous version of writeFileAtomic for cases where async is not possible.
 * 
 * @param filePath - The target file path
 * @param data - The data to write (string or Buffer)
 * @param encoding - The encoding to use (default: 'utf-8')
 */
export function writeFileAtomicSync(
    filePath: string,
    data: string | Buffer,
    encoding: BufferEncoding = 'utf-8'
): void {
    const dir = path.dirname(filePath);
    fsSync.mkdirSync(dir, { recursive: true });
    const tempPath = `${filePath}.tmp`;

    try {
        if (typeof data === 'string') {
            fsSync.writeFileSync(tempPath, data, encoding);
        } else {
            fsSync.writeFileSync(tempPath, data);
        }

        fsSync.renameSync(tempPath, filePath);
    } catch (error) {
        try {
            fsSync.unlinkSync(tempPath);
        } catch {
            // Ignore cleanup errors
        }
        throw error;
    }
}

/**
 * In-memory lock for preventing concurrent writes to the same file.
 * Only needed for single-server deployments.
 * 
 * This prevents race conditions where two operations try to write to
 * the same file simultaneously.
 */
const fileLocks = new Map<string, Promise<void>>();

/**
 * Execute a function with an exclusive lock on a given key.
 * 
 * This ensures that only one operation can execute at a time for a given key.
 * Useful for preventing concurrent writes to the same file.
 * 
 * @param key - A unique key to lock on (e.g., "user:email@example.com")
 * @param fn - The function to execute while holding the lock
 * @returns The result of the function
 * 
 * @example
 * await withFileLock('user:john@example.com', async () => {
 *   await writeFileAtomic('data/users/john@example.com.json', data);
 * });
 */
export async function withFileLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    // Wait for any existing lock on this key
    if (fileLocks.has(key)) {
        console.log(`[Lock] Waiting for lock: ${key}...`);
        while (fileLocks.has(key)) {
            await fileLocks.get(key);
        }
        console.log(`[Lock] Lock acquired: ${key}`);
    }

    // Create new lock
    let resolve: () => void;
    const lock = new Promise<void>((r) => (resolve = r));
    fileLocks.set(key, lock);

    try {
        return await fn();
    } finally {
        fileLocks.delete(key);
        resolve!();
        // console.log(`[Lock] Lock released: ${key}`);
    }
}

/**
 * Checks if the current environment is "editable" (i.e. has a src folder).
 * This is used to hide editing features in compiled production builds.
 */
export function isEditable(): boolean {
    // In a standard SvelteKit layout, src is in the project root.
    // When compiled/deployed, typically only the build/ (or .svelte-kit/) exists.
    return fsSync.existsSync(path.resolve('src'));
}
