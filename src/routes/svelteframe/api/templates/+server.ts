import { promises as fs } from 'fs';
import path from 'path';
import { json } from '@sveltejs/kit';

export async function GET() {
    // The templates are located in the source tree
    const templatesDir = path.resolve('src/routes/svelteframe/templates');

    try {
        const files = await fs.readdir(templatesDir);
        const templateNames = files
            .filter((file) => file.endsWith('.svelte'))
            .map((file) => file.replace('.svelte', ''));

        return json(templateNames);
    } catch (error) {
        console.error('Could not read templates directory:', error);
        // Return an empty list if directory doesn't exist yet
        return json([]);
    }
}
