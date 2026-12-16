// FILE: src/routes/svelteframe/lib/server/git-utils.ts
import { env } from '$env/dynamic/private';
import path from 'path';

// Target repository for content-edit pull requests, configured per site
// (e.g. SVELTEFRAME_GITHUB_REPO=owner/repo). Unset disables the PR flow.
const GITHUB_REPO = env.SVELTEFRAME_GITHUB_REPO || '';

/**
 * Creates a Pull Request on GitHub for a specific file change.
 * This is used in the 'pre-dev' stage to allow non-technical users to submit edits.
 */
export async function createPullRequest(filePath: string, content: string, message: string) {
    const token = env.SVELTEFRAME_GH_TOKEN;

    if (!token) {
        console.error('[GitUtils] SVELTEFRAME_GH_TOKEN is not set. Cannot create Pull Request.');
        throw new Error('GitHub integration is not configured (missing SVELTEFRAME_GH_TOKEN).');
    }

    if (!GITHUB_REPO.includes('/')) {
        console.error('[GitUtils] SVELTEFRAME_GITHUB_REPO is not set. Cannot create Pull Request.');
        throw new Error('GitHub integration is not configured (missing SVELTEFRAME_GITHUB_REPO).');
    }

    const [owner, repo] = GITHUB_REPO.split('/');
    const baseUrl = `https://api.github.com/repos/${owner}/${repo}`;
    const headers = {
        'Authorization': `token ${token}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
        'User-Agent': 'SvelteFrame-App'
    };

    const timestamp = new Date().getTime();
    const branchName = `content-edit-${timestamp}`;
    const baseBranch = env.SVELTEFRAME_GITHUB_BASE_BRANCH || 'main'; // Target branch for PRs

    console.log(`[GitUtils] Starting PR process for ${filePath} on branch ${branchName}...`);

    try {
        // 1. Get the SHA of the base branch (base branch)
        const refRes = await fetch(`${baseUrl}/git/ref/heads/${baseBranch}`, { headers });
        if (!refRes.ok) throw new Error(`Failed to get base branch ref: ${refRes.statusText}`);
        const refData: any = await refRes.json();
        const baseSha = refData.object.sha;

        // 2. Create a new branch from the base branch
        const createBranchRes = await fetch(`${baseUrl}/git/refs`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                ref: `refs/heads/${branchName}`,
                sha: baseSha
            })
        });
        if (!createBranchRes.ok) {
            const err = await createBranchRes.json();
            throw new Error(`Failed to create branch: ${err.message || createBranchRes.statusText}`);
        }

        // 3. Get the current file's SHA (if it exists) to update it
        // We'll look it up on the newly created branch (which is the same as dev)
        const contentRes = await fetch(`${baseUrl}/contents/${filePath}?ref=${branchName}`, { headers });
        let fileSha: string | undefined;
        if (contentRes.ok) {
            const contentData: any = await contentRes.json();
            fileSha = contentData.sha;
        }

        // 4. Update the file content in the new branch
        const updateRes = await fetch(`${baseUrl}/contents/${filePath}`, {
            method: 'PUT',
            headers,
            body: JSON.stringify({
                message: message,
                content: Buffer.from(content).toString('base64'),
                sha: fileSha,
                branch: branchName
            })
        });
        if (!updateRes.ok) {
            const err = await updateRes.json();
            throw new Error(`Failed to update file: ${err.message || updateRes.statusText}`);
        }

        // 5. Create the Pull Request
        const prRes = await fetch(`${baseUrl}/pulls`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                title: `Content Edit: ${path.basename(filePath)}`,
                head: branchName,
                base: baseBranch,
                body: `${message}\n\nAutomated content edit performed via SvelteFrame Editor.`
            })
        });
        if (!prRes.ok) {
            const err = await prRes.json();
            throw new Error(`Failed to create PR: ${err.message || prRes.statusText}`);
        }

        const prData: any = await prRes.json();
        console.log(`[GitUtils] PR created successfully: ${prData.html_url}`);
        return prData;

    } catch (e: any) {
        console.error('[GitUtils] PR creation failed:', e.message);
        throw e;
    }
}
