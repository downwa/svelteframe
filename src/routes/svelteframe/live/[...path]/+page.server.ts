import { error } from '@sveltejs/kit';
import { liveRouteFor } from '$routes/svelteframe/lib/server/live-registry';

export async function load({ params, url }: any) {
	const pathname = '/' + (params.path || '');
	const live = await liveRouteFor(pathname);
	if (!live) throw error(404, 'Not a live-edited route');
	return { live };
}
