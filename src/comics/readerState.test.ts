import { describe, expect, it } from 'vitest';
import {
  buildLeaves,
  clampPage,
  fitContain,
  keyAction,
  leafIndexOfPage,
  leafLabel,
  leafLayout,
  localBookmarks,
  localProgress,
  medianRatio,
  pageBox,
  resumePage,
  sideAction,
  stepLeaf,
  swipeAction,
  turnPose,
  type KV,
  type PageInfo,
} from './readerState';

const pages = (n: number, spreads: number[] = []): PageInfo[] => Array.from({ length: n }, (_, i) => ({ n: i + 1, w: spreads.includes(i + 1) ? 1600 : 800, h: 1200, spread: spreads.includes(i + 1) }));
const memory = (): KV & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};

describe('which pages are on view together', () => {
  it('shows one page at a time in single-page mode', () => {
    expect(buildLeaves(pages(4), false)).toEqual([[1], [2], [3], [4]]);
  });

  it('keeps the cover alone and pairs the rest: 1, 2–3, 4–5', () => {
    expect(buildLeaves(pages(6), true)).toEqual([[1], [2, 3], [4, 5], [6]]);
    expect(buildLeaves(pages(5), true)).toEqual([[1], [2, 3], [4, 5]]);
    expect(buildLeaves(pages(1), true)).toEqual([[1]]);
    expect(buildLeaves([], true)).toEqual([]);
  });

  it('shows a double-page spread alone and starts the pairing again after it', () => {
    expect(buildLeaves(pages(8, [4]), true)).toEqual([[1], [2, 3], [4], [5, 6], [7, 8]]);
    expect(buildLeaves(pages(6, [3]), true)).toEqual([[1], [2], [3], [4, 5], [6]]); // page 2 has no partner: next to a spread
    expect(buildLeaves(pages(4, [1]), true)).toEqual([[1], [2, 3], [4]]); // a spread as the cover
  });

  it('never loses or repeats a page', () => {
    for (const spreads of [[], [2], [5], [2, 3], [1, 7]]) {
      const flat = buildLeaves(pages(9, spreads), true).flat();
      expect(flat).toEqual(Array.from({ length: 9 }, (_, i) => i + 1));
    }
  });

  it('puts the cover on the right, a lone last page on the left, and a spread across both', () => {
    const p = pages(7, [4]);
    const leaves = buildLeaves(p, true);
    expect(leafLayout(leaves[0], 0, p, true)).toEqual({ left: null, right: 1, wide: null });
    expect(leafLayout(leaves[1], 1, p, true)).toEqual({ left: 2, right: 3, wide: null });
    expect(leafLayout(leaves[2], 2, p, true)).toEqual({ left: null, right: null, wide: 4 });
    expect(leafLayout(leaves[4], 4, p, true)).toEqual({ left: 7, right: null, wide: null });
    expect(leafLayout([2], 1, p, false)).toEqual({ left: null, right: 2, wide: null });
    expect(leafLayout(undefined, 0, p, true)).toEqual({ left: null, right: null, wide: null });
  });

  it('finds the leaf of a page and names the pages on view', () => {
    const leaves = buildLeaves(pages(7), true);
    expect(leafIndexOfPage(leaves, 1)).toBe(0);
    expect(leafIndexOfPage(leaves, 5)).toBe(2);
    expect(leafIndexOfPage(leaves, 99)).toBe(0);
    expect(leafLabel([4, 5])).toBe('4–5');
    expect(leafLabel([7])).toBe('7');
    expect(leafLabel(undefined)).toBe('');
  });

  it('keeps a page number inside the comic', () => {
    expect(clampPage(0, 12)).toBe(1);
    expect(clampPage(99, 12)).toBe(12);
    expect(clampPage(5.6, 12)).toBe(6);
    expect(clampPage(Number.NaN, 12)).toBe(1);
  });
});

describe('sizing for pages of any shape', () => {
  it('uses the usual page shape of the comic, ignoring spreads', () => {
    expect(medianRatio(pages(5))).toBeCloseTo(800 / 1200);
    expect(medianRatio(pages(5, [2, 3]))).toBeCloseTo(800 / 1200);
    expect(medianRatio([])).toBeCloseTo(2 / 3);
  });

  it('fits a page whole inside its box, centred, whatever its shape', () => {
    expect(fitContain(400, 600, 800, 1200)).toEqual({ w: 400, h: 600, x: 0, y: 0 });
    const wide = fitContain(400, 600, 1600, 800);
    expect(wide.w).toBe(400);
    expect(wide.h).toBe(200);
    expect(wide.y).toBe(200);
    const tall = fitContain(400, 600, 400, 1600);
    expect(tall.h).toBe(600);
    expect(tall.w).toBe(150);
    expect(tall.x).toBe(125);
  });

  it('sizes the book to the room: one page, or two side by side', () => {
    expect(pageBox(1000, 600, 2 / 3, false)).toEqual({ w: 400, h: 600 });
    expect(pageBox(1000, 900, 2 / 3, false)).toEqual({ w: 600, h: 900 });
    const two = pageBox(1000, 900, 2 / 3, true);
    expect(two.w * 2).toBeLessThanOrEqual(1000);
    expect(pageBox(10, 10, 2 / 3, true).h).toBeGreaterThanOrEqual(120);
  });
});

