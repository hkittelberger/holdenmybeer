/** Where a course is: a US state, or a country. */

export const STATES: Record<string, string> = {
	AL: 'Alabama',
	AK: 'Alaska',
	AZ: 'Arizona',
	AR: 'Arkansas',
	CA: 'California',
	CO: 'Colorado',
	CT: 'Connecticut',
	DE: 'Delaware',
	DC: 'District of Columbia',
	FL: 'Florida',
	GA: 'Georgia',
	HI: 'Hawaii',
	ID: 'Idaho',
	IL: 'Illinois',
	IN: 'Indiana',
	IA: 'Iowa',
	KS: 'Kansas',
	KY: 'Kentucky',
	LA: 'Louisiana',
	ME: 'Maine',
	MD: 'Maryland',
	MA: 'Massachusetts',
	MI: 'Michigan',
	MN: 'Minnesota',
	MS: 'Mississippi',
	MO: 'Missouri',
	MT: 'Montana',
	NE: 'Nebraska',
	NV: 'Nevada',
	NH: 'New Hampshire',
	NJ: 'New Jersey',
	NM: 'New Mexico',
	NY: 'New York',
	NC: 'North Carolina',
	ND: 'North Dakota',
	OH: 'Ohio',
	OK: 'Oklahoma',
	OR: 'Oregon',
	PA: 'Pennsylvania',
	RI: 'Rhode Island',
	SC: 'South Carolina',
	SD: 'South Dakota',
	TN: 'Tennessee',
	TX: 'Texas',
	UT: 'Utah',
	VT: 'Vermont',
	VA: 'Virginia',
	WA: 'Washington',
	WV: 'West Virginia',
	WI: 'Wisconsin',
	WY: 'Wyoming'
};

const CODES =
	'AD AE AG AI AL AM AO AR AS AT AU AW AZ BA BB BD BE BF BG BH BJ BM BN BO BR BS BT BW BZ CA CD CG CH CI CL CM CN CO CR CU CV CW CY CZ DE DK DM DO DZ EC EE EG ES ET FI FJ FM FO FR GA GB GD GE GG GH GI GL GM GP GR GT GU GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KN KR KW KY KZ LA LB LC LI LK LS LT LU LV LY MA MC MD ME MG MK ML MM MO MP MQ MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NZ OM PA PE PF PG PH PK PL PR PS PT PW PY QA RE RO RS RU RW SA SB SC SE SG SI SK SL SM SN SR SV SX SY SZ TC TG TH TJ TL TM TN TO TR TT TW TZ UA UG US UY UZ VC VE VG VI VN VU WS YE ZA ZM ZW'.split(
		' '
	);
const names = new Intl.DisplayNames(['en'], { type: 'region' });
export const countryName = (code: string): string => names.of(code) ?? code;

/** Every country but the US, which is chosen by state. */
export const COUNTRIES = CODES.filter((c) => c !== 'US')
	.map((code) => ({ code, name: countryName(code) }))
	.sort((a, b) => a.name.localeCompare(b.name));

export interface Region {
	/** `TX`, or the country code outside the US */
	region: string;
	country: string;
}

/**
 * One value for a select. A state gets a prefix, because CA is both California
 * and Canada. Empty when the place isn't one we list.
 */
export function regionKey({ region, country }: Region): string {
	if (country === 'US') {
		if (STATES[region]) return `US-${region}`;
		country = region; // OpenStreetMap files Puerto Rico under the US
	}
	return country !== 'US' && CODES.includes(country) ? country : '';
}

export function fromRegionKey(key: string): Region {
	return key.startsWith('US-')
		? { region: key.slice(3), country: 'US' }
		: { region: key, country: key };
}

export const regionName = (r: Region): string =>
	r.country === 'US' ? (STATES[r.region] ?? r.region) : countryName(r.country);

/** "Hartford, WI" or "Saint-Omer, France" */
export const placeName = (c: Region & { city: string }): string =>
	[c.city, c.country === 'US' ? c.region : countryName(c.country)].filter(Boolean).join(', ');
