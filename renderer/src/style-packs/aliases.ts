/** Other names that maps commonly give to the terrain of the built-in packs, by recipe. */
const SYNONYMS: [recipe: string, aliases: string[]][] = [
  ['clear', ['open', 'plain', 'plains', 'grass', 'grassland', 'steppe', 'field', 'fields']],
  ['forest', ['woods', 'wood', 'trees', 'woodland', 'light_woods', 'heavy_woods', 'pine_woods']],
  ['swamp', ['marsh', 'bog', 'wetland', 'wetlands', 'flooded']],
  ['water', ['lake', 'sea', 'ocean', 'all_sea']],
  ['hill', ['hills', 'rough', 'broken', 'ridge']],
  ['mountain', ['mountains', 'alpine']],
  ['fortification', ['fort', 'fortified', 'fortified_line', 'entrenchment', 'trench', 'bunker']],
  ['road', ['highway', 'autobahn', 'motorway', 'primary_road', 'major_road', 'secondary_road']],
  ['trail', ['track', 'path', 'minor_road']],
  ['railroad', ['rail', 'railway', 'rail_line', 'train']],
  ['river', ['major_river', 'minor_river', 'stream', 'creek', 'canal', 'wadi']],
  ['cliff', ['escarpment', 'slope', 'crest']],
  ['coastline', ['coast', 'shore', 'shoreline', 'beach']],
  ['city', ['town', 'village', 'minor_city', 'urban', 'settlement']],
  ['major_city', ['capital', 'capital_city', 'metropolis', 'large_city']],
  ['german_setup', ['axis_setup', 'badge_cross']],
  ['soviet_setup', ['russian_setup', 'allied_setup', 'badge_star']],
  ['bridge', ['crossing', 'ford', 'ferry']],
  ['tower', ['lighthouse', 'landmark']],
  ['oil_field', ['oil', 'oil_well', 'oilfield', 'oil_fields', 'refinery']],
];

/** Terrain aliases shared by the built-in packs: alias -> recipe key. */
export function commonAliases(): Record<string, string> {
  return Object.fromEntries(
    SYNONYMS.flatMap(([recipe, aliases]) => aliases.map((alias) => [alias, recipe]))
  );
}
