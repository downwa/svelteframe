# SvelteFrame

SvelteFrame is a premium, state-of-the-art in-browser content management and structural editing tool for SvelteKit projects. It allows you to edit your site's content and properties directly in the browser, manage users with Passkey security, and seamlessly integrate into existing projects.

## Key Features

- **Visual Content Editor**: Edit HTML elements, text, and component properties with a live preview.
- **Structure Sidebar**: Navigate your project's component tree with smart auto-expansion.
- **Passkey Authentication**: Secure, passwordless login using WebAuthn (TouchID, FaceID, Windows Hello).
- **User Administration**: Granular ACL (Access Control List) permissions for fine-grained control over site editing.
- **Seamless Integration**: Easily add SvelteFrame to any SvelteKit project via the built-in Setup Wizard.
- **Portal Actions**: Extend the portal with your own custom server-side logic and dashboards.

## Getting Started

### 1. Initial Setup

If you've just integrated SvelteFrame, navigate to:
`http://localhost:5173/svelteframe/setup`

The Setup Wizard will guide you through:
- Verifying administrative authority (via a local `.confirm` file).
- Configuring environment variables (Turnstile, etc.).
- Creating your initial Admin user.
- Finalizing the integration into your project files.

### 2. Administrator Access

Once setup is complete, you can access the management portal at:
`/svelteframe/portal`

Here you can:
- **Manage Users**: Create, disable, or modify user permissions.
- **Configure System**: Update environment settings.
- **Environment**: Switch between Development and Production modes.

### 3. Using the Content Editor

Navigate to any page on your site and click the SvelteFrame logo (or use your configured trigger) to open the editor.
- **Structure Sidebar**: Shows the component hierarchy of the current page.
- **Property Editor**: Edit attributes and props for the selected component/element.
- **Live Preview**: See your changes in real-time.

## Security & Permissions

SvelteFrame uses a robust ACL system defined in each user's data file (`data/users/user-<email>.json`).
- **Path-based R/W/D**: Control which directories or files a user can Read (R), Write (W), or is Denied (D) access to. (Write access includes the ability to delete).
- **Permissions**: Toggle specific capabilities like `canEditHtml`, `canEditStyle`, etc.

## Environment Setup

The following environment variables are used in your `.env` file:
- `PUBLIC_TURNSTILE_SITE_KEY`: Your Cloudflare Turnstile site key for human verification.
- `TURNSTILE_SECRET_KEY`: Your Cloudflare Turnstile secret key.
- `ORIGIN`: The public URL of your application (required for WebAuthn).

For advanced developer features, see [DEVELOPMENT.svelteframe.md](./DEVELOPMENT.svelteframe.md).
