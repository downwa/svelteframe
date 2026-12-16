# SvelteFrame Development Guide

This guide covers advanced technical details for extending and customizing SvelteFrame.

## Extending the Portal: Portal Actions

You can add custom dashboard items to the SvelteFrame Portal by creating simple Svelte components in your site's library.

### 1. Create the Action Component
Actions are `.svelte` files located in `src/lib/portal-actions/`. They are dynamically discovered and rendered in the Portal's "Available Actions" section.

### 2. Simple Example
Create `src/lib/portal-actions/MyCustomAction.svelte`:

```svelte
<script>
    import { hasPermission } from '$routes/svelteframe/lib/client/access';
    export let user;
</script>

{#if hasPermission(user, 'src/routes/portal/custom-feature/', 'W')}
    <a href="/portal/custom-feature" class="action-card">
        <h3>Custom Feature</h3>
        <p>A brief description of what this action does.</p>
    </a>
{/if}

<style>
    /* Use standard SvelteFrame card styles or your own */
</style>
```

The component receives the current `user` object as a prop. Use the `hasPermission` helper to check for specific path-based permissions (e.g., 'W'rite access to the target route) before rendering the action card.

### 3. Implement the Logic
The action card should link to a route in your own application (e.g., `/portal/custom-feature`). This is where you implement the actual business logic, forms, and tools.

## Restricting User Access

SvelteFrame provides helper functions to check permissions in your own routes.

### Simple Access Check
Example deriving from `src/routes/portal/messages/`:

```typescript
// +page.server.ts
import { error } from '@sveltejs/kit';
import { hasPermission } from '$routes/svelteframe/lib/client/access';

export const load = async ({ locals }) => {
    // Check if the user has 'R' (Read) permission for this feature
    if (!locals.user || !hasPermission(locals.user, 'feature:messages', 'R')) {
        throw error(403, 'Unauthorized');
    }
    
    return {
        messages: [] // Load your data here
    };
};
```

## Component Analysis API

The Sidebar uses a server-side API to analyze Svelte files and build a structural tree.
- **Endpoint**: `/svelteframe/api/components/analyze`
- **Method**: `POST`
- **Body**: `{ filePath: string, maxDepth?: number }`

The default `maxDepth` is 5. This can be customized in the user's profile preferences.

Always use these APIs when modifying files from the browser to ensure security constraints are maintained.

## API Reference

SvelteFrame provides several internal APIs that can be leveraged for advanced integrations. All APIs return JSON and use standard HTTP status codes.

### 1. Component Analysis
Used by the Sidebar to build a structural tree of a Svelte file.

- **Endpoint**: `/svelteframe/api/components/analyze`
- **Method**: `POST`
- **Request**:
```json
{
  "filePath": "src/routes/about/+page.svelte",
  "maxDepth": 5
}
```
- **Response**:
```json
{
  "path": "src/routes/about/+page.svelte",
  "tree": {
    "type": "root",
    "children": [
      {
        "id": "abc-123",
        "type": "html",
        "name": "div",
        "children": [...]
      }
    ]
  }
}
```

### 2. Surgical Code Patching
Update a specific code segment identified by ID.

- **Endpoint**: `/svelteframe/api/components/patch`
- **Method**: `POST`
- **Request**:
```json
{
  "filePath": "src/routes/about/+page.svelte",
  "segmentId": "abc-123",
  "newContent": "<div>Updated Content</div>"
}
```
- **Response**:
```json
{ "success": true }
```

### 3. Raw File Content
Read or write raw file content.

- **Endpoint**: `/svelteframe/api/files/content`
- **Method**: `GET` / `POST`
- **GET Request Query**: `?path=src/lib/utils.ts`
- **POST Request**:
```json
{
  "path": "src/lib/utils.ts",
  "content": "export const foo = 'bar';"
}
```
- **Response**:
```json
{ "content": "..." } // For GET
{ "success": true } // For POST
```

### 4. User Preferences
Manage UI settings like tour completion and parsing depth.

- **Endpoint**: `/svelteframe/api/user/preferences`
- **Method**: `POST`
- **Request**:
```json
{
  "hasSeenWalkthrough": true,
  "parsingDepth": 8
}
```
- **Response**:
```json
{ "success": true }
```

| Endpoint | Method | Purpose | Potential Use |
| :--- | :--- | :--- | :--- |
| `/svelteframe/api/components/analyze` | `POST` | Structural analysis of Svelte files | Building custom inspectors or navigation tools. |
| `/svelteframe/api/components/patch` | `POST` | Surgical update to a code segment | Precision code modification from custom UI. |
| `/svelteframe/api/files/content` | `GET/POST`| Read or write raw file content | Custom editor integrations. |
| `/svelteframe/api/files/reconstruct-page`| `POST` | Rebuild Svelte file from AST blocks | Advanced structural page editing. |
| `/svelteframe/api/files/update-import` | `POST` | Programmatically update imported variables | Global config management from the UI. |
| `/svelteframe/api/user/preferences` | `GET/POST`| Manage user's UI settings | Persisting custom extension settings. |
| `/svelteframe/api/project-structure` | `POST` | Get project-wide directory tree | Building custom project explorers. |

## Editor Attributes (data-sp-id / data-sp-file)

At compile time, the SvelteFrame preprocessor
(`src/routes/svelteframe/lib/server/svelteframe-preprocessor.js`) injects
`data-sp-id` and `data-sp-file` attributes into HTML elements. The visual
editor uses them to map a clicked DOM element back to its source segment
(the IDs match the Component Analysis API).

These attributes are only needed while editing, which happens in a dev
environment (`vite dev` / pre-dev, where the source tree is served).
Production builds disable them, so public pages stay lean and do not leak
source file paths. `svelte.config.js` enables the preprocessor's
`enabled` option for dev/serve commands and disables it for
build/preview. Set `SVELTEFRAME_EDITOR_ATTRS=1` or `=0` to override.

Note: `data-sp-component` attributes written directly in component markup
are separate — they are source-level markers used by click-to-edit helpers,
not preprocessor output.

## First-run (OOBE) behavior

- The setup wizard's save step proves server possession via the
  `0-SvelteFrame-Admin.confirm` upload, so the bootstrap admin is marked
  verified immediately and redirected to passkey creation with a
  registration ticket. No email round-trip is needed for the first admin.
- Turnstile is optional until configured (`lib/server/turnstile.ts`):
  both keys blank skips verification everywhere (register, verify-email);
  exactly one key set fails closed as misconfigured;
  `SVELTEFRAME_REQUIRE_TURNSTILE=1` fails closed when keys are absent.
  Registration always applies a honeypot field, a minimum fill time, and
  per-IP/per-username rate limits.
- Email falls back to console delivery when no provider is configured,
  when `SVELTEFRAME_EMAIL_MODE=console`, or when
  `ENABLE_OUTGOING_EMAILS` is not `true`: verification links print to the
  server console and the register page says so. Setup validates the
  Turnstile pair (both or neither) and requires an email provider or an
  explicit console-mode choice; `ORIGIN`/`RPID` derive from the request
  origin when left blank.
- Setup POSTs survive dev-server restarts (integration writes and the
  `.env` write both trigger restarts): the wizard waits for the server
  to come back and retries connection drops, hangs, non-JSON error
  pages, and transient 5xx responses; Apply settles before saving so
  the restart begins before polling; wizard authentication survives a
  page reload after the confirmation file is consumed. Integrating
  into the running project itself skips the self-copy of routes and
  static assets, so Vite does not full-reload the wizard mid-flow.
