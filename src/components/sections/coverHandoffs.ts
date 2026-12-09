/**
 * Covers travelling from one scroll section into the next. While a cover is in flight it is drawn
 * by one section only; the other keeps its own copy hidden, so each cover is only ever shown once.
 */
import type { Book } from '../../api/books';

/**
 * Story stack → Library wall. Written by ShelfStory (which flies its stack down onto the wall),
 * read by the Library, which keeps those covers hidden until they land.
 * t: 0 = still in the story's panel, 1 = landed on the wall.
 */
export const shelfHandoff = {
  t: 0,
  /** how many of the wall's covers (from the first) arrive from the story */
  count: 7,
};

/**
 * Library wall → formation stage. Written by the Formations section (which flies the covers from
 * the wall into its stage), read by the Library, which hides the covers that have left.
 * t: 0 = all on the wall, 1 = landed in the formation.
 */
export const formationsHandoff = {
  t: 0,
  /** wall slots (data-lib-card indices) of the covers that fly */
  leaving: [] as number[],
  /** the wall's current tilt in degrees, kept up to date by the Library, so flights start in step */
  wallRx: 4,
  wallRy: 10,
};

/** a value React components can follow with useSyncExternalStore */
function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** the same object until something changes, as useSyncExternalStore needs */
    get: () => value,
    set(next: T) {
      value = next;
      listeners.forEach((l) => l());
    },
  };
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * Formation stage → the fan of picks in the "How it works" panel. Written by the Formations section
 * (which flies its stage covers down into the fan), read by the panel, which renders the same books
 * and shows them only once they have landed.
 */
const fanStore = createStore({
  /** the covers on the formation stage, in stage order; fan slot i receives stage cover i */
  books: [] as Book[],
  /** true once the covers are in the fan (and always where the flight is switched off) */
  landed: false,
});
export const fanHandoff = {
  subscribe: fanStore.subscribe,
  get: fanStore.get,
  setBooks(books: Book[]) {
    const cur = fanStore.get();
    if (!sameIds(books.map((b) => b.id), cur.books.map((b) => b.id))) fanStore.set({ ...cur, books });
  },
  setLanded(landed: boolean) {
    const cur = fanStore.get();
    if (landed !== cur.landed) fanStore.set({ ...cur, landed });
  },
};

/**
 * The fan of picks → the Inspect stage. Written by the Inspect section (which flies its own books out
 * of the fan up into its stage), read by the fan, which hides those covers while they are away.
 */
const inspectStore = createStore({
  /** true while those covers are out of the fan: on their way, or in the Inspect stage */
  away: false,
  /** ids of the books that fly */
  ids: [] as string[],
});
export const inspectHandoff = {
  subscribe: inspectStore.subscribe,
  get: inspectStore.get,
  set(away: boolean, ids: string[]) {
    const cur = inspectStore.get();
    if (away !== cur.away || !sameIds(ids, cur.ids)) inspectStore.set({ away, ids });
  },
};

/**
 * The Inspect stage → the Curator's matches. The Curator says which books it is showing; the Inspect
 * section flies those of them that are on its stage down into the Curator's result cards, and says
 * when they have landed. Until then the Curator keeps its own copies of them hidden.
 */
const curatorStore = createStore({
  /** the books the Curator is showing as its matches, left to right (written by the Curator) */
  ids: [] as string[],
  /** the books on the Inspect stage: whichever of the matches are among them fly in from there */
  pool: [] as string[],
  /** false where the flight is switched off: then every cover simply shows in place */
  on: false,
  /** true once the covers have landed in the Curator */
  landed: false,
});
export const curatorHandoff = {
  subscribe: curatorStore.subscribe,
  get: curatorStore.get,
  setIds(ids: string[]) {
    const cur = curatorStore.get();
    if (!sameIds(ids, cur.ids)) curatorStore.set({ ...cur, ids });
  },
  setFlight(pool: string[], on: boolean, landed: boolean) {
    const cur = curatorStore.get();
    if (on !== cur.on || landed !== cur.landed || !sameIds(pool, cur.pool)) {
      curatorStore.set({ ...cur, pool, on, landed });
    }
  },
};

