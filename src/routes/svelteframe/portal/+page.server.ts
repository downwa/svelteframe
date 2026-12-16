// FILE: src/routes/svelteframe/portal/+page.server.ts
import { fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { hasPermission } from '$routes/svelteframe/lib/client/access';
import { debugWarn } from '$routes/svelteframe/lib/debug';
import { getUserByUsername, saveUser } from '$routes/svelteframe/lib/server/auth';
import { turnstileConfigured } from '$routes/svelteframe/lib/server/turnstile';
import { isEmailConfigured } from '$routes/svelteframe/lib/server/email';



export const load: PageServerLoad = async ({ locals, fetch, depends }) => {
  depends('app:portal');

  const { user } = locals;
  const canEditHtml = hasPermission(user, 'virtual:svelteframe/edit/html', 'W');
  const canEditProps = hasPermission(user, 'virtual:svelteframe/edit/script-props', 'W');
  const canEditStyle = hasPermission(user, 'virtual:svelteframe/edit/style', 'W');

  const canAccessUserAdmin = hasPermission(user, 'src/routes/svelteframe/useradmin/', 'W');
  const canUploadFiles = hasPermission(user, 'src/routes/svelteframe/portal/', 'W');

  const canAccessEditor =
    hasPermission(user, 'src/routes/svelteframe/', 'W') ||
    canEditHtml ||
    canEditProps ||
    canEditStyle;

  const { isEditable } = await import('$routes/svelteframe/lib/server/file-utils');
  const editable = isEditable();

  const { checkAccess } = await import('$routes/svelteframe/lib/server/acl-utils');
  const canReadSharedFiles = await checkAccess(user, '', 'R');

  return {
    turnstileConfigured: turnstileConfigured(),
    emailConfigured: isEmailConfigured(),
    displayName: user.displayName,
    canAccessEditor,
    canAccessUserAdmin,
    canUploadFiles,
    canReadSharedFiles,
    isEditable: editable,
    user
  };
};

export const actions: Actions = {


  updateProfile: async ({ request, locals }) => {
    const { user } = locals;
    if (!user) {
      return fail(401, { error: 'You must be logged in to update your profile.' });
    }

    const data = await request.formData();
    const displayName = data.get('displayName') as string;
    const username = data.get('username') as string;
    const encryptedDataBlob = data.get('encryptedDataBlob') as string | null;
    const encryptedDataIV = data.get('encryptedDataIV') as string | null;

    if (username !== user.username) {
      debugWarn(
        `Profile update mismatch: Session user ${user.username} tried to update ${username}`
      );
      return fail(403, { error: 'You can only update your own profile.' });
    }

    if (!displayName || displayName.trim() === '') {
      return fail(400, { error: 'Display Name cannot be empty.' });
    }

    try {
      const fullUser = await getUserByUsername(user.username);
      if (!fullUser) {
        return fail(404, { error: 'User record not found.' });
      }

      const clearEncryptedData = data.get('clearEncryptedData') === 'true';

      fullUser.displayName = displayName;

      // NOTE: Contact fields (fullName, email, phone, etc.) and siteData are no longer
      // stored as top-level plaintext. They live exclusively inside encryptedDataBlob.

      if (clearEncryptedData) {
        // Clear all encrypted profile data
        delete fullUser.encryptedDataBlob;
        delete fullUser.encryptedDataIV;
        // Clean up any legacy top-level contact fields from old data structure
        const legacyFields = ['fullName', 'email', 'phone', 'streetAddress', 'zipCode', 'city', 'state', 'siteData'];
        legacyFields.forEach(f => delete (fullUser as any)[f]);
        console.log(`[Portal:updateProfile] Cleared encrypted data for user: ${user.username}`);
      } else if (encryptedDataBlob && encryptedDataIV) {
        // Store encrypted data if provided
        fullUser.encryptedDataBlob = encryptedDataBlob;
        fullUser.encryptedDataIV = encryptedDataIV;
        // Also clean up any legacy top-level contact fields during normal saves
        const legacyFields = ['fullName', 'email', 'phone', 'streetAddress', 'zipCode', 'city', 'state', 'siteData'];
        legacyFields.forEach(f => delete (fullUser as any)[f]);
      }

      await saveUser(fullUser);

      return { success: true, message: clearEncryptedData ? 'Password removed and private data cleared.' : 'Profile updated successfully.' };
    } catch (e: any) {
      console.error('Profile update failed:', e);
      return fail(500, { error: `Failed to update profile: ${e.message}` });
    }
  },

  updatePreferences: async ({ request, locals }) => {
    const { user } = locals;
    if (!user) {
      return fail(401, { error: 'Unauthorized' });
    }

    const data = await request.formData();
    const hasSeenWalkthrough = data.get('hasSeenWalkthrough') === 'true';
    const parsingDepth = data.get('parsingDepth');

    try {
      const fullUser = await getUserByUsername(user.username);
      if (!fullUser) return fail(404, { error: 'User not found' });

      fullUser.preferences = {
        ...(fullUser.preferences || {}),
        hasSeenWalkthrough: data.has('hasSeenWalkthrough') ? hasSeenWalkthrough : fullUser.preferences?.hasSeenWalkthrough,
        parsingDepth: parsingDepth ? parseInt(parsingDepth.toString()) : fullUser.preferences?.parsingDepth
      };

      await saveUser(fullUser);
      return { success: true };
    } catch (e: any) {
      console.error('Preference update failed:', e);
      return fail(500, { error: e.message });
    }
  }
};
