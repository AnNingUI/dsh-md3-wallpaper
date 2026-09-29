#!/usr/bin/env node
/**
 * Inline the standalone recolor worker into the main client bundle.
 *
 * dsh's ModuleLoader fetches exactly one plugin file (client.js) and never
 * serves sibling static files, so `new Worker("/plugins/.../recolor.worker.js")`
 * 404s at runtime. This post-build step embeds the worker source as a string
 * on globalThis; the skin then spawns the worker from a blob URL — zero
 * network requests, no path discovery, no CSP issues (the page has none).
 *
 * Trailer discipline (the part that used to break the served bundle): the host
 * (`dsh-client-modules`) strips ONE trailing `//# sourceMappingURL=…` trailer
 * from every served bundle and appends its own combo reference. The inlined
 * worker source ends with such a trailer *inside the string literal*, so if
 * that string is the bundle's last line the host eats `…map";` and the file
 * becomes a syntax error ("Invalid or unexpected token"). Two defenses:
 *   1. the worker's own trailer is dropped before inlining;
 *   2. the block is inserted BEFORE the bundle's trailer, which stays last.
 * The write is gated by a vm parse of the exact bytes the host would serve.
 *
 * Usage: node scripts/inline-worker.mjs
 * Reads:  lib/recolor.worker.js
 * Writes: lib/client.js
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const workerPath = join(root, "lib", "recolor.worker.js");
const clientPath = join(root, "lib", "client.js");

const MARKER = "/*__MD3_RECOLOR_WORKER_SRC_INLINED__*/";
/** A previously injected block (idempotent rebuilds). */
const BLOCK = new RegExp(
	`${MARKER.replace(/\*/g, "\\*")}\nglobalThis\\.__MD3_RECOLOR_WORKER_SRC__ = "(?:[^"\\\\]|\\\\.)*";\n`,
);
/** The host's trailer strip (dsh-client-modules SOURCE_MAP_TRAILER). */
const HOST_TRAILER = /(?:\r?\n)?\/\/# sourceMappingURL=[^\r\n]*(?:\r?\n)?$/;
/** Debugger comments have no business inside a string literal. */
const WORKER_TRAILER = /\/\/[#@]\s*source(?:MappingURL|URL)=.*\r?\n?/g;

if (!existsSync(workerPath)) {
	console.error("[inline-worker] lib/recolor.worker.js missing — run tsdown first");
	process.exit(1);
}
if (!existsSync(clientPath)) {
	console.error("[inline-worker] lib/client.js missing — run tsdown first");
	process.exit(1);
}

const workerSrc = readFileSync(workerPath, "utf8").replace(WORKER_TRAILER, "");
// JSON.stringify makes a safe JS string literal (escapes quotes, backslashes,
// newlines, U+2028/2029).
const literal = JSON.stringify(workerSrc);

let client = readFileSync(clientPath, "utf8").replace(BLOCK, "").trimEnd();
const trailer = HOST_TRAILER.exec(client)?.[0] ?? "";
client = `${client.replace(HOST_TRAILER, "").trimEnd()}\n${MARKER}\nglobalThis.__MD3_RECOLOR_WORKER_SRC__ = ${literal};\n${trailer}`;

// Serve-side simulation: what the browser actually parses is the trailer-stripped
// bundle plus the combo's own trailer.
const served = `${client.replace(HOST_TRAILER, "")}//# sourceMappingURL=??client.js&rev=0\n`;
try {
	new vm.Script(served, { filename: "client.js" });
} catch (error) {
	console.error(
		`[inline-worker] built client.js does not survive the host's trailer rewrite (${error.message}); ` +
			`expected the tsdown source-map trailer to be the bundle's last line — check that tsdown still emits //# sourceMappingURL=client.js.map`,
	);
	process.exit(1);
}

writeFileSync(clientPath, client);
console.log(
	`[inline-worker] embedded recolor.worker.js (${workerSrc.length} chars) into client.js (${client.length} total); host trailer rewrite verified`,
);
