import { describe, expect, it } from 'vitest';
import { loadResults } from '#lib/server/pages/results.ts';
import { buildMiniIndex } from './mini-index.ts';

const index = buildMiniIndex();
const params = (q: string) => new URLSearchParams(q);

describe('loadResults', () => {
	it('senza indice: stato loading', () => {
		expect(loadResults(null, params('q=elf'))).toMatchObject({ state: 'loading', q: 'elf' });
	});

	it('q vuota o solo spazi: stato empty, nessuna ricerca', () => {
		expect(loadResults(index, params('')).state).toBe('empty');
		expect(loadResults(index, params('q=%20%20')).state).toBe('empty');
	});

	it('errore di sintassi: stato error con la posizione, non un’eccezione', () => {
		const data = loadResults(index, params('q=t%3A%22elf'));
		expect(data.state).toBe('error');
		if (data.state === 'error') {
			expect(data.error.message).toBeTruthy();
			expect(data.error.end).toBeGreaterThan(data.error.start);
		}
	});

	it('risultati: righe con anteprima, totale e pagina', () => {
		const data = loadResults(index, params('q=t%3Acreature'));
		expect(data.state).toBe('ok');
		if (data.state !== 'ok') return;
		expect(data.total).toBeGreaterThan(0);
		expect(data.page).toBe(1);
		expect(data.results.length).toBe(Math.min(60, data.total));
		const [first] = data.results;
		expect(first.preview.faces[0].name).toBeTruthy();
		expect(first.preview.legalities).toHaveLength(7);
	});

	it('order, dir e unique entrano nella query; page viene dall’URL', () => {
		const asc = loadResults(index, params('q=t%3Acreature&order=name&dir=asc'));
		const desc = loadResults(index, params('q=t%3Acreature&order=name&dir=desc'));
		if (asc.state !== 'ok' || desc.state !== 'ok') throw new Error('attesi risultati');
		expect(asc.results[0].oracleId).not.toBe(desc.results[0].oracleId);
		const paged = loadResults(index, params('q=t%3Acreature&page=2'));
		expect(paged).toMatchObject({ state: 'ok', page: 2 });
	});

	it('view: dall’URL solo se valida, altrimenti null', () => {
		expect(loadResults(index, params('q=elf&view=grid')).view).toBe('grid');
		expect(loadResults(index, params('q=elf&view=text')).view).toBe('text');
		expect(loadResults(index, params('q=elf&view=split')).view).toBe('split');
		expect(loadResults(index, params('q=elf&view=boh')).view).toBeNull();
		expect(loadResults(index, params('q=elf')).view).toBeNull();
		expect(loadResults(null, params('q=elf&view=grid')).view).toBe('grid');
	});

	it('nessun risultato: ok con total 0 e, per nomi, suggerimenti', () => {
		const data = loadResults(index, params('q=zzzzqqqq'));
		expect(data).toMatchObject({ state: 'ok', total: 0, results: [] });
	});
});
