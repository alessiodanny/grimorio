/** Names of the formats (Scryfall keys), the same in every language. */
export const FORMAT_NAMES: Readonly<Record<string, string>> = {
	standard: 'Standard',
	future: 'Future Standard',
	pioneer: 'Pioneer',
	modern: 'Modern',
	legacy: 'Legacy',
	vintage: 'Vintage',
	pauper: 'Pauper',
	premodern: 'Premodern',
	oldschool: 'Old School',
	historic: 'Historic',
	timeless: 'Timeless',
	alchemy: 'Alchemy',
	commander: 'Commander',
	brawl: 'Brawl',
	standardbrawl: 'Standard Brawl',
	paupercommander: 'Pauper Commander',
	oathbreaker: 'Oathbreaker',
	duel: 'Duel Commander',
	predh: 'PreDH',
	penny: 'Penny Dreadful',
	gladiator: 'Gladiator',
	competitivebrawl: 'Competitive Brawl'
};

export const formatName = (format: string): string => FORMAT_NAMES[format] ?? format;
