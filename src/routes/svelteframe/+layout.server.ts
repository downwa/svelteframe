export const load = async ({ locals }) => {
    const { isEditable } = await import('$routes/svelteframe/lib/server/file-utils');
    const editable = isEditable();

    if (locals.user) {
        return {
            isEditable: editable,
            user: {
                username: locals.user.username,
                displayName: locals.user.displayName,
                preferences: locals.user.preferences || {},
                permissions: locals.user.permissions,
                acl: locals.user.acl // Include ACLs so client-side checks work
            }
        };
    }
    return {
        isEditable: editable,
        user: null
    };
};
