// FILE: src/routes/svelteframe/api/live-git/+server.ts
// Live-edit git push setup: status, set remote, generate SSH key,
// test/push. Admin/editor only (write access to the svelteframe tree).
import { json, error } from '@sveltejs/kit';
import {
	gitSetupStatus,
	ensureSshKey,
	setRemote,
	testPush,
	pushNow,
	isLiveGitPushEnabled
} from '$routes/svelteframe/lib/server/live-git';
import { hasPermission } from '$routes/svelteframe/lib/client/access';

function requireEditor(locals: any) {
	if (!locals.user) throw error(401, 'You must be logged in.');
	if (!hasPermission(locals.user, 'src/routes/svelteframe/', 'W')) {
		throw error(403, 'You do not have permission to configure git push.');
	}
}

export async function GET({ locals }: any) {
	requireEditor(locals);
	return json(await gitSetupStatus());
}

export async function POST({ request, locals }: any) {
	requireEditor(locals);
	if (!isLiveGitPushEnabled()) {
		throw error(400, 'SVELTEFRAME_LIVE_GIT_PUSH is not enabled on this server.');
	}
	const { action, url } = await request.json();
	try {
		switch (action) {
			case 'generate-key':
				return json({ publicKey: await ensureSshKey(), status: await gitSetupStatus() });
			case 'set-remote':
				if (!url) throw error(400, 'url is required');
				return json({ status: await setRemote(url) });
			case 'test-push':
				return json(await testPush());
			case 'push-now':
				return json(await pushNow());
			default:
				throw error(400, `Unknown action: ${action}`);
		}
	} catch (e: any) {
		if (e?.status) throw e;
		return json({ ok: false, message: e.message }, { status: 500 });
	}
}
