declare module 'html-to-text';
declare module 'path-browserify';

// Minimal declaration for the pdfobject library (no bundled types)
declare module 'pdfobject' {
  const PDFObject: {
    embed: (url: string, selector: any, options?: any) => HTMLElement | false;
    PDF_JS_URL: string;
  };
  export default PDFObject;
}