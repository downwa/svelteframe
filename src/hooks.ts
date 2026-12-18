// FILE: src/hooks.ts
// Live site editing: reroute modified pages to the source-rendered
// live route before route matching; everything else serves from the
// compiled build. See lib/server/live-registry.ts.
import { shouldLiveRender } from '$routes/svelteframe/lib/live-manifest';

export function reroute({ url }: { url: URL }): string | undefined {
	if (shouldLiveRender(url.pathname)) {
		return url.pathname === '/' ? '/svelteframe/live' : '/svelteframe/live' + url.pathname;
	}
	return undefined;
}
