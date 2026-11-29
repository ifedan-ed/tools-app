// Lets the tests require the app's TypeScript (src/lib) directly: each .ts
// (or .tsx) file is compiled to CommonJS by the TypeScript compiler as it is
// loaded, an import without an extension finds the .ts file, and "@/x" is
// src/x as in the app.
const fs = require('fs');
const Module = require('module');
const path = require('path');
const ts = require('typescript');

const SRC = path.join(__dirname, '..', 'src');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return resolve.call(this, request.startsWith('@/') ? path.join(SRC, request.slice(2)) : request, ...rest);
};

require.extensions['.ts'] = (module, filename) => {
  const out = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  });
  module._compile(out.outputText, filename);
};
require.extensions['.tsx'] = require.extensions['.ts'];
