// sharp, the optional rasteriser in Node (Next.js installs it). A module of its own: the browser build
// (scripts/embed-options.mjs) puts a stub in its place. The name is an argument, not a constant: a bundler that folds a
// constant makes import('sharp') of it, drops the "ignore" comments, and then cannot resolve it (Vite 8's dev server).
/** @param {string} [name] @returns {Promise<any>} */
export const loadSharp = async (name = 'sharp') => (await import(/* @vite-ignore */ /* webpackIgnore: true */ /* turbopackIgnore: true */ name)).default;
