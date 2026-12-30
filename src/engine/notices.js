// Warnings the viewer recognises in a model: here, not in index.js, so the viewer reads them without loading the engine.
export const NO_CJK_FONTS = 'Text in Japanese/Chinese/Korean needs the optional CJK fonts: npm i @reportleaf/fonts-cjk, then npx reportleaf-fonts-cjk (npm); in the app, npm run fonts:cjk';
export const NO_EMOJI_FONT = NO_CJK_FONTS.replace('Text in Japanese/Chinese/Korean needs the optional CJK fonts', 'Emoji need the optional fonts');
