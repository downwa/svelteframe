// FILE: src/routes/svelteframe/portal/sharedfiles/+page.server.ts
import { fail } from '@sveltejs/kit';
import { promises as fs } from 'fs';
import path from 'path';
import type { PageServerLoad, Actions } from './$types';
import { debugWarn } from '$routes/svelteframe/lib/debug';
import { checkAccess, getEffectivePermission, type ACL } from '$routes/svelteframe/lib/server/acl-utils';

const protectedDir = path.resolve('data/protected_content');

export const load: PageServerLoad = async ({ locals, depends, url }) => {
    depends('app:shared-files');
    const { user } = locals;
    const currentPath = url.searchParams.get('path') || '';

    const canUploadFiles = await checkAccess(user, currentPath, 'W');
    const effectivePermission = await getEffectivePermission(user, currentPath);

    // Check if .acl.json exists for the current folder
    let currentACL: ACL | null = null;
    try {
        const aclPath = path.join(protectedDir, currentPath, '.acl.json');
        const content = await fs.readFile(aclPath, 'utf8');
        currentACL = JSON.parse(content);
    } catch (e) {
        // Fallback to default if not exists
        currentACL = { inherit: true, users: {} };
    }

    // Get list of all users
    let availableUsers: { id: string; displayName: string }[] = [];
    try {
        const { getAllUsers } = await import('$routes/svelteframe/lib/server/auth');
        const users = await getAllUsers();
        availableUsers = users.map((u) => ({
            id: u.username, // This is the obfuscated ID
            displayName: u.displayName || u.username
        }));
    } catch (e) {
        console.error('Failed to get available users', e);
    }

    return {
        canUploadFiles,
        effectivePermission,
        currentACL,
        availableUsers,
        currentPath,
        user
    };
};

