/**
 * Persistence contract for the wallpaper state.
 *
 * Regression cover for a shipped bug: `loadState` rejected the NORMAL
 * `recoloredBlobId: null` value (null is not undefined and not a string), so
 * every freshly-saved state was unloadable and a refresh silently fell back to
 * the default palette. These tests pin the accept/reject boundary so a valid
 * record always round-trips.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { buildMdSysTheme, buildThemeTokens, DEFAULT_SOURCE_TOKEN } from "../src/client/palette.ts";
import {
	clearState,
	loadState,
	saveState,
	STORAGE_KEY,
	type WallpaperState,
} from "../src/client/wallpaper.ts";

function makeState(overrides: Partial<WallpaperState> = {}): WallpaperState {
	return {
		wallpaper: "data:image/jpeg;base64,AAAA",
		recoloredBlobId: null,
		preset: null,
		source: DEFAULT_SOURCE_TOKEN,
		tokens: buildThemeTokens(DEFAULT_SOURCE_TOKEN),
		mdSys: buildMdSysTheme(DEFAULT_SOURCE_TOKEN),
		...overrides,
	};
}

describe("wallpaper state persistence", () => {
	beforeEach(() => {
		localStorage.clear();
	});

	it("round-trips a freshly saved state (recoloredBlobId null)", () => {
		const state = makeState();
		saveState(state);
		const back = loadState();
		expect(back).not.toBeNull();
		expect(back?.wallpaper).toBe(state.wallpaper);
		expect(back?.source).toBe(state.source);
		expect(back?.recoloredBlobId).toBeNull();
	});

	it("round-trips a state that carries a recolored blob key", () => {
		const state = makeState({ recoloredBlobId: "md3-recolored" });
		saveState(state);
		expect(loadState()?.recoloredBlobId).toBe("md3-recolored");
	});

	it("accepts a record that omits recoloredBlobId entirely (older build)", () => {
		const { recoloredBlobId: _omitted, ...legacy } = makeState();
		localStorage.setItem(STORAGE_KEY, JSON.stringify(legacy));
		const back = loadState();
		expect(back).not.toBeNull();
		expect(back?.recoloredBlobId).toBeNull();
	});

	it("defaults a preset when a wallpaper-less record carries none", () => {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				wallpaper: null,
				source: DEFAULT_SOURCE_TOKEN,
				tokens: buildThemeTokens(DEFAULT_SOURCE_TOKEN),
				mdSys: buildMdSysTheme(DEFAULT_SOURCE_TOKEN),
			}),
		);
		const back = loadState();
		expect(back).not.toBeNull();
		expect(typeof back?.preset).toBe("string");
	});

	it("rejects structurally invalid records", () => {
		const good = makeState();
		const cases: unknown[] = [
			null,
			"not-an-object",
			{ ...good, source: "not-a-number" },
			{ ...good, tokens: null },
			{ ...good, mdSys: null },
			{ ...good, wallpaper: 42 },
			{ ...good, recoloredBlobId: 42 },
		];
		for (const bad of cases) {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(bad));
			expect(loadState(), JSON.stringify(bad)?.slice(0, 60)).toBeNull();
		}
	});

	it("returns null when nothing is stored, and clearState removes the record", () => {
		expect(loadState()).toBeNull();
		saveState(makeState());
		expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();
		clearState();
		expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
		expect(loadState()).toBeNull();
	});
});
