import { describe, expect, it } from 'vitest';
import { isCJK, normalize } from '#lib/query/normalize';

describe('normalize', () => {
	it('toglie accenti e porta in minuscolo', () => {
		expect(normalize('Èlite Città')).toBe('elite citta');
		expect(normalize('ÀRIA')).toBe('aria');
	});

	it("uniforma gli apostrofi tipografici a '", () => {
		expect(normalize('l’Ira')).toBe("l'ira");
		expect(normalize('l‘Ira')).toBe("l'ira");
		expect(normalize('lʼIra')).toBe("l'ira");
	});

	it('espande æ, œ e ß in maiuscolo e minuscolo', () => {
		expect(normalize('Ætherize')).toBe('aetherize');
		expect(normalize('æther')).toBe('aether');
		expect(normalize('Œuvre')).toBe('oeuvre');
		expect(normalize('œuvre')).toBe('oeuvre');
		expect(normalize('Straße')).toBe('strasse');
	});

	it('per testi CJK usa solo NFKC e minuscolo, senza scomporre', () => {
		expect(normalize('稲妻')).toBe('稲妻');
		expect(normalize('번개')).toBe('번개'); // niente scomposizione in jamo
		expect(normalize('ｶﾞｰﾄﾞ')).toBe('ガード');
	});

	it('una stringa mista latino+CJK conta come CJK', () => {
		expect(normalize('Éclair 稲妻')).toBe('éclair 稲妻');
	});
});

describe('isCJK', () => {
	it('riconosce Han, Hiragana, Katakana e Hangul', () => {
		expect(isCJK('稲妻')).toBe(true);
		expect(isCJK('いなずま')).toBe(true);
		expect(isCJK('イナズマ')).toBe(true);
		expect(isCJK('번개')).toBe(true);
		expect(isCJK('Fulmine')).toBe(false);
		expect(isCJK('Éclair 稲妻')).toBe(true);
	});
});