export const actions: Actions = {
    uploadFile: async ({ request, locals }) => {
        const { user } = locals;
        const formData = await request.formData();
        const subPath = (formData.get('path') as string) || '';

        const canUpload = await checkAccess(user, subPath, 'W');

        if (!user || !canUpload) {
            debugWarn('Unauthorized upload attempt by user:', user?.username, 'at path:', subPath);
            return fail(403, { error: 'You do not have permission to upload files here.' });
        }

        const file = formData.get('file') as File;
        if (!file || file.size === 0) {
            return fail(400, { error: 'Please select a file to upload.' });
        }

        try {
            const targetDir = path.join(protectedDir, subPath);
            if (!path.resolve(targetDir).startsWith(protectedDir)) {
                return fail(403, { error: 'Forbidden' });
            }

            await fs.mkdir(targetDir, { recursive: true });

            const sanitizedFilename = path.basename(file.name);
            const destinationPath = path.join(targetDir, sanitizedFilename);
            const buffer = Buffer.from(await file.arrayBuffer());

            const { writeFileAtomic } = await import('$routes/svelteframe/lib/server/file-utils');
            await writeFileAtomic(destinationPath, buffer);
        } catch (e: any) {
            console.error('File upload failed:', e);
            return fail(500, { error: `Could not save file: ${e.message}` });
        }

        return { success: true, message: `'${file.name}' uploaded successfully.` };
    },

    createFolder: async ({ request, locals }) => {
        const { user } = locals;
        const formData = await request.formData();
        const subPath = (formData.get('path') as string) || '';

        const canManage = await checkAccess(user, subPath, 'W');
        if (!user || !canManage) {
            return fail(403, { error: 'You do not have permission to create folders here.' });
        }

        const folderName = formData.get('folderName') as string;
        if (!folderName || folderName.trim() === '') {
            return fail(400, { error: 'Folder name is required.' });
        }

        try {
            const sanitizedFolderName = path.basename(folderName);
            const targetDir = path.join(protectedDir, subPath, sanitizedFolderName);

            if (!path.resolve(targetDir).startsWith(protectedDir)) {
                return fail(403, { error: 'Forbidden' });
            }

            await fs.mkdir(targetDir, { recursive: true });
            return { success: true, message: `Folder '${sanitizedFolderName}' created successfully.` };
        } catch (e: any) {
            console.error('Folder creation failed:', e);
            return fail(500, { error: `Could not create folder: ${e.message}` });
        }
    },

    deleteFile: async ({ request, locals }) => {
        const { user } = locals;
        const formData = await request.formData();
        const subPath = (formData.get('path') as string) || '';

        const canDelete = await checkAccess(user, subPath, 'W');

        if (!user || !canDelete) {
            return fail(403, { error: 'You do not have permission to delete items here.' });
        }

        const filename = formData.get('filename') as string;
        if (!filename) {
            return fail(400, { error: 'Filename was not provided.' });
        }

        try {
            const sanitizedFilename = path.basename(filename);
            const filePath = path.join(protectedDir, subPath, sanitizedFilename);

            if (!path.resolve(filePath).startsWith(protectedDir)) {
                return fail(403, { error: 'Forbidden' });
            }

            const stats = await fs.stat(filePath);
            if (stats.isDirectory()) {
                await fs.rm(filePath, { recursive: true, force: true });
                return { success: true, message: `Folder '${sanitizedFilename}' deleted successfully.` };
            } else {
                await fs.unlink(filePath);
                return { success: true, message: `'${sanitizedFilename}' deleted successfully.` };
            }
        } catch (e: any) {
            if (e.code === 'ENOENT') {
                const filename = formData.get('filename') as string;
                return fail(404, { error: `'${filename}' not found.` });
            }
            console.error('File deletion failed:', e);
            return fail(500, { error: `Could not delete: ${e.message}` });
        }
    },

    renameFile: async ({ request, locals }) => {
        const { user } = locals;
        const formData = await request.formData();
        const subPath = (formData.get('path') as string) || '';

        const canRename = await checkAccess(user, subPath, 'W');
        if (!user || !canRename) {
            return fail(403, { error: 'You do not have permission to rename or move items here.' });
        }

        const oldName = formData.get('oldName') as string;
        const newName = formData.get('newName') as string;

        if (!oldName || !newName) {
            return fail(400, { error: 'Both old and new names must be provided.' });
        }

        try {
            const sanitizedOldName = path.basename(oldName);
            const oldPath = path.join(protectedDir, subPath, sanitizedOldName);
            const newPath = path.resolve(protectedDir, subPath, newName);

            if (!newPath.startsWith(protectedDir) || !path.resolve(oldPath).startsWith(protectedDir)) {
                return fail(403, { error: 'Forbidden: Path must stay within the protected directory.' });
            }

            const newDir = path.dirname(newPath);
            await fs.mkdir(newDir, { recursive: true });
            await fs.rename(oldPath, newPath);

            return {
                success: true,
                message: `Successfully moved/renamed '${sanitizedOldName}' to '${newName}'.`
            };
        } catch (e: any) {
            if (e.code === 'ENOENT') {
                return fail(404, { error: 'Item not found.' });
            }
            if (e.code === 'EEXIST') {
                return fail(409, { error: 'Target already exists.' });
            }
            console.error('Rename failed:', e);
            return fail(500, { error: `Could not rename: ${e.message}` });
        }
    },

    updateACL: async ({ request, locals }) => {
        const { user } = locals;
        const formData = await request.formData();
        const subPath = (formData.get('path') as string) || '';
        const aclJson = formData.get('acl') as string;

        const canAdmin = await checkAccess(user, subPath, 'A');
        if (!user || !canAdmin) {
            return fail(403, { error: 'You do not have Administrative access to this folder.' });
        }

        try {
            const acl: ACL = JSON.parse(aclJson);
            const aclPath = path.join(protectedDir, subPath, '.acl.json');

            if (!path.resolve(aclPath).startsWith(protectedDir)) {
                return fail(403, { error: 'Forbidden' });
            }

            const { writeFileAtomic } = await import('$routes/svelteframe/lib/server/file-utils');
            await writeFileAtomic(aclPath, JSON.stringify(acl, null, 2));

            return { success: true, message: 'Folder access permissions updated successfully.' };
        } catch (e: any) {
            console.error('ACL update failed:', e);
            return fail(500, { error: `Failed to update ACL: ${e.message}` });
        }
    }
};
