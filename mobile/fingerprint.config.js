// What calls for a new native build (the runtime version over-the-air updates
// are matched on): everything Expo counts by default, less package.json's
// scripts, .gitignore and eas.json. None of them changes what the installed
// app's native layer can run (eas.json holds build profiles and settings; this
// app's config reads none of it), so changing one no longer strands installed
// phones on an old runtime.
/** @type {import('expo/fingerprint').Config} */
const { SourceSkips } = require('expo/fingerprint');

module.exports = {
  sourceSkips: SourceSkips.PackageJsonScriptsAll | SourceSkips.GitIgnore,
  ignorePaths: ['eas.json'],
};
