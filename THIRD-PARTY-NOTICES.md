# Third-party notices

SvelteFrame bundles or loads the following third-party components:

- **Literally Canvas** (`static/svelteframe/literallycanvas-bundle.js`) —
  the drawing canvas used by the DrawingCapture and SignatureRender
  components. See the upstream project for license terms:
  https://github.com/literallycanvas/literallycanvas
- **PDF.js** — the PDF viewer fallback page
  (`static/svelteframe/pdfjs/web/viewer.html`) loads PDF.js from the
  Mozilla CDN at runtime. PDF.js is licensed under the Apache License 2.0:
  https://github.com/mozilla/pdf.js
- **CKEditor 5** — the rich-text editor. The default
  `PUBLIC_CKEDITOR_LICENSE_KEY=GPL` uses CKEditor's GPL terms; commercial
  use may require a CKEditor license: https://ckeditor.com/legal/

All other dependencies are installed from npm/bun and retain their own
licenses (see `package.json`).
