export type PartnerEntry = {
  readonly flag: string
  readonly country: string
  readonly institutions: readonly string[]
  readonly lat: number
  readonly lng: number
}

export const partnerByCountry = {
  Thailand: {
    flag: '🇹🇭',
    country: 'Thailand',
    institutions: ['BIOTEC', 'MTEC', 'Prince of Songkla University', 'Mahidol University', 'Chulalongkorn University', 'Kasetsart University', 'Chiang Mai University', 'PTT Oil and Retail Business', 'Neogen Asia', 'MDPI Bangkok', 'FoSTAT'],
    lat: 14.0,
    lng: 100.6,
  },
  'United States': {
    flag: '🇺🇸',
    country: 'United States',
    institutions: ['CRDF Global', 'University of British Columbia', 'Oregon State University', 'International Life Sciences Institute (ILSI)'],
    lat: 43.9,
    lng: -120.5,
  },
  'United Kingdom': {
    flag: '🇬🇧',
    country: 'United Kingdom',
    institutions: ['Queen’s University Belfast', 'University of Liverpool', 'Bia Analytical'],
    lat: 53.0,
    lng: -1.5,
  },
  Italy: {
    flag: '🇮🇹',
    country: 'Italy',
    institutions: ['University of Parma', 'Barilla Group', 'ISPA'],
    lat: 42.8,
    lng: 12.8,
  },
  Austria: {
    flag: '🇦🇹',
    country: 'Austria',
    institutions: ['University of Vienna', 'BOKU', 'International Atomic Energy Agency'],
    lat: 47.6,
    lng: 14.1,
  },
  China: {
    flag: '🇨🇳',
    country: 'China',
    institutions: ['China National Center for Food Safety Risk Assessment', 'Pribolab', 'Shaanxi University of Science and Technology', 'Wuhan Polytechnic University', 'Shandong Agricultural University'],
    lat: 35.0,
    lng: 105.0,
  },
  Japan: {
    flag: '🇯🇵',
    country: 'Japan',
    institutions: ['Frontier Laboratories', 'Teiko University', 'Shizuoka University'],
    lat: 36.2,
    lng: 138.3,
  },
  Singapore: {
    flag: '🇸🇬',
    country: 'Singapore',
    institutions: ['SCIEX Singapore', 'Agilent Technologies Singapore', 'A*STAR', 'Nanyang Technological University'],
    lat: 1.35,
    lng: 103.8,
  },
  Ireland: {
    flag: '🇮🇪',
    country: 'Ireland',
    institutions: ['University College Dublin'],
    lat: 53.3,
    lng: -8.0,
  },
  France: {
    flag: '🇫🇷',
    country: 'France',
    institutions: ['L’institut Agro Dijon'],
    lat: 46.5,
    lng: 2.5,
  },
  Belgium: {
    flag: '🇧🇪',
    country: 'Belgium',
    institutions: ['Ghent University'],
    lat: 50.6,
    lng: 4.5,
  },
  Canada: {
    flag: '🇨🇦',
    country: 'Canada',
    institutions: ['International Union of Food Science and Technology'],
    lat: 56.0,
    lng: -106.0,
  },
  Nepal: {
    flag: '🇳🇵',
    country: 'Nepal',
    institutions: ['Nepal Development Research Institute'],
    lat: 28.2,
    lng: 84.0,
  },
  Paraguay: {
    flag: '🇵🇾',
    country: 'Paraguay',
    institutions: ['Microbioticos Paraguay'],
    lat: -23.4,
    lng: -58.4,
  },
  'Hong Kong': {
    flag: '🇭🇰',
    country: 'Hong Kong',
    institutions: ['Hong Kong Baptist University'],
    lat: 22.3,
    lng: 114.2,
  },
  'South Korea': {
    flag: '🇰🇷',
    country: 'South Korea',
    institutions: ['Yonsei University'],
    lat: 36.5,
    lng: 127.8,
  },
  Vietnam: {
    flag: '🇻🇳',
    country: 'Vietnam',
    institutions: ['Phenikaa University', 'Nong Lam University', 'Hochiminh University'],
    lat: 16.5,
    lng: 107.8,
  },
  Malaysia: {
    flag: '🇲🇾',
    country: 'Malaysia',
    institutions: ['Universiti Putra Malaysia'],
    lat: 3.1,
    lng: 101.7,
  },
  Indonesia: {
    flag: '🇮🇩',
    country: 'Indonesia',
    institutions: ['Atma Jaya Catholic University of Indonesia', 'Universitas Indonesia'],
    lat: -2.5,
    lng: 118.0,
  },
  Myanmar: {
    flag: '🇲🇲',
    country: 'Myanmar',
    institutions: ['Myanmar Institute of Strategic and International Studies'],
    lat: 21.0,
    lng: 96.0,
  },
} as const satisfies Record<string, PartnerEntry>

export type PartnerCountry = keyof typeof partnerByCountry

export const partners: readonly (typeof partnerByCountry)[PartnerCountry][] = Object.values(partnerByCountry)

export function isPartnerCountry(value: string): value is PartnerCountry {
  return Object.hasOwn(partnerByCountry, value)
}

/** Precise Google Maps queries for member institutions whose names alone
 *  would not resolve to their real location. Everything else falls back to
 *  "<institution> <country>". */
const institutionLocationOverrides: Readonly<Record<string, string>> = {
  BIOTEC: 'BIOTEC NSTDA Thailand Science Park Pathum Thani',
  MTEC: 'MTEC NSTDA Thailand Science Park Pathum Thani',
  'Prince of Songkla University': 'Prince of Songkla University Hat Yai',
  'Mahidol University': 'Mahidol University Salaya',
  'Chulalongkorn University': 'Chulalongkorn University Bangkok',
  'Kasetsart University': 'Kasetsart University Bangkok',
  'Chiang Mai University': 'Chiang Mai University',
  'PTT Oil and Retail Business': 'PTT Oil and Retail Business Bangkok',
  'MDPI Bangkok': 'MDPI Bangkok Office',
  'L’institut Agro Dijon': 'Institut Agro Dijon',
  'A*STAR': 'A*STAR Biopolis Singapore',
  'Hong Kong Baptist University': 'Hong Kong Baptist University Kowloon Tong',
}

export const institutionMapsQuery = (institution: string, country: PartnerCountry): string =>
  institutionLocationOverrides[institution] ?? `${institution} ${country}`
