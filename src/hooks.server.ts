// FILE: src/hooks.server.ts

import 'reflect-metadata';
import { handleAuth } from '$routes/svelteframe/lib/AuthHelper';
import { refreshLiveManifest, isLiveEditEnabled } from '$routes/svelteframe/lib/server/live-registry';
import { getLiveManifest } from '$routes/svelteframe/lib/live-manifest';
import '$routes/svelteframe/lib/server/startup'; // runs the SvelteFrame startup check

/**
 * All SvelteFrame authentication and authorization is delegated to the
 * AuthHelper library.
 */
// Live site editing: keep the reroute manifest current (src/hooks.ts
// reroutes modified pages to the source-rendered live route).
void refreshLiveManifest();

export const handle = async ({ event, resolve }: any) => {
	const response = await handleAuth({ event, resolve });
	if (isLiveEditEnabled()) {
		// Share the live manifest with the browser so its reroute hook
		// agrees with the server's (see live-manifest.ts).
		const value = encodeURIComponent(JSON.stringify(getLiveManifest()));
		response.headers.append(
			'Set-Cookie',
			`sf-live-manifest=${value}; Path=/; SameSite=Lax`
		);
	}
	return response;
};
