// Approximate position of the countries in the radioid.net list, for sorting by distance from the own location.
// Spelling as in user.csv (including the inconsistent ones). Large countries have several points; the
// nearest one counts. Accuracy: about ±1°, which is enough for sorting.

import { distanceKm, type LatLon } from '../geo';

type P = [number, number];
const C: Record<string, P[]> = {
  // Europe
  Austria: [[48.2, 16.4], [47.1, 15.4], [47.8, 13.0], [47.3, 11.4], [47.5, 9.7], [46.6, 14.3]],
  Germany: [[48.1, 11.6], [49.5, 11.1], [48.8, 9.2], [50.1, 8.7], [50.9, 7.0], [53.6, 10.0], [52.5, 13.4], [51.1, 13.7], [52.4, 9.7]],
  Switzerland: [[47.4, 8.5], [46.9, 7.4], [46.2, 6.1], [46.0, 8.95], [47.4, 9.4]], Liechtenstein: [[47.16, 9.55]],
  Italy: [[45.5, 9.2], [45.4, 12.3], [46.5, 11.35], [45.1, 7.7], [44.5, 11.3], [41.9, 12.5], [40.9, 14.3], [38.1, 13.4], [40.1, 9.0]], 'San Marino': [[43.94, 12.46]], Slovenia: [[46.1, 14.5]], Croatia: [[45.8, 16.0], [43.5, 16.4], [45.3, 14.4]],
  Hungary: [[47.5, 19.0], [47.7, 17.6], [46.3, 20.1]], Slovakia: [[48.15, 17.1], [48.7, 21.3]], 'Czech Republic': [[50.1, 14.4], [49.2, 16.6], [48.97, 14.5]],
  Poland: [[52.2, 21.0], [50.06, 19.9], [51.1, 17.0], [54.4, 18.6], [52.4, 16.9]],
  France: [[48.9, 2.35], [48.6, 7.75], [45.8, 4.8], [43.3, 5.4], [43.6, 1.4], [44.8, -0.6], [47.2, -1.55], [48.1, -1.7]], Corsica: [[42.1, 9.1]], Monaco: [[43.74, 7.42]], Andorra: [[42.5, 1.5]],
  Spain: [[40.4, -3.7], [41.4, 2.2], [39.5, -0.4], [37.4, -6.0], [43.3, -2.9], [42.9, -8.5], [28.1, -15.4]], Portugal: [[39.6, -8.0]], Gibraltar: [[36.14, -5.35]],
  Belgium: [[50.85, 4.35], [51.2, 4.4], [50.6, 5.6]], Netherlands: [[52.4, 4.9], [51.9, 4.5], [51.4, 5.5], [53.2, 6.6]], Luxemburg: [[49.8, 6.1]],
  'United Kingdom': [[51.5, -0.1], [52.5, -1.9], [53.5, -2.2], [55.0, -1.6], [55.9, -3.2], [57.1, -2.1], [54.6, -5.9], [50.4, -4.1]], Ireland: [[53.2, -8.1]],
  Denmark: [[56.0, 10.0]], 'Faroe Islands': [[62.0, -6.9]], Iceland: [[64.9, -18.6]], Greenland: [[64.2, -51.7], [72.0, -40.0]],
  Norway: [[60.5, 8.5], [68.5, 16.5]], Sweden: [[59.5, 16.0], [65.5, 19.0]], Finland: [[61.9, 25.7], [67.0, 26.0]],
  'Aaland Islands': [[60.2, 20.0]], 'Aland Islands': [[60.2, 20.0]],
  Estonia: [[58.6, 25.0]], Latvia: [[56.9, 24.6]], Lithuania: [[55.2, 23.9]], Belarus: [[53.7, 28.0]],
  Ukraine: [[49.0, 31.4]], Moldova: [[47.2, 28.5]], Romania: [[45.9, 24.97]], Bulgaria: [[42.7, 25.5]],
  Serbia: [[44.0, 20.9]], 'Bosnia and Hercegovina': [[44.2, 17.8]], Montenegro: [[42.7, 19.4]], Kosovo: [[42.6, 20.9]],
  Albania: [[41.2, 20.2]], Macedonia: [[41.6, 21.7]], Greece: [[39.1, 22.0]], Cyprus: [[35.1, 33.4]], Malta: [[35.9, 14.4]],
  Turkiye: [[39.9, 32.9], [39.0, 28.0], [39.0, 40.0]], Türkiye: [[39.9, 32.9], [39.0, 28.0], [39.0, 40.0]],
  Russia: [[55.8, 37.6], [56.8, 60.6], [55.0, 83.0], [52.3, 104.3], [43.1, 131.9]],
  Georgia: [[42.3, 43.4]], Armenia: [[40.1, 45.0]], Azerbaijan: [[40.1, 47.6]],
  // North America and Caribbean
  'United States': [[40.7, -74.0], [41.9, -87.6], [33.7, -84.4], [29.8, -95.4], [39.7, -105.0], [34.1, -118.2], [47.6, -122.3], [61.2, -149.9], [21.3, -157.9]],
  Canada: [[43.7, -79.4], [45.5, -73.6], [44.6, -63.6], [49.9, -97.1], [51.0, -114.1], [49.3, -123.1]],
  Mexico: [[19.4, -99.1], [25.7, -100.3], [20.7, -103.3]], México: [[19.4, -99.1], [25.7, -100.3], [20.7, -103.3]],
  'Puerto Rico': [[18.2, -66.5]], 'Dominican Republic': [[18.7, -70.2]], Haiti: [[19.0, -72.3]], Cuba: [[21.5, -79.0]],
  Jamaica: [[18.1, -77.3]], Bahamas: [[25.0, -77.4]], Bermuda: [[32.3, -64.8]], 'Cayman Islands': [[19.3, -81.3]],
  'U.S. Virgin Islands': [[18.3, -64.9]], 'British Virgin Islands': [[18.4, -64.6]], Anguilla: [[18.2, -63.1]],
  'Saint Kitts and Nevis': [[17.3, -62.7]], 'Antigua and Barbuda': [[17.1, -61.8]], Montserrat: [[16.7, -62.2]],
  Guadeloupe: [[16.2, -61.6]], Dominica: [[15.4, -61.4]], Martinique: [[14.6, -61.0]], 'Saint Lucia': [[13.9, -61.0]],
  'Saint Vincent and the Grenadines': [[13.3, -61.2]], Barbados: [[13.2, -59.5]], Grenada: [[12.1, -61.7]],
  'Trinidad and Tobago': [[10.5, -61.3]], Aruba: [[12.5, -70.0]], Curacao: [[12.2, -69.0]], Bonaire: [[12.2, -68.3]],
  Guatemala: [[15.8, -90.2]], Belize: [[17.2, -88.5]], Honduras: [[15.2, -86.2]], 'El Salvador': [[13.8, -88.9]],
  Nicaragua: [[12.9, -85.2]], 'Costa Rica': [[9.7, -84.0]], Panama: [[8.5, -80.1]],
  // South America
  Colombia: [[4.6, -74.1]], Venezuela: [[8.0, -66.0]], Ecuador: [[-1.8, -78.2]], Peru: [[-9.2, -75.0]],
  Bolivia: [[-16.3, -63.6]], Brazil: [[-23.5, -46.6], [-15.8, -47.9], [-8.0, -34.9], [-3.1, -60.0], [-30.0, -51.2]],
  Paraguay: [[-23.4, -58.4]], Uruguay: [[-32.8, -56.0]], 'Argentina Republic': [[-34.6, -58.4], [-31.4, -64.2], [-41.1, -71.3]],
  Chile: [[-33.4, -70.6], [-23.6, -70.4], [-41.5, -72.9]], Guyana: [[4.9, -58.9]], Suriname: [[4.0, -56.0]],
  'French Guiana': [[4.0, -53.0]], 'Falkland Islands': [[-51.8, -59.0]],
  // Asia and Middle East
  Israel: [[31.5, 34.9]], Lebanon: [[33.9, 35.9]], Jordan: [[31.2, 36.5]], Iraq: [[33.2, 43.7]], Iran: [[32.4, 53.7]],
  Kuwait: [[29.3, 47.5]], 'Saudi Arabia': [[24.7, 46.7], [21.5, 39.2]], Bahrain: [[26.0, 50.6]], Qatar: [[25.3, 51.2]],
  'United Arab Emirates': [[24.5, 54.4]], Oman: [[21.5, 57.0]], Yemen: [[15.6, 48.0]],
  Kazakhstan: [[48.0, 68.0], [43.2, 76.9]], Uzbekistan: [[41.4, 64.6]], Kyrgyzstan: [[41.2, 74.8]],
  Pakistan: [[30.4, 69.3]], India: [[28.6, 77.2], [19.1, 72.9], [13.1, 80.3], [22.6, 88.4]], Nepal: [[28.4, 84.1]],
  Bangladesh: [[23.7, 90.4]], 'Sri Lanka': [[7.9, 80.8]], Maldives: [[3.2, 73.2]],
  China: [[39.9, 116.4], [31.2, 121.5], [23.1, 113.3], [30.6, 104.1], [43.8, 87.6]], 'Hong Kong': [[22.3, 114.2]], Macao: [[22.2, 113.5]],
  Taiwan: [[23.7, 121.0]], Mongolia: [[47.9, 106.9]], 'Korea Republic of': [[36.5, 127.9]],
  Japan: [[35.7, 139.7], [34.7, 135.5], [43.1, 141.3], [33.6, 130.4]],
  // Oceania and Southeast Asia
  Australia: [[-33.9, 151.2], [-37.8, 145.0], [-27.5, 153.0], [-31.95, 115.9], [-34.9, 138.6], [-12.5, 130.8]],
  'New Zealand': [[-41.0, 174.0]], Thailand: [[15.9, 101.0]], Philippines: [[12.9, 121.8]],
  Indonesia: [[-6.2, 106.8], [-7.3, 112.7], [3.6, 98.7], [-8.7, 115.2]], Malaysia: [[3.1, 101.7], [5.4, 116.1]],
  Singapore: [[1.35, 103.8]], 'Brunei Darussalam': [[4.5, 114.7]], Vietnam: [[16.0, 107.8]], Laos: [[18.0, 103.0]],
  'Papua New Guinea': [[-6.3, 143.9]], 'New Caledonia': [[-21.3, 165.5]], Vanuatu: [[-15.4, 166.9]],
  Guam: [[13.4, 144.8]], Palau: [[7.5, 134.6]], Micronesia: [[6.9, 158.2]], Kiribati: [[1.9, -157.4]],
  Samoa: [[-13.8, -172.1]], 'American Samoa': [[-14.3, -170.7]], Tonga: [[-21.2, -175.2]], 'Cook Islands': [[-21.2, -159.8]],
  // Africa
  'South Africa': [[-26.2, 28.0], [-33.9, 18.4], [-29.9, 31.0]], Namibia: [[-22.6, 17.1]], Botswana: [[-22.3, 24.7]],
  Zimbabwe: [[-19.0, 29.2]], Zambia: [[-13.1, 27.8]], Mozambique: [[-18.7, 35.5]], Malawi: [[-13.3, 34.3]],
  Lesotho: [[-29.6, 28.2]], Swasiland: [[-26.5, 31.5]], Madagascar: [[-18.8, 46.9]], Mauritius: [[-20.3, 57.6]],
  Reunion: [[-21.1, 55.5]], Seychelles: [[-4.7, 55.5]], Tanzania: [[-6.4, 34.9]], Kenya: [[-0.02, 37.9]],
  Djibouti: [[11.8, 42.6]], Sudan: [[12.9, 30.2]], Egypt: [[26.8, 30.8]], Morocco: [[31.8, -7.1]], Algeria: [[28.0, 1.7]],
  Mauretania: [[21.0, -10.9]], Senegal: [[14.5, -14.5]], 'Cape Verde': [[16.0, -24.0]], Guinea: [[9.9, -9.7]],
  Liberia: [[6.4, -9.4]], 'Ivory Coast': [[7.5, -5.5]], Ghana: [[7.9, -1.0]], Togo: [[8.6, 0.8]], Nigeria: [[9.1, 8.7]],
  'Burkina Faso': [[12.2, -1.6]], Chad: [[15.5, 18.7]], Cameroon: [[7.4, 12.4]], 'Central African Republic': [[6.6, 20.9]],
  'Equatorial Guinea': [[1.6, 10.3]], 'Ascension Island': [[-7.95, -14.4]],
};

/** Distance in km from the location to the nearest point of the country, or null if the country is unknown. */
export function countryDistanceKm(country: string, from: LatLon): number | null {
  const pts = C[country];
  if (!pts) return null;
  return Math.min(...pts.map(([lat, lon]) => distanceKm(from, { lat, lon })));
}

export const knownCountry = (country: string) => country in C;