/**
 * Where on the page (window scroll position) the covers from the Inspect stage have finished landing
 * in the Curator. Kept up to date by the Inspect section, so the flight on to the Catalog starts after.
 */
export const curatorLanding = { scrollY: 0 };

/**
 * The Curator's matches → their own cards in the Catalog grid. Written by the Catalog, which flies
 * them; read by the Curator, which hides those covers once they have set off, and by the Inspect
 * section, which leaves them alone while they are down there.
 */
const catalogStore = createStore({
  /** the books the Catalog grid is showing (its genre filter decides) */
  present: [] as string[],
  /** false where the flight is switched off: then every cover simply shows in place */
  on: false,
  /** true from the moment the Curator's covers set off for the grid */
  started: false,
  /** true once they have landed in it */
  landed: false,
});
export const catalogHandoff = {
  subscribe: catalogStore.subscribe,
  get: catalogStore.get,
  setPresent(present: string[]) {
    const cur = catalogStore.get();
    if (!sameIds(present, cur.present)) catalogStore.set({ ...cur, present });
  },
  setFlight(on: boolean, started: boolean, landed: boolean) {
    const cur = catalogStore.get();
    if (on !== cur.on || started !== cur.started || landed !== cur.landed) {
      catalogStore.set({ ...cur, on, started, landed });
    }
  },
};

/** a leg of the Curator's matches' journey on from the Catalog, flown by the Catalog */
function createLeg() {
  const store = createStore({
    /** the books that fly this leg */
    ids: [] as string[],
    /** false where the flight is switched off: then every cover simply shows in place */
    on: false,
    /** true from the moment the covers set off */
    started: false,
    /** true once they have landed */
    landed: false,
  });
  return {
    subscribe: store.subscribe,
    get: store.get,
    setFlight(on: boolean, started: boolean, landed: boolean, ids: string[]) {
      const cur = store.get();
      if (on !== cur.on || started !== cur.started || landed !== cur.landed || !sameIds(ids, cur.ids)) {
        store.set({ ids, on, started, landed });
      }
    },
  };
}

/**
 * The Catalog's copies of the Curator's matches → the Pricing section's plan for two. The Catalog
 * flies them on with the same covers it flew in, and empties their slots once they have set off; the
 * Pricing section shows them once they land. They fly the matches that have a card in the grid and a
 * place in the plan.
 */
export const pricingHandoff = createLeg();

/**
 * The plan for two → the card of a reader on that plan in the Community section. Flown by the Catalog
 * as well, with the same covers; the Pricing section empties its tray once they have set off, and the
 * reader's card shows them once they land.
 */
export const communityHandoff = createLeg();

/** The reader's card → the FAQ section, under its introduction. Flown by the Catalog as well. */
export const faqHandoff = createLeg();

/**
 * The FAQ section → the send-off's black box, where they stand while its band of covers spins around
 * them, and go out with the others into its swirl. Flown by the Catalog as well; the send-off draws
 * them from the moment they land.
 */
export const sendOffHandoff = createLeg();

/**
 * Whether the Curator's matches in the send-off are at rest in its box (not out in its swirl, or not
 * there at all). Kept up to date by the send-off, so the Catalog only flies them back out of the box
 * once they are back in it.
 */
export const sendOffPicks = { settled: true };

type LegState = ReturnType<ReturnType<typeof createLeg>['get']>;

/**
 * Whether a section keeps its copy of a cover hidden because the cover is away: still on its way there
 * on the leg that lands there (here), or gone on again on the next leg (onward), if there is one.
 */
export const coverAway = (here: LegState, onward: LegState | null, id: string) =>
  here.on &&
  here.ids.includes(id) &&
  (!here.landed || (onward !== null && onward.on && onward.started && onward.ids.includes(id)));
