import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The worker and the deploy scripts run with plain Node from the files the Dockerfile copies next to
 * the bundle: an import outside those copies breaks them only in production (the price job of
 * 2026-10-29 died on `src/lib/buy/shipping.ts`). Here we follow their runtime imports.
 */
const ROOT = resolve(import.meta.dirname, '../../..');
const ENTRIES = [
	'worker/import.ts',
	'worker/prices.ts',
	'worker/alerts.ts',
	'worker/backfill-mtgjson.ts',
	'deploy/start.ts',
	'deploy/measure-p95.ts'
];

/** Sources of the final stage's `COPY` lines that come from the build context. */
function copiedPaths(): string[] {
	const dockerfile = readFileSync(resolve(ROOT, 'deploy/Dockerfile'), 'utf8');
	const finalStage = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '));
	return [...finalStage.matchAll(/^COPY\s+(.+)$/gm)]
		.map((m) => m[1].split(/\s+/))
		.filter((parts) => !parts.some((part) => part.startsWith('--from=')))
		.flatMap((parts) => parts.filter((part) => !part.startsWith('--')).slice(0, -1));
}

const IMPORTS = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;

/** Files reached by the entries' runtime imports (`import type` is erased by Node). */
function reachable(): string[] {
	const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
		imports: Record<string, string>;
	};
	const alias = (spec: string) => {
		const key = Object.keys(pkg.imports).find((k) =>
			k.endsWith('*') ? spec.startsWith(k.slice(0, -1)) : k === spec
		);
		if (!key) throw new Error(`unknown import alias ${spec}`);
		const target = pkg.imports[key];
		return resolve(
			ROOT,
			key.endsWith('*') ? target.replace('*', spec.slice(key.length - 1)) : target
		);
	};
	const seen = new Set<string>();
	const stack = ENTRIES.map((e) => resolve(ROOT, e));
	while (stack.length) {
		const file = stack.pop()!;
		if (seen.has(file)) continue;
		seen.add(file);
		if (!existsSync(file)) continue;
		for (const [, spec] of readFileSync(file, 'utf8').matchAll(IMPORTS)) {
			if (spec.startsWith('.')) stack.push(resolve(dirname(file), spec));
			else if (spec.startsWith('#')) stack.push(alias(spec));
			else if (spec.startsWith('$')) throw new Error(`${relative(ROOT, file)} imports ${spec}`);
		}
	}
	return [...seen].map((f) => relative(ROOT, f));
}

describe('the production image', () => {
	it('has every file the worker and the deploy scripts import', () => {
		const copied = copiedPaths();
		const outside = reachable().filter(
			(file) => !copied.some((path) => file === path || file.startsWith(`${path}/`))
		);
		expect(outside).toEqual([]);
	});
});
