/** Scene layers the LAYERS panel toggles (igor-world design 5, igor-amr design 6). */
export const LAYER_IDS = [
  'racking',
  'markings',
  'zones',
  'routes',
  'labels',
  'people',
  'fields',
  'nav',
] as const;
export type LayerId = (typeof LAYER_IDS)[number];
export type Layers = Record<LayerId, boolean>;

export const LAYER_NAMES: Readonly<Record<LayerId, string>> = {
  racking: 'Racking',
  markings: 'Floor markings',
  zones: 'Safety zones',
  routes: 'Routes',
  labels: 'Labels',
  people: 'People and vehicles',
  fields: 'Safety fields',
  nav: 'Navigation grid',
};

/** Every layer on except the navigation grid. */
export const DEFAULT_LAYERS: Layers = {
  racking: true,
  markings: true,
  zones: true,
  routes: true,
  labels: true,
  people: true,
  fields: true,
  nav: false,
};
