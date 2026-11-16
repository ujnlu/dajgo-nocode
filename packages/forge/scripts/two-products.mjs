// A prompt that is two products, said in the prompt's own words.
//
// The resolver refuses to split an application on inferred cues, and that refusal is
// right: `hybrid` doubles the scaffold, the fixtures, the browser pass and the release,
// and a request that mentions an admin screen beside a public one is one application
// with an authorized role. `public-surface.mjs` says so at the top and this does not
// change it.
//
// What it does not cover is a request that has already made the split itself. A
// measured run arrived with two labelled halves -- `toC：创建一个面向消费者的餐厅订座
// 应用` and `toB：生成一套可运行的餐厅预约与门店运营 ToB 应用，并配套生成可发布的顾客
// 订座前台` -- and forge read it as one. The run briefed it, scaffolded it, saw what it
// had, briefed a second root, scaffolded that, abandoned both, and briefed a third and
// fourth. Four scaffolds, two thrown away, three and a half minutes before any page was
// written, and every step of it re-deriving something the prompt had said in its first
// four characters.
//
// So: no inference. Both halves have to be labelled, and then the brief says what the
// prompt already said.

// Labels, not topics. `面向消费者` on its own is an audience and stays out; `toC：` is
// the author telling you where the first product ends.
const LABELS = {
  consumer: [
    /\bto\s?c\b\s*[:：]/iu,
    /\b2c\b\s*[:：]/iu,
    /(?:^|\n)\s*(?:顾客|消费者|用户|客户)端\s*[:：]/u,
    /\bconsumer[- ]facing app\b\s*[:：]?/iu,
  ],
  operations: [
    /\bto\s?b\b\s*[:：]/iu,
    /\b2b\b\s*[:：]/iu,
    /(?:^|\n)\s*(?:商家|运营|管理|后台|门店)端\s*[:：]/u,
  ],
};

// The other shape the same request takes: one labelled product that asks, in a
// subordinate clause, for the other one as well.
const ALSO_BUILD = [
  /并配套生成[^。；\n]{0,40}(?:前台|顾客端|消费者端|小程序|门户)/u,
  /同时(?:生成|交付|提供)[^。；\n]{0,40}(?:前台|后台|顾客端|运营端|管理端)/u,
  /配套(?:一套|生成)[^。；\n]{0,40}(?:前台|后台)/u,
  /\balong with a (?:separate |publishable )?(?:customer|public|consumer)[- ]facing\b/iu,
];

function hits(patterns, text) {
  return patterns.map(pattern => pattern.exec(text)?.[0]?.trim()).filter(Boolean);
}

export function twoProducts(prompt) {
  const text = String(prompt ?? '');
  const consumer = hits(LABELS.consumer, text);
  const operations = hits(LABELS.operations, text);
  const also = hits(ALSO_BUILD, text);
  const labelled = consumer.length > 0 && operations.length > 0;
  if (!labelled && also.length === 0) return null;
  return {
    markers: [...new Set([...consumer, ...operations, ...also])],
    reason: labelled
      ? 'the request labels two products and describes each separately.'
      : 'the request asks for a second, separately publishable surface alongside the one it '
        + 'describes.',
    // Said as a decision, because it is one, and because the cost of getting it wrong
    // is asymmetric: a wrong split costs a second scaffold, and a missed one costs a
    // product with a back-office layout on its consumer pages.
    decide:
      'Two products — `forge brief` and `forge scaffold` once per root, with the half of '
      + 'the prompt that belongs to it, before either is scaffolded. They resolve to '
      + 'different packs, different roles and different navigation, and a root scaffolded '
      + 'from the whole prompt is thrown away rather than narrowed. One product with an '
      + 'authorized role — proceed here and ignore this; the split is not inferred and '
      + 'nothing below depends on it.',
    // What this used to say was that authoring the shared entities once and applying the
    // same records to both roots makes 'a booking made on the consumer side the one the
    // operations side confirms'. It does not, and it is the one sentence a run reads on
    // this subject. Measured on the delivered 苔庭 pair: both roots were seeded from the
    // same authored records, both looked consistent at t=0, and the toB console confirmed
    // none of the toC bookings -- reported back as 「toC 跟 toB 的应用后端没有打通」. Same
    // records is a starting state; each root opens its own '.data/app.sqlite'.
    //
    // The mechanism that does share is one database file, and it has a trap in front of
    // it that the run hit blind: it reached for a 'MANUS_SKIP_FIXTURE_SEED' that does not
    // exist, which silently did nothing, before reading the adapter's source for the two
    // names below. Both are template contract; neither was written down anywhere a run
    // looks.
    shared:
      'Two roots do not mean two datasets, and the same seed records in both is not one '
      + 'dataset either: each root opens its own `.data/app.sqlite`, so a booking the '
      + 'consumer side writes at runtime is one the operations side never sees. What '
      + 'shares is the database file. Run both roots against the same `APP_DATA_DIR` '
      + '(`nocode preview <root> --data-dir <shared>`), and let exactly one of them seed: '
      + 'the second starts `--no-seed` (`MANUS_INITIAL_DATA=0`, if this run is starting the '
      + 'server itself), because the seeder retires every seeded row its '
      + 'own plan does not list, so two seeding roots delete each other\'s entities on '
      + 'every boot. The rows join on the entity\'s `name` and the positional fixture id '
      + '`initial-<entity>-<n>`, so a shared entity is spelled and ordered the same way in '
      + 'both payloads -- `Store` here and `RestaurantStore` there is two tables that '
      + 'never meet. Seed from the root whose plan covers the shared entities -- usually the '
      + 'operations side, since only the seeding plan produces rows and an entity only the '
      + 'other root declares opens empty.',
  };
}
