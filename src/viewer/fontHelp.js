// Loaded on demand (engineClient.js, noFont), when a font file is not there.
/**
 * @param {string} key the font @param {string} url where it was asked for
 * @param {number} [status] the HTTP status; none: the answer was a web page
 * @param {boolean} [standalone] the host page serves the fonts (no ReportLeaf server): say how
 */
export const fontError = (key, url, status, standalone) => new Error(`Font "${key}" did not load${status ? ` (HTTP ${status}): ${url}` : `: ${url} returned a web page, not a font file`}${
  standalone ? '. Copy the folder node_modules/@reportleaf/fonts/public to your site\'s static files (with Vite: to public/pw) and pass the address of the fonts folder in it: fontsUrl: "/pw/fonts/"' : ''}`);
