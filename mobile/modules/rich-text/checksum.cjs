// The rich text module's fingerprint: one SHA-256 over every file in this
// folder, so the identical copies the apps carry can be checked for drift
// (README.md, "One module, several copies").
//
//   node checksum.cjs           prints the folder's hash and the recorded one
//   node checksum.cjs --write   records the folder's hash in CHECKSUM
//
// Each app's test calls moduleChecksum() and compares it with
// recordedChecksum(); a copy changed on its own then fails that app's tests.
//
// What is read: every file under this folder, by its path relative to the
// folder (with "/" on every system) and its bytes, in sorted path order, so
// the hash is the same on any machine and any checkout. Left out:
// - CHECKSUM itself (it holds the result);
// - what a build or an install writes inside the folder and git ignores
//   (node_modules, Gradle's build and .gradle, CMake's .cxx, Finder's
//   .DS_Store): a phone build run locally must not look like drift.
// Plain Node only (fs, path, crypto), so it runs under Jest and node --test.
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const RECORD = "CHECKSUM";
const SKIP = new Set([RECORD, "node_modules", "build", ".gradle", ".cxx", ".DS_Store"]);

/** The folder's files, as sorted relative paths with "/" separators. */
function files(dir = ROOT, prefix = "") {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...files(path.join(dir, entry.name), rel));
    else if (entry.isFile()) out.push(rel);
    // Anything else (a link) is not part of the module and would make the
    // copies differ by machine: refuse it rather than hash around it.
    else throw new Error(`rich-text checksum: ${rel} is neither a file nor a folder`);
  }
  // Sorted by code unit, not locale, so every machine agrees on the order.
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The SHA-256 (hex) of the folder: each file's path, a NUL, its length,
 * a NUL and its bytes, one after another. The length keeps two different
 * folders from running together into the same stream of bytes. */
function moduleChecksum() {
  const hash = crypto.createHash("sha256");
  for (const rel of files()) {
    const bytes = fs.readFileSync(path.join(ROOT, ...rel.split("/")));
    hash.update(`${rel}\0${bytes.length}\0`);
    hash.update(bytes);
  }
  return hash.digest("hex");
}

/** The hash recorded in CHECKSUM (its first word). */
function recordedChecksum() {
  return fs.readFileSync(path.join(ROOT, RECORD), "utf8").trim().split(/\s+/)[0];
}

module.exports = { moduleChecksum, recordedChecksum, files };

if (require.main === module) {
  const now = moduleChecksum();
  if (process.argv.includes("--write")) {
    fs.writeFileSync(path.join(ROOT, RECORD), `${now}\n`);
    console.log(`rich-text: recorded ${now}`);
  } else {
    const recorded = recordedChecksum();
    console.log(`rich-text: folder ${now}\nrich-text: CHECKSUM ${recorded}`);
    process.exitCode = now === recorded ? 0 : 1;
  }
}
