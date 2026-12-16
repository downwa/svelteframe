import fs from 'fs';
import path from 'path';

export interface MergeResult {
    file: string;
    status: 'new' | 'merged' | 'conflict' | 'skipped';
    diff?: string;
}

export async function mergeFile(src: string, dest: string, fileName: string): Promise<MergeResult> {
    const destPath = path.join(dest, fileName);

    if (!fs.existsSync(destPath)) {
        // Simple copy if doesn't exist
        return { file: fileName, status: 'new' };
    }

    const srcContent = fs.readFileSync(src, 'utf-8');
    const destContent = fs.readFileSync(destPath, 'utf-8');

    if (srcContent === destContent) {
        return { file: fileName, status: 'skipped' };
    }

    if (fileName === 'package.json') {
        const srcPkg = JSON.parse(srcContent);
        const destPkg = JSON.parse(destContent);

        // Merge dependencies idempotently
        let modified = false;
        for (const [pkg, ver] of Object.entries(srcPkg.dependencies || {})) {
            if (destPkg.dependencies[pkg] !== ver) {
                destPkg.dependencies[pkg] = ver;
                modified = true;
            }
        }
        for (const [pkg, ver] of Object.entries(srcPkg.devDependencies || {})) {
            if (destPkg.devDependencies[pkg] !== ver) {
                destPkg.devDependencies[pkg] = ver;
                modified = true;
            }
        }

        if (!modified) return { file: fileName, status: 'skipped' };

        return {
            file: fileName,
            status: 'merged',
            diff: JSON.stringify(destPkg, null, 2)
        };
    }

    if (fileName === 'vite.config.ts') {
        if (destContent.includes('svelteFrameStartup')) {
            return { file: fileName, status: 'skipped' };
        }

        const pluginFunction = `
function svelteFrameStartup() {
	return {
		name: 'svelteframe-startup',
		configureServer(server: any) {
			server.httpServer?.once('listening', () => {
				const address = server.httpServer?.address();
				const port = typeof address === 'object' ? address?.port : null;
				if (port) {
					// Ping setup page to force hooks to load
					setTimeout(() => {
						fetch(\`http://localhost:\${port}/svelteframe/setup\`).catch(() => {});
					}, 100);
				}
			});
		}
	};
}
`;
        let newContent = destContent;
        // 1. Add function definition before export default
        if (newContent.includes('export default')) {
            newContent = newContent.replace('export default', pluginFunction + '\nexport default');
        } else {
            newContent += '\n' + pluginFunction;
        }

        // 2. Add to plugins array
        if (newContent.includes('plugins: [')) {
            newContent = newContent.replace('plugins: [', 'plugins: [svelteFrameStartup(), ');
        } else if (newContent.includes('plugins:[')) {
            newContent = newContent.replace('plugins:[', 'plugins:[svelteFrameStartup(), ');
        }

        return { file: fileName, status: 'merged', diff: newContent };
    }

    if (fileName === 'hooks.server.ts') {
        // Robust check for existing SvelteFrame integration
        if (destContent.includes('AuthHelper') || destContent.includes('handleAuth')) {
            return { file: fileName, status: 'skipped' };
        }

        // Improved merge: prepend import and safely wrap existing handle
        let newContent = `import { handleAuth } from './routes/svelteframe/lib/AuthHelper';\n` + destContent;
        if (newContent.includes('export const handle')) {
            // Rename existing handle to originalHandle and wrap it
            newContent = newContent.replace(/export\s+const\s+handle\s*=\s*/, 'const originalHandle = ');
            newContent += `\nexport const handle = handleAuth(originalHandle);\n`;
        } else {
            newContent += `\nexport const handle = handleAuth();\n`;
        }

        return { file: fileName, status: 'merged', diff: newContent };
    }

    // For other files like vite.config.ts or tailwind.config.js, 
    // we should check if they already contain svelteframe-relevant bits.
    if (fileName === 'vite.config.ts' && destContent.includes('svelteframe')) {
        return { file: fileName, status: 'skipped' };
    }
    if (fileName === 'tailwind.config.js' && destContent.includes('svelteframe')) {
        return { file: fileName, status: 'skipped' };
    }

    // For other files, if they exist and are different, mark as conflict for manual review
    return { file: fileName, status: 'conflict' };
}
