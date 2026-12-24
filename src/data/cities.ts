/** A city label on the 2D map, like the town names on common map apps. */
export interface City {
  name: string;
  lat: number;
  lon: number;
  /** 1 = largest cities (always named), 2 = large towns, 3 = smaller towns (named when zoomed in). */
  tier: 1 | 2 | 3;
}

/** Cities and towns across Bavaria. Coordinates are WGS84. */
export const CITIES: City[] = [
  { name: 'Munich', lat: 48.1371, lon: 11.5754, tier: 1 },
  { name: 'Nuremberg', lat: 49.4539, lon: 11.0773, tier: 1 },
  { name: 'Augsburg', lat: 48.3705, lon: 10.8978, tier: 1 },
  { name: 'Regensburg', lat: 49.0195, lon: 12.0975, tier: 2 },
  { name: 'Ingolstadt', lat: 48.7665, lon: 11.4258, tier: 2 },
  { name: 'Würzburg', lat: 49.794, lon: 9.932, tier: 2 },
  { name: 'Fürth', lat: 49.4771, lon: 10.9887, tier: 2 },
  { name: 'Erlangen', lat: 49.5897, lon: 11.0043, tier: 2 },
  { name: 'Bayreuth', lat: 49.9456, lon: 11.5713, tier: 2 },
  { name: 'Bamberg', lat: 49.891, lon: 10.891, tier: 2 },
  { name: 'Aschaffenburg', lat: 49.9807, lon: 9.1469, tier: 2 },
  { name: 'Landshut', lat: 48.5373, lon: 12.1527, tier: 2 },
  { name: 'Kempten', lat: 47.7267, lon: 10.3139, tier: 2 },
  { name: 'Rosenheim', lat: 47.8561, lon: 12.1289, tier: 2 },
  { name: 'Schweinfurt', lat: 50.0483, lon: 10.2344, tier: 2 },
  { name: 'Passau', lat: 48.566, lon: 13.431, tier: 2 },
  { name: 'Hof', lat: 50.3135, lon: 11.9128, tier: 2 },
  { name: 'Amberg', lat: 49.4427, lon: 11.863, tier: 3 },
  { name: 'Straubing', lat: 48.8813, lon: 12.5731, tier: 3 },
  { name: 'Neu-Ulm', lat: 48.3927, lon: 10.011, tier: 3 },
  { name: 'Weiden', lat: 49.6768, lon: 12.1561, tier: 3 },
  { name: 'Memmingen', lat: 47.9878, lon: 10.1816, tier: 3 },
  { name: 'Coburg', lat: 50.2612, lon: 10.9627, tier: 3 },
  { name: 'Ansbach', lat: 49.3004, lon: 10.5717, tier: 3 },
  { name: 'Garmisch-Partenkirchen', lat: 47.4917, lon: 11.0955, tier: 3 },
  { name: 'Bad Tölz', lat: 47.7606, lon: 11.558, tier: 3 },
  { name: 'Traunstein', lat: 47.8683, lon: 12.6433, tier: 3 },
  { name: 'Dachau', lat: 48.2596, lon: 11.4339, tier: 3 },
  { name: 'Freising', lat: 48.4028, lon: 11.7489, tier: 3 },
  { name: 'Eichstätt', lat: 48.892, lon: 11.184, tier: 3 },
  { name: 'Kelheim', lat: 48.917, lon: 11.872, tier: 3 },
  { name: 'Nördlingen', lat: 48.851, lon: 10.489, tier: 3 },
  { name: 'Lindau', lat: 47.5459, lon: 9.682, tier: 3 },
  { name: 'Füssen', lat: 47.5714, lon: 10.699, tier: 3 },
  { name: 'Mittenwald', lat: 47.442, lon: 11.262, tier: 3 },
  { name: 'Berchtesgaden', lat: 47.631, lon: 13.002, tier: 3 },
  { name: 'Prien am Chiemsee', lat: 47.856, lon: 12.346, tier: 3 },
  { name: 'Bad Reichenhall', lat: 47.725, lon: 12.878, tier: 3 },
  { name: 'Rothenburg ob der Tauber', lat: 49.3776, lon: 10.1788, tier: 3 },
];

/** Lowest map zoom at which a city of each tier gets a label. */
export const CITY_MIN_ZOOM: Record<1 | 2 | 3, number> = {
  1: 6.4,
  2: 7.6,
  3: 9.1,
};
