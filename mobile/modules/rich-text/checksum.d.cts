// Types for checksum.cjs, so the apps' TypeScript tests can import it.
/** The SHA-256 (hex) of the module folder, CHECKSUM left out. */
export function moduleChecksum(): string;
/** The hash recorded in CHECKSUM. */
export function recordedChecksum(): string;
/** The files the hash reads, as sorted paths relative to the folder. */
export function files(): string[];
