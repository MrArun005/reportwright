// Copies the report fonts to public/pw, where fontsUrl: '/pw/fonts/' finds them (npm runs it before dev and build).
import fs from 'node:fs';

fs.rmSync('public/pw', { recursive: true, force: true });
fs.cpSync('node_modules/@reportleaf/fonts/public', 'public/pw', { recursive: true });
