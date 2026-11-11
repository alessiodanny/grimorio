import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The worker and the deploy scripts run with plain Node from the files the Dockerfile copies next to
 * the bundle: an import outside those copies breaks them only in production (the price job of
 * 2026-10-29 died on `src/lib/buy/shipping.ts`), and so does an import Node cannot resolve as it is
 * written, without its `.ts` (the alerts job of 2026-11-10 died on `./diagnostics`: the bundle is
 * lenient, Node is not). Here we follow their runtime imports.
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

/**
 * Files reached by the entries' runtime imports (`import type` is erased by Node), and the imports
 * that name no file as they are written.
 */
function reachable(): { files: string[]; unresolved: string[] } {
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
	const unresolved: string[] = [];
	const stack = ENTRIES.map((e) => resolve(ROOT, e));
	while (stack.length) {
		const file = stack.pop()!;
		if (seen.has(file)) continue;
		seen.add(file);
		for (const [, spec] of readFileSync(file, 'utf8').matchAll(IMPORTS)) {
			if (spec.startsWith('$')) throw new Error(`${relative(ROOT, file)} imports ${spec}`);
			if (!spec.startsWith('.') && !spec.startsWith('#')) continue;
			const target = spec.startsWith('.') ? resolve(dirname(file), spec) : alias(spec);
			if (existsSync(target) && statSync(target).isFile()) stack.push(target);
			else unresolved.push(`${relative(ROOT, file)}: ${spec}`);
		}
	}
	return { files: [...seen].map((f) => relative(ROOT, f)), unresolved };
}

describe('the production image', () => {
	it('has every file the worker and the deploy scripts import', () => {
		const copied = copiedPaths();
		const outside = reachable().files.filter(
			(file) => !copied.some((path) => file === path || file.startsWith(`${path}/`))
		);
		expect(outside).toEqual([]);
	});

	it('only imports files Node finds as they are written', () => {
		expect(reachable().unresolved).toEqual([]);
	});
});