describe('turning pages', () => {
  it('goes forward and back one leaf, stops at both ends, and allows the closed cover before the first', () => {
    expect(stepLeaf(0, 1, 5)).toBe(1);
    expect(stepLeaf(4, 1, 5)).toBeNull();
    expect(stepLeaf(0, -1, 5)).toBe(-1);
    expect(stepLeaf(-1, -1, 5)).toBeNull();
    expect(stepLeaf(-1, 1, 5)).toBe(0);
  });

  it('lets the sheet fall, curl most in the middle and lie flat at both ends', () => {
    expect(turnPose(0, 1)).toMatchObject({ a: -0, bend: 0, shade: 0 });
    expect(turnPose(1, 1).a).toBe(-180);
    expect(turnPose(1, 1).bend).toBeCloseTo(0, 5);
    const mid = turnPose(0.5, 1);
    expect(mid.a).toBe(-90);
    expect(mid.bend).toBeGreaterThan(turnPose(0.1, 1).bend);
    expect(mid.shade).toBeCloseTo(1);
    // turning back is the same turn played in reverse
    expect(turnPose(0, -1).a).toBe(-180);
    expect(turnPose(1, -1).a).toBe(-0);
    expect(turnPose(0.25, -1).a).toBeCloseTo(turnPose(0.75, 1).a);
    expect(turnPose(5, 1).a).toBe(-180); // out-of-range progress is held in range
  });
});

describe('keys, swipes and taps', () => {
  it('maps the arrows to the page direction, and flips them for right-to-left comics', () => {
    expect(keyAction('ArrowRight', false)).toBe('next');
    expect(keyAction('ArrowLeft', false)).toBe('prev');
    expect(keyAction('ArrowRight', true)).toBe('prev');
    expect(keyAction('ArrowLeft', true)).toBe('next');
    expect(keyAction(' ', false)).toBe('next');
    expect(keyAction(' ', false, true)).toBe('prev');
    expect(keyAction('PageDown', true)).toBe('next');
    expect(keyAction('Home', false)).toBe('first');
    expect(keyAction('End', false)).toBe('last');
    expect(keyAction('f', false)).toBe('fullscreen');
    expect(keyAction('Escape', false)).toBe('close');
    expect(keyAction('q', false)).toBeNull();
  });

  it('reads a swipe: long enough and mostly sideways; left is forward, except right-to-left', () => {
    expect(swipeAction(-120, 10, false)).toBe('next');
    expect(swipeAction(120, 10, false)).toBe('prev');
    expect(swipeAction(-120, 10, true)).toBe('prev');
    expect(swipeAction(120, 10, true)).toBe('next');
    expect(swipeAction(-20, 0, false)).toBeNull(); // too short
    expect(swipeAction(-100, 140, false)).toBeNull(); // mostly vertical: a scroll, not a turn
  });

  it('sends the left edge back and the right edge forward, reversed for right-to-left', () => {
    expect(sideAction('right', false)).toBe('next');
    expect(sideAction('left', false)).toBe('prev');
    expect(sideAction('right', true)).toBe('prev');
    expect(sideAction('left', true)).toBe('next');
  });
});

describe('remembering the place', () => {
  it('saves and restores where a visitor stopped, and ignores nonsense', () => {
    const s = memory();
    expect(localProgress.get(s, 'saga-1', 20)).toBeNull();
    localProgress.set(s, 'saga-1', 7);
    expect(localProgress.get(s, 'saga-1', 20)).toBe(7);
    expect(localProgress.get(s, 'saga-1', 5)).toBeNull(); // the comic has since lost pages
    expect(localProgress.get(s, 'other', 20)).toBeNull();
    s.setItem('openshelves:comic:bad:page', 'abc');
    expect(localProgress.get(s, 'bad', 20)).toBeNull();
    localProgress.clear(s, 'saga-1');
    expect(localProgress.get(s, 'saga-1', 20)).toBeNull();
  });

  it('toggles bookmarks, keeps them sorted and unique, and survives corrupt data', () => {
    const s = memory();
    expect(localBookmarks.toggle(s, 'x', 9, 20)).toEqual([9]);
    expect(localBookmarks.toggle(s, 'x', 3, 20)).toEqual([3, 9]);
    expect(localBookmarks.toggle(s, 'x', 9, 20)).toEqual([3]);
    expect(localBookmarks.list(s, 'x', 5)).toEqual([3]);
    expect(localBookmarks.list(s, 'x', 2)).toEqual([]);
    s.setItem('openshelves:comic:bad:bookmarks', '{not json');
    expect(localBookmarks.list(s, 'bad', 20)).toEqual([]);
    s.setItem('openshelves:comic:odd:bookmarks', JSON.stringify([2, 2, 'a', 99, 4.5, 1]));
    expect(localBookmarks.list(s, 'odd', 20)).toEqual([1, 2]);
  });

  it('offers Continue reading from the furthest saved page, never from the first', () => {
    expect(resumePage(null, null, 20)).toBeNull();
    expect(resumePage(1, 1, 20)).toBeNull();
    expect(resumePage(5, null, 20)).toBe(5);
    expect(resumePage(5, 12, 20)).toBe(12);
    expect(resumePage(null, 40, 20)).toBeNull();
  });
});
