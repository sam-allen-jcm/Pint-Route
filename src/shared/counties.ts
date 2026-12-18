/**
 * Counties, for "choose your county, then your town" (the pub finder at /pubs and Admin → Imports).
 *
 * Every Food Standards Agency council area (by its exact FSA name, which is also `venues.local_authority`)
 * belongs to one county:
 * - England: ceremonial counties (Reading → Berkshire, Leeds → West Yorkshire, London boroughs → Greater London).
 * - Scotland and Wales: the council area itself (Fife, Highland, Cardiff, Pembrokeshire…), as people use them.
 * - Northern Ireland: the six counties (plus Belfast), each district under the county most of it is in.
 * A council the list doesn't know (a new FSA area) goes under "Other" until it's added here.
 */

export type Country = "England" | "Scotland" | "Wales" | "Northern Ireland";

export interface County {
  name: string;
  slug: string;
  country: Country;
  /** FSA council area names. */
  councils: string[];
}

export const COUNTRIES: Country[] = ["England", "Scotland", "Wales", "Northern Ireland"];

const TABLE: [string, Country, string[]][] = [
  // England
  ["Bedfordshire", "England", ["Bedford", "Central Bedfordshire", "Luton"]],
  [
    "Berkshire",
    "England",
    ["Bracknell Forest", "Reading", "Slough", "West Berkshire", "Windsor and Maidenhead", "Wokingham"],
  ],
  ["Bristol", "England", ["Bristol"]],
  ["Buckinghamshire", "England", ["Buckinghamshire", "Milton Keynes"]],
  [
    "Cambridgeshire",
    "England",
    [
      "Cambridge City",
      "East Cambridgeshire",
      "Fenland",
      "Huntingdonshire",
      "Peterborough City",
      "South Cambridgeshire",
    ],
  ],
  ["Cheshire", "England", ["Cheshire East", "Cheshire West and Chester", "Halton", "Warrington"]],
  ["Cornwall", "England", ["Cornwall", "Isles of Scilly"]],
  ["County Durham", "England", ["Darlington", "Durham", "Hartlepool", "Stockton On Tees"]],
  ["Cumbria", "England", ["Cumberland", "Westmorland and Furness"]],
  [
    "Derbyshire",
    "England",
    [
      "Amber Valley",
      "Bolsover",
      "Chesterfield",
      "Derby City",
      "Derbyshire Dales",
      "Erewash",
      "High Peak",
      "North East Derbyshire",
      "South Derbyshire",
    ],
  ],
  [
    "Devon",
    "England",
    [
      "East Devon",
      "Exeter City",
      "Mid Devon",
      "North Devon",
      "Plymouth City",
      "South Hams",
      "Teignbridge",
      "Torbay",
      "Torridge",
      "West Devon",
    ],
  ],
  ["Dorset", "England", ["Bournemouth, Christchurch and Poole", "Dorset"]],
  ["East Riding of Yorkshire", "England", ["East Riding of Yorkshire", "Hull City", "Hull and Goole Port"]],
  ["East Sussex", "England", ["Brighton and Hove", "Eastbourne", "Hastings", "Lewes", "Rother", "Wealden"]],
  [
    "Essex",
    "England",
    [
      "Basildon",
      "Braintree",
      "Brentwood",
      "Castle Point",
      "Chelmsford",
      "Colchester",
      "Epping Forest",
      "Harlow",
      "Maldon",
      "Rochford",
      "Southend-On-Sea",
      "Tendring",
      "Thurrock",
      "Uttlesford",
    ],
  ],
  [
    "Gloucestershire",
    "England",
    ["Cheltenham", "Cotswold", "Forest of Dean", "Gloucester City", "South Gloucestershire", "Stroud", "Tewkesbury"],
  ],
  [
    "Greater London",
    "England",
    [
      "Barking and Dagenham",
      "Barnet",
      "Bexley",
      "Brent",
      "Bromley",
      "Camden",
      "City of London Corporation",
      "Croydon",
      "Ealing",
      "Enfield",
      "Greenwich",
      "Hackney",
      "Hammersmith and Fulham",
      "Haringey",
      "Harrow",
      "Havering",
      "Hillingdon",
      "Hounslow",
      "Islington",
      "Kensington and Chelsea",
      "Kingston-Upon-Thames",
      "Lambeth",
      "Lewisham",
      "Merton",
      "Newham",
      "Redbridge",
      "Richmond-Upon-Thames",
      "Southwark",
      "Sutton",
      "Tower Hamlets",
      "Waltham Forest",
      "Wandsworth",
      "Westminster",
    ],
  ],
  [
    "Greater Manchester",
    "England",
    ["Bolton", "Bury", "Manchester", "Oldham", "Rochdale", "Salford", "Stockport", "Tameside", "Trafford", "Wigan"],
  ],
  [
    "Hampshire",
    "England",
    [
      "Basingstoke and Deane",
      "East Hampshire",
      "Eastleigh",
      "Fareham",
      "Gosport",
      "Hart",
      "Havant",
      "New Forest",
      "Portsmouth",
      "Rushmoor",
      "Southampton",
      "Test Valley",
      "Winchester City",
    ],
  ],
  ["Herefordshire", "England", ["Herefordshire"]],
  [
    "Hertfordshire",
    "England",
    [
      "Broxbourne",
      "Dacorum",
      "East Hertfordshire",
      "Hertsmere",
      "North Hertfordshire",
      "St Albans City",
      "Stevenage",
      "Three Rivers",
      "Watford",
      "Welwyn Hatfield",
    ],
  ],
  ["Isle of Wight", "England", ["Isle of Wight"]],
  [
    "Kent",
    "England",
    [
      "Ashford",
      "Canterbury City",
      "Dartford",
      "Dover",
      "Folkestone and Hythe",
      "Gravesham",
      "Maidstone",
      "Medway",
      "Sevenoaks",
      "Swale",
      "Thanet",
      "Tonbridge and Malling",
      "Tunbridge Wells",
    ],
  ],
  [
    "Lancashire",
    "England",
    [
      "Blackburn",
      "Blackpool",
      "Burnley",
      "Chorley",
      "Fylde",
      "Hyndburn",
      "Lancaster City",
      "Pendle",
      "Preston",
      "Ribble Valley",
      "Rossendale",
      "South Ribble",
      "West Lancashire",
      "Wyre",
    ],
  ],
  [
    "Leicestershire",
    "England",
    [
      "Blaby",
      "Charnwood",
      "Harborough",
      "Hinckley and Bosworth",
      "Leicester City",
      "Melton",
      "North West Leicestershire",
      "Oadby and Wigston",
    ],
  ],
  [
    "Lincolnshire",
    "England",
    [
      "Boston",
      "East Lindsey",
      "Lincoln City",
      "North East Lincolnshire",
      "North Kesteven",
      "North Lincolnshire",
      "South Holland",
      "South Kesteven",
      "West Lindsey",
    ],
  ],
  ["Merseyside", "England", ["Knowsley", "Liverpool", "Sefton", "St Helens", "Wirral"]],
  [
    "Norfolk",
    "England",
    [
      "Breckland",
      "Broadland",
      "Great Yarmouth",
      "King's Lynn and West Norfolk",
      "North Norfolk",
      "Norwich City",
      "South Norfolk",
    ],
  ],
  ["North Yorkshire", "England", ["Middlesbrough", "North Yorkshire", "Redcar and Cleveland", "River Tees", "York"]],
  ["Northamptonshire", "England", ["North Northamptonshire", "West Northamptonshire"]],
  ["Northumberland", "England", ["Northumberland"]],
  [
    "Nottinghamshire",
    "England",
    [
      "Ashfield",
      "Bassetlaw",
      "Broxtowe",
      "Gedling",
      "Mansfield",
      "Newark and Sherwood",
      "Nottingham City",
      "Rushcliffe",
    ],
  ],
  [
    "Oxfordshire",
    "England",
    ["Cherwell", "Oxford City", "South Oxfordshire", "Vale of White Horse", "West Oxfordshire"],
  ],
  ["Rutland", "England", ["Rutland"]],
  ["Shropshire", "England", ["Shropshire", "Telford and Wrekin Council"]],
  ["Somerset", "England", ["Bath and North East Somerset", "North Somerset", "Somerset"]],
  ["South Yorkshire", "England", ["Barnsley", "Doncaster", "Rotherham", "Sheffield"]],
  [
    "Staffordshire",
    "England",
    [
      "Cannock Chase",
      "East Staffordshire",
      "Lichfield",
      "Newcastle-Under-Lyme",
      "South Staffordshire",
      "Stafford",
      "Staffordshire Moorlands",
      "Stoke-On-Trent",
      "Tamworth",
    ],
  ],
  ["Suffolk", "England", ["Babergh", "East Suffolk", "Ipswich", "Mid Suffolk", "West Suffolk"]],
  [
    "Surrey",
    "England",
    [
      "Elmbridge",
      "Epsom and Ewell",
      "Guildford",
      "Mole Valley",
      "Reigate and Banstead",
      "Runnymede",
      "Spelthorne",
      "Surrey Heath",
      "Tandridge",
      "Waverley",
      "Woking",
    ],
  ],
  ["Tyne and Wear", "England", ["Gateshead", "Newcastle Upon Tyne", "North Tyneside", "South Tyneside", "Sunderland"]],
  ["Warwickshire", "England", ["North Warwickshire", "Nuneaton and Bedworth", "Rugby", "Stratford-on-Avon", "Warwick"]],
  [
    "West Midlands",
    "England",
    ["Birmingham", "Coventry", "Dudley", "Sandwell", "Solihull", "Walsall", "Wolverhampton"],
  ],
  ["West Sussex", "England", ["Adur", "Arun", "Chichester", "Crawley", "Horsham", "Mid Sussex", "Worthing"]],
  ["West Yorkshire", "England", ["Bradford", "Calderdale", "Kirklees", "Leeds", "Wakefield"]],
  ["Wiltshire", "England", ["Swindon", "Wiltshire"]],
  [
    "Worcestershire",
    "England",
    ["Bromsgrove", "Malvern Hills", "Redditch", "Worcester City", "Wychavon", "Wyre Forest"],
  ],
  // Scotland
  ["Aberdeen", "Scotland", ["Aberdeen City"]],
  ["Aberdeenshire", "Scotland", ["Aberdeenshire"]],
  ["Angus", "Scotland", ["Angus"]],
  ["Argyll and Bute", "Scotland", ["Argyll and Bute"]],
  ["City of Edinburgh", "Scotland", ["Edinburgh (City of)"]],
  ["Clackmannanshire", "Scotland", ["Clackmannanshire"]],
  ["Dumfries and Galloway", "Scotland", ["Dumfries and Galloway"]],
  ["Dundee", "Scotland", ["Dundee City"]],
  ["East Ayrshire", "Scotland", ["East Ayrshire"]],
  ["East Dunbartonshire", "Scotland", ["East Dunbartonshire"]],
  ["East Lothian", "Scotland", ["East Lothian"]],
  ["East Renfrewshire", "Scotland", ["East Renfrewshire"]],
  ["Falkirk", "Scotland", ["Falkirk"]],
  ["Fife", "Scotland", ["Fife"]],
  ["Glasgow", "Scotland", ["Glasgow City"]],
  ["Highland", "Scotland", ["Highland"]],
  ["Inverclyde", "Scotland", ["Inverclyde"]],
  ["Midlothian", "Scotland", ["Midlothian"]],
  ["Moray", "Scotland", ["Moray"]],
  ["North Ayrshire", "Scotland", ["North Ayrshire"]],
  ["North Lanarkshire", "Scotland", ["North Lanarkshire"]],
  ["Orkney Islands", "Scotland", ["Orkney Islands"]],
  ["Perth and Kinross", "Scotland", ["Perth and Kinross"]],
  ["Renfrewshire", "Scotland", ["Renfrewshire"]],
  ["Scottish Borders", "Scotland", ["Scottish Borders"]],
  ["Shetland Islands", "Scotland", ["Shetland Islands"]],
  ["South Ayrshire", "Scotland", ["South Ayrshire"]],
  ["South Lanarkshire", "Scotland", ["South Lanarkshire"]],
  ["Stirling", "Scotland", ["Stirling"]],
  ["West Dunbartonshire", "Scotland", ["West Dunbartonshire"]],
  ["West Lothian", "Scotland", ["West Lothian"]],
  ["Western Isles", "Scotland", ["Comhairle nan Eilean Siar (Western Isles)"]],
  // Wales
  ["Blaenau Gwent", "Wales", ["Blaenau Gwent"]],
  ["Bridgend", "Wales", ["Bridgend"]],
  ["Caerphilly", "Wales", ["Caerphilly"]],
  ["Cardiff", "Wales", ["Cardiff"]],
  ["Carmarthenshire", "Wales", ["Carmarthenshire"]],
  ["Ceredigion", "Wales", ["Ceredigion"]],
  ["Conwy", "Wales", ["Conwy"]],
  ["Denbighshire", "Wales", ["Denbighshire"]],
  ["Flintshire", "Wales", ["Flintshire"]],
  ["Gwynedd", "Wales", ["Gwynedd"]],
  ["Isle of Anglesey", "Wales", ["Anglesey"]],
  ["Merthyr Tydfil", "Wales", ["Merthyr Tydfil"]],
  ["Monmouthshire", "Wales", ["Monmouthshire"]],
  ["Neath Port Talbot", "Wales", ["Neath Port Talbot"]],
  ["Newport", "Wales", ["Newport"]],
  ["Pembrokeshire", "Wales", ["Pembrokeshire"]],
  ["Powys", "Wales", ["Powys"]],
  ["Rhondda Cynon Taf", "Wales", ["Rhondda Cynon Taf"]],
  ["Swansea", "Wales", ["Swansea"]],
  ["Torfaen", "Wales", ["Torfaen"]],
  ["Vale of Glamorgan", "Wales", ["Vale of Glamorgan"]],
  ["Wrexham", "Wales", ["Wrexham"]],
  // Northern Ireland
  ["Belfast", "Northern Ireland", ["Belfast City"]],
  [
    "County Antrim",
    "Northern Ireland",
    ["Antrim and Newtownabbey", "Lisburn and Castlereagh City", "Mid and East Antrim"],
  ],
  ["County Armagh", "Northern Ireland", ["Armagh City, Banbridge and Craigavon"]],
  ["County Down", "Northern Ireland", ["Ards and North Down", "Newry, Mourne and Down"]],
  ["County Fermanagh", "Northern Ireland", ["Fermanagh and Omagh"]],
  ["County Londonderry", "Northern Ireland", ["Causeway Coast and Glens", "Derry City and Strabane"]],
  ["County Tyrone", "Northern Ireland", ["Mid Ulster"]],
];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Every county, A–Z within each country (England first). */
export const COUNTIES: County[] = TABLE.map(([name, country, councils]) => ({
  name,
  slug: slug(name),
  country,
  councils,
})).sort((a, b) => COUNTRIES.indexOf(a.country) - COUNTRIES.indexOf(b.country) || a.name.localeCompare(b.name));

const BY_COUNCIL = new Map(COUNTIES.flatMap((c) => c.councils.map((n) => [n.toLowerCase(), c] as const)));
const BY_SLUG = new Map(COUNTIES.map((c) => [c.slug, c]));

/** The county a council area is in (by its FSA name), or null if we don't know it. */
export function countyOf(council: string | null | undefined): County | null {
  return council ? (BY_COUNCIL.get(council.trim().toLowerCase()) ?? null) : null;
}

export function countyBySlug(s: string | null | undefined): County | null {
  return s ? (BY_SLUG.get(s) ?? null) : null;
}
