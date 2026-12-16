import { Cron } from 'croner';
import { promises as fs } from 'fs';
import path from 'path';

const CRON_DATA_DIR = path.join(process.cwd(), 'data/cron');

interface JobMetadata {
    id: string;
    pattern: string;
    lastRun?: string;
    nextRun?: string;
    status: 'active' | 'paused' | 'failed';
    taskName: string;
}

const jobs: Map<string, { cron: Cron; meta: JobMetadata }> = new Map();

async function ensureDataDir() {
    await fs.mkdir(CRON_DATA_DIR, { recursive: true });
}

async function saveJobMetadata(meta: JobMetadata) {
    await ensureDataDir();
    const filePath = path.join(CRON_DATA_DIR, `${meta.id}.json`);
    await fs.writeFile(filePath, JSON.stringify(meta, null, 2));
}

async function loadJobMetadata(id: string): Promise<JobMetadata | null> {
    try {
        const filePath = path.join(CRON_DATA_DIR, `${id}.json`);
        const data = await fs.readFile(filePath, 'utf-8');
        return JSON.parse(data);
    } catch {
        return null;
    }
}

export async function registerJob(
    id: string,
    pattern: string,
    taskName: string,
    task: () => Promise<void>
) {
    const existingMeta = await loadJobMetadata(id);

    const meta: JobMetadata = {
        id,
        pattern,
        taskName,
        status: 'active',
        ...existingMeta
    };

    if (jobs.has(id)) {
        jobs.get(id)?.cron.stop();
    }

    const cron = new Cron(pattern, async (self) => {
        console.log(`[Cron] Running task: ${taskName} (${id})`);
        try {
            await task();
            meta.lastRun = new Date().toISOString();
            meta.nextRun = self.nextRun()?.toISOString();
            meta.status = 'active';
        } catch (e) {
            console.error(`[Cron] Task failed: ${taskName} (${id})`, e);
            meta.status = 'failed';
        }
        await saveJobMetadata(meta);
    });

    meta.nextRun = cron.nextRun()?.toISOString();
    await saveJobMetadata(meta);

    jobs.set(id, { cron, meta });
    console.log(`[Cron] Registered job: ${taskName} (${id}) - Next run: ${meta.nextRun}`);
}

export async function initCronService() {
    console.log('[Cron] Initializing Cron Service...');
    await ensureDataDir();
    // This function could eventually scan the data dir and restart jobs, 
    // but since our tasks are defined in code (startup.ts), 
    // they will be re-registered on startup anyway.
}
