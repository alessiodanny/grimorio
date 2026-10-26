import type {
	FaceImageUris,
	LegalityStatus,
	NewOracleCard,
	NewPrinting,
	NewPriceSnapshot,
	NewRuling,
	NewSet
} from '../db/schema.ts';

// A raw Scryfall object. Fields are read defensively, so it is deliberately loose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

const FACE_SEPARATOR = ' // ';
const FACE_TEXT_SEPARATOR = '\n//\n';

const faces = (json: Json): Json[] => (Array.isArray(json.card_faces) ? json.card_faces : []);

/** Distinct values of `key` across the faces, in order of first appearance. */
function unionOfFaces(json: Json, key: string): string[] {
	return [...new Set(faces(json).flatMap((f) => (Array.isArray(f[key]) ? f[key] : [])))];
}

/** A value that Scryfall puts on the card, or on each face for multi-face cards. */
function joinedFaceField(json: Json, key: string, separator: string): string | null {
	if (json[key] != null) return json[key];
	const parts = faces(json)
		.map((f) => f[key])
		.filter((v): v is string => typeof v === 'string');
	return parts.length > 0 ? parts.join(separator) : null;
}

const oracleIdOf = (json: Json): string => json.oracle_id ?? faces(json)[0]?.oracle_id;

export function mapOracle(json: Json): NewOracleCard {
	const cardFaces = faces(json);
	return {
		oracleId: oracleIdOf(json),
		name: json.name,
		manaCost: json.mana_cost || null,
		cmc: json.cmc ?? 0,
		typeLine: json.type_line ?? faces(json)[0]?.type_line ?? '',
		oracleText: joinedFaceField(json, 'oracle_text', FACE_TEXT_SEPARATOR),
		colors: json.colors ?? unionOfFaces(json, 'colors'),
		colorIdentity: json.color_identity ?? [],
		keywords: json.keywords ?? [],
		power: json.power ?? null,
		toughness: json.toughness ?? null,
		loyalty: json.loyalty ?? null,
		defense: json.defense ?? null,
		layout: json.layout,
		cardFaces: cardFaces.length > 0 ? cardFaces : null,
		legalities: (json.legalities ?? {}) as Record<string, LegalityStatus>,
		reserved: json.reserved ?? false,
		edhrecRank: json.edhrec_rank ?? null,
		contentWarning: json.content_warning ?? false,
		data: json
	};
}

function mapImageUris(json: Json): FaceImageUris[] | null {
	const pick = (u: Json): FaceImageUris => ({
		small: u.small,
		normal: u.normal,
		large: u.large,
		art_crop: u.art_crop
	});
	if (json.image_uris) return [pick(json.image_uris)];
	const perFace = faces(json)
		.map((f) => f.image_uris)
		.filter(Boolean);
	return perFace.length > 0 ? perFace.map(pick) : null;
}

export function mapPrinting(json: Json): NewPrinting {
	return {
		id: json.id,
		oracleId: oracleIdOf(json),
		setCode: json.set,
		collectorNumber: json.collector_number,
		lang: json.lang,
		rarity: json.rarity,
		releasedAt: json.released_at,
		artist: json.artist ?? null,
		printedName: joinedFaceField(json, 'printed_name', FACE_SEPARATOR),
		printedTypeLine: joinedFaceField(json, 'printed_type_line', FACE_SEPARATOR),
		printedText: joinedFaceField(json, 'printed_text', FACE_TEXT_SEPARATOR),
		imageUris: mapImageUris(json),
		finishes: json.finishes ?? [],
		promo: json.promo ?? false,
		digital: json.digital ?? false,
		fullArt: json.full_art ?? false,
		textless: json.textless ?? false,
		highresImage: json.highres_image ?? false,
		cardmarketId: json.cardmarket_id ?? null,
		tcgplayerId: json.tcgplayer_id ?? null,
		promoTypes: json.promo_types ?? [],
		booster: json.booster ?? false,
		flavorName: joinedFaceField(json, 'flavor_name', FACE_SEPARATOR),
		data: json
	};
}

const toNumber = (v: unknown): number | null => (v == null || v === '' ? null : Number(v));

/** One price row for the day, or null when the printing has no price at all. */
export function mapPriceSnapshot(json: Json, date: string): NewPriceSnapshot | null {
	const p: Json = json.prices ?? {};
	const row = {
		usd: toNumber(p.usd),
		usdFoil: toNumber(p.usd_foil),
		usdEtched: toNumber(p.usd_etched),
		eur: toNumber(p.eur),
		eurFoil: toNumber(p.eur_foil),
		tix: toNumber(p.tix)
	};
	if (Object.values(row).every((v) => v === null)) return null;
	return { printingId: json.id, date, ...row };
}

export function mapSet(json: Json): NewSet {
	return {
		code: json.code,
		name: json.name,
		setType: json.set_type,
		releasedAt: json.released_at ?? null,
		cardCount: json.card_count ?? 0,
		iconSvgUri: json.icon_svg_uri ?? null,
		parentSetCode: json.parent_set_code ?? null,
		data: json
	};
}

export function mapRuling(json: Json): NewRuling {
	return {
		oracleId: json.oracle_id,
		source: json.source,
		publishedAt: json.published_at,
		comment: json.comment
	};
}
