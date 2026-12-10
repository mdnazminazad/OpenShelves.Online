import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import './ComicReader.css';

export type ComicPage = {
  id: string;
  src: string;
  alt?: string;
};

export type ComicBook = {
  id: string;
  title: string;
  creator?: string;
  cover: string;
  backCover: string;
  pages: ComicPage[];
};

export type ReaderLayout = 'auto' | 'single' | 'spread';
export type ReadingDirection = 'ltr' | 'rtl';

export type ComicReaderProgress = {
  comicId: string;
  userId: string;
  /** Zero-based first page of the current view. */
  pageIndex: number;
  totalPages: number;
  isOpen: boolean;
  updatedAt: string;
};

export type ComicReaderProps = {
  comic: ComicBook;
  /** Supply a stable authenticated user ID to keep progress separate per account. */
  userId?: string;
  initialPage?: number;
  layout?: ReaderLayout;
  direction?: ReadingDirection;
  className?: string;
  onProgressChange?: (progress: ComicReaderProgress) => void;
};

type TurnKind = 'next' | 'previous' | 'front-cover' | 'back-cover';
type TurnPlan = {
  kind: TurnKind;
  targetIndex: number;
  frontIndex: number | null;
  backIndex: number | null;
  backCover?: 'front' | 'back';
  side?: 'left' | 'right';
};
type ActiveTurn = TurnPlan & { progress: number; dragging: boolean };
type PointerGesture = {
  pointerId: number;
  startX: number;
  startY: number;
  startPanX: number;
  startPanY: number;
  mode: 'turn' | 'pan';
};
type SavedProgress = { pageIndex: number; isOpen: boolean; atBackCover: boolean };

const FLIP_MS = 640;
const STORAGE_PREFIX = 'openshelves:comic-reader:v1';
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function storageKey(comicId: string, userId: string) {
  return `${STORAGE_PREFIX}:${encodeURIComponent(userId)}:${encodeURIComponent(comicId)}`;
}

function readSavedProgress(comicId: string, userId: string, fallbackPage: number, pageCount: number): SavedProgress {
  if (typeof window === 'undefined') return { pageIndex: fallbackPage, isOpen: false, atBackCover: false };
  try {
    const raw = window.localStorage.getItem(storageKey(comicId, userId));
    if (!raw) return { pageIndex: fallbackPage, isOpen: false, atBackCover: false };
    const saved = JSON.parse(raw) as Partial<SavedProgress>;
    return {
      pageIndex: clamp(Number.isFinite(saved.pageIndex) ? Number(saved.pageIndex) : fallbackPage, 0, Math.max(0, pageCount - 1)),
      isOpen: saved.isOpen === true,
      atBackCover: saved.atBackCover === true,
    };
  } catch {
    return { pageIndex: fallbackPage, isOpen: false, atBackCover: false };
  }
}

function PageFace({ page, coverSrc, coverAlt, blankLabel }: {
  page?: ComicPage;
  coverSrc?: string;
  coverAlt?: string;
  blankLabel: string;
}) {
  const src = page?.src ?? coverSrc;
  if (!src) return <div className="os-reader__blank-page" aria-label={blankLabel} />;
  return (
    <div className="os-reader__face">
      <img
        className="os-reader__page-image"
        src={src}
        alt={page?.alt ?? coverAlt ?? blankLabel}
        draggable={false}
        decoding="async"
      />
    </div>
  );
}

/**
 * Standalone, CSS-3D comic reader. It deliberately uses real <img> elements rather
 * than WebGL textures: page art stays sharp, there is no WebGL requirement, and
 * dropping images outside the four-page preload window releases their JS references.
 */
export function ComicReader({
  comic,
  userId = 'anonymous',
  initialPage = 0,
  layout: initialLayout = 'auto',
  direction: initialDirection = 'ltr',
  className = '',
  onProgressChange,
}: ComicReaderProps) {
  const pageCount = comic.pages.length;
  const fallbackPage = clamp(Math.floor(initialPage), 0, Math.max(0, pageCount - 1));
  const initialSaved = readSavedProgress(comic.id, userId, fallbackPage, pageCount);
  const [pageIndex, setPageIndex] = useState(initialSaved.pageIndex);
  const [isOpen, setIsOpen] = useState(initialSaved.isOpen);
  const [atBackCover, setAtBackCover] = useState(initialSaved.atBackCover);
  const [openingCover, setOpeningCover] = useState(false);
  const [layout, setLayout] = useState<ReaderLayout>(initialLayout);
  const [direction, setDirection] = useState<ReadingDirection>(initialDirection);
  const [isWide, setIsWide] = useState(false);
  const [isFlat, setIsFlat] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true);
  const [turn, setTurnState] = useState<ActiveTurn | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const stageRef = useRef<HTMLDivElement>(null);
  const turnRef = useRef<ActiveTurn | null>(null);
  const pointerRef = useRef<PointerGesture | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const coverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const imageCacheRef = useRef<Map<number, { src: string; image: HTMLImageElement }>>(new Map());
  const effectiveUserId = userId || 'anonymous';
  const spread = layout === 'spread' || (layout === 'auto' && isWide);

  const setTurn = (next: ActiveTurn | null) => {
    turnRef.current = next;
    setTurnState(next);
  };

  useEffect(() => {
    const saved = readSavedProgress(comic.id, effectiveUserId, fallbackPage, pageCount);
    setPageIndex(saved.pageIndex);
    setIsOpen(saved.isOpen);
    setAtBackCover(saved.atBackCover);
    setTurn(null);
    setOpeningCover(false);
  // Re-read only when the selected comic or user changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comic.id, effectiveUserId]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => setIsWide(stage.clientWidth >= 760);
    update();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    observer?.observe(stage);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return;
    const update = () => setIsFlat(media.matches);
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  // Keep exactly the current page, two pages ahead, and one behind in the explicit preload pool.
  useEffect(() => {
    const wanted = new Set<number>();
    for (const index of [pageIndex - 1, pageIndex, pageIndex + 1, pageIndex + 2]) {
      if (index >= 0 && index < pageCount) wanted.add(index);
    }
    const cache = imageCacheRef.current;
    for (const [index, entry] of cache) {
      const desiredSrc = comic.pages[index]?.src;
      if (!wanted.has(index) || entry.src !== desiredSrc) {
        const { image } = entry;
        image.onload = null;
        image.onerror = null;
        image.src = '';
        cache.delete(index);
      }
    }
    for (const index of wanted) {
      if (cache.has(index)) continue;
      const image = new Image();
      image.decoding = 'async';
      image.src = comic.pages[index].src;
      cache.set(index, { src: comic.pages[index].src, image });
    }
  }, [comic.pages, pageCount, pageIndex]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (coverTimerRef.current) clearTimeout(coverTimerRef.current);
    for (const { image } of imageCacheRef.current.values()) {
      image.onload = null;
      image.onerror = null;
      image.src = '';
    }
    imageCacheRef.current.clear();
  }, []);

  useEffect(() => {
    const progress: ComicReaderProgress = {
      comicId: comic.id,
      userId: effectiveUserId,
      pageIndex,
      totalPages: pageCount,
      isOpen,
      updatedAt: new Date().toISOString(),
    };
    try {
      window.localStorage.setItem(storageKey(comic.id, effectiveUserId), JSON.stringify({ pageIndex, isOpen, atBackCover }));
    } catch {
      // Private browsing or a storage quota must not prevent reading.
    }
    onProgressChange?.(progress);
  }, [atBackCover, comic.id, effectiveUserId, isOpen, onProgressChange, pageCount, pageIndex]);

  const pageAt = (index: number | null | undefined) => (index == null || index < 0 || index >= pageCount ? undefined : comic.pages[index]);
  const leftIndex = spread ? (direction === 'rtl' ? pageIndex + 1 : pageIndex) : null;
  const rightIndex = spread ? (direction === 'rtl' ? pageIndex : pageIndex + 1) : pageIndex;
  const visiblePageCount = useMemo(() => Math.min(pageCount, spread ? pageIndex + 2 : pageIndex + 1), [pageCount, pageIndex, spread]);
  const progressPercent = pageCount === 0 || !isOpen ? 0 : (visiblePageCount / pageCount) * 100;

  const clearTimers = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  const makePlan = (kind: 'next' | 'previous'): TurnPlan | null => {
    if (pageCount === 0) return null;
    const stride = spread ? 2 : 1;
    if (kind === 'next') {
      if (pageIndex + stride >= pageCount) {
        const loneFinalLeftPage = spread && direction === 'ltr' && pageIndex === pageCount - 1;
        const side = loneFinalLeftPage ? 'left' : 'right';
        const frontIndex = spread ? (direction === 'rtl' || loneFinalLeftPage ? pageIndex : Math.min(pageIndex + 1, pageCount - 1)) : pageIndex;
        return { kind: 'back-cover', targetIndex: pageIndex, frontIndex, backIndex: null, backCover: 'back', side };
      }
      const targetIndex = pageIndex + stride;
      const frontIndex = spread ? (direction === 'rtl' ? pageIndex : pageIndex + 1) : pageIndex;
      const backIndex = spread ? (direction === 'rtl' ? pageIndex + 1 : pageIndex + 2) : targetIndex;
      return { kind, targetIndex, frontIndex, backIndex, side: 'right' };
    }
    if (pageIndex === 0) {
      const side = spread && direction === 'rtl' ? 'right' : 'left';
      return { kind: 'front-cover', targetIndex: 0, frontIndex: spread ? (direction === 'rtl' ? pageIndex : pageIndex) : pageIndex, backIndex: null, backCover: 'front', side };
    }
    const targetIndex = Math.max(0, pageIndex - stride);
    const frontIndex = pageIndex;
    const backIndex = spread ? targetIndex + 1 : targetIndex;
    const side = spread && direction === 'rtl' ? 'right' : 'left';
    return { kind, targetIndex, frontIndex, backIndex, side };
  };

  const finishPlan = (plan: TurnPlan) => {
    clearTimers();
    setTurn(null);
    if (plan.kind === 'back-cover') {
      setPageIndex(plan.targetIndex);
      setAtBackCover(true);
      setIsOpen(false);
    } else if (plan.kind === 'front-cover') {
      setPageIndex(0);
      setAtBackCover(false);
      setIsOpen(false);
    } else {
      setPageIndex(plan.targetIndex);
      setIsOpen(true);
      setAtBackCover(false);
    }
  };

  const animatePlan = (plan: TurnPlan) => {
    if (isFlat) {
      finishPlan(plan);
      return;
    }
    clearTimers();
    setTurn({ ...plan, progress: 0, dragging: false });
    requestAnimationFrame(() => {
      const current = turnRef.current;
      if (current) setTurn({ ...current, progress: 1 });
    });
    timerRef.current = setTimeout(() => finishPlan(plan), FLIP_MS + 90);
  };

  const openCover = () => {
    if (openingCover || isOpen || pageCount === 0) return;
    if (isFlat) {
      setIsOpen(true);
      setAtBackCover(false);
      return;
    }
    setAtBackCover(false);
    setOpeningCover(true);
    if (coverTimerRef.current) clearTimeout(coverTimerRef.current);
    coverTimerRef.current = setTimeout(() => {
      setOpeningCover(false);
      setIsOpen(true);
    }, FLIP_MS + 30);
  };

  const nextPage = () => {
    if (!isOpen) {
      openCover();
      return;
    }
    const plan = makePlan('next');
    if (plan) animatePlan(plan);
  };

  const previousPage = () => {
    if (!isOpen) {
      if (atBackCover) {
        setAtBackCover(false);
        openCover();
      }
      return;
    }
    const plan = makePlan('previous');
    if (plan) animatePlan(plan);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      (direction === 'rtl' ? previousPage : nextPage)();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      (direction === 'rtl' ? nextPage : previousPage)();
    } else if (event.key === 'PageDown') {
      event.preventDefault();
      nextPage();
    } else if (event.key === 'PageUp') {
      event.preventDefault();
      previousPage();
    } else if (event.key === 'Home') {
      event.preventDefault();
      if (isOpen && pageIndex > 0) animatePlan({ kind: 'previous', targetIndex: 0, frontIndex: pageIndex, backIndex: 0 });
    } else if (event.key === 'End') {
      event.preventDefault();
      if (pageCount > 0 && isOpen) animatePlan({ kind: 'next', targetIndex: Math.max(0, pageCount - (spread ? 2 : 1)), frontIndex: rightIndex ?? pageIndex, backIndex: pageCount - 1 });
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || turnRef.current || openingCover || (event.target as HTMLElement).closest('button, input, a, select, textarea')) return;
    const mode = zoom > 1 ? 'pan' : 'turn';
    pointerRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      mode,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = pointerRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (gesture.mode === 'pan') {
      const stage = stageRef.current;
      const maxX = stage ? (stage.clientWidth * (zoom - 1)) / 2 : 180;
      const maxY = stage ? (stage.clientHeight * (zoom - 1)) / 2 : 180;
      setPan({ x: clamp(gesture.startPanX + dx, -maxX, maxX), y: clamp(gesture.startPanY + dy, -maxY, maxY) });
      return;
    }
    if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    const forwardSign = direction === 'rtl' ? 1 : -1;
    const kind = dx * forwardSign > 0 ? 'next' : 'previous';
    const plan = makePlan(kind);
    if (!plan) return;
    const width = stageRef.current?.clientWidth || 600;
    const progress = clamp(Math.abs(dx) / width, 0.03, 0.94);
    setTurn({ ...plan, progress, dragging: true });
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = pointerRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    pointerRef.current = null;
    const active = turnRef.current;
    if (!active?.dragging) return;
    if (isFlat) {
      finishPlan(active);
      return;
    }
    clearTimers();
    if (active.progress >= 0.22) {
      setTurn({ ...active, progress: 1, dragging: false });
      timerRef.current = setTimeout(() => finishPlan(active), FLIP_MS + 90);
    } else {
      setTurn({ ...active, progress: 0, dragging: false });
      timerRef.current = setTimeout(() => setTurn(null), 360);
    }
  };

  const onPointerCancel = () => {
    pointerRef.current = null;
    const active = turnRef.current;
    if (active?.dragging) {
      setTurn({ ...active, progress: 0, dragging: false });
      clearTimers();
      timerRef.current = setTimeout(() => setTurn(null), 360);
    }
  };

  const changeZoom = (value: number) => {
    const next = clamp(value, 1, 3);
    setZoom(next);
    if (next === 1) setPan({ x: 0, y: 0 });
  };

  const layoutLabel = layout === 'auto' ? 'Auto' : layout === 'spread' ? 'Two-page spread' : 'Single page';
  const pageLabel = pageCount === 0 ? 'No pages' : !isOpen ? (atBackCover ? 'Back cover' : 'Cover') : `Pages ${pageIndex + 1}${spread && pageIndex + 1 < pageCount ? `–${Math.min(pageCount, pageIndex + 2)}` : ''} of ${pageCount}`;
  const coverAngle = direction === 'rtl' ? '170deg' : '-170deg';
  const turnSide = turn?.side ?? (turn?.kind === 'previous' || turn?.kind === 'front-cover' ? (direction === 'rtl' && spread ? 'right' : 'left') : 'right');
  const isForwardTurn = turn?.kind === 'next' || (turn?.kind === 'back-cover' && turnSide === 'right');
  const turnSign = isForwardTurn
    ? (direction === 'rtl' ? 1 : -1)
    : (direction === 'rtl' ? -1 : 1);
  const turnOrigin = isForwardTurn
    ? (direction === 'rtl' ? 'right center' : 'left center')
    : (direction === 'rtl' ? 'left center' : 'right center');
  const turnStyle: CSSProperties | undefined = turn ? {
    '--os-reader-turn-angle': `${turnSign * 180 * turn.progress}deg`,
    '--os-reader-turn-origin': turnOrigin,
    '--os-reader-turn-transition': turn.dragging ? 'none' : `transform ${FLIP_MS}ms cubic-bezier(.22,.66,.28,1)`,
  } as CSSProperties : undefined;
  const zoomStyle: CSSProperties = { transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` };
  const previousDisabled = !isOpen && !atBackCover;
  const nextDisabled = !isOpen && !atBackCover && pageCount === 0;

  return (
    <section className={`os-reader ${className}`} aria-label={`${comic.title} comic reader`} onKeyDown={handleKeyDown}>
      <header className="os-reader__header">
        <div className="os-reader__title-group">
          <p className="os-reader__eyebrow">OPEN SHELVES · COMIC READER</p>
          <h2 className="os-reader__title">{comic.title}</h2>
          {comic.creator && <p className="os-reader__creator">{comic.creator}</p>}
        </div>
        <div className="os-reader__display-controls" aria-label="Reader display settings">
          <button type="button" className="os-reader__quiet-button" onClick={() => setLayout(layout === 'auto' ? 'single' : layout === 'single' ? 'spread' : 'auto')} aria-label={`Layout: ${layoutLabel}. Change layout`}>
            <span aria-hidden="true">▤</span> {layoutLabel}
          </button>
          <button type="button" className="os-reader__quiet-button" onClick={() => setDirection((current) => current === 'ltr' ? 'rtl' : 'ltr')} aria-pressed={direction === 'rtl'} aria-label={`Reading direction: ${direction === 'rtl' ? 'right to left' : 'left to right'}. Toggle direction`}>
            <span aria-hidden="true">⇄</span> {direction.toUpperCase()}
          </button>
          <button type="button" className="os-reader__quiet-button" onClick={() => setIsFlat((current) => !current)} aria-pressed={isFlat} aria-label={isFlat ? 'Enable page-turn motion' : 'Use reduced-motion flat mode'}>
            <span aria-hidden="true">{isFlat ? '▱' : '◩'}</span> {isFlat ? 'Flat mode' : '3D pages'}
          </button>
        </div>
      </header>

      <div className={`os-reader__stage ${spread ? 'is-spread' : 'is-single'} ${isFlat ? 'is-flat' : ''} ${direction === 'rtl' ? 'is-rtl' : ''} ${isOpen ? 'is-open' : 'is-closed'}`}
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        style={{ touchAction: zoom > 1 ? 'none' : 'pan-y' }}
        role="region"
        tabIndex={0}
        aria-label="Comic pages. Drag horizontally to turn a page, or use the controls below."
      >
        <div className="os-reader__zoom-layer" style={zoomStyle}>
          <div className="os-reader__book" aria-live="off">
            <div className="os-reader__stack" aria-hidden="true" />
            {isOpen && (
              <div className={`os-reader__pages ${spread ? 'is-spread' : 'is-single'}`}>
                {spread ? (
                  <>
                    <div className="os-reader__page os-reader__page--left"><PageFace page={pageAt(leftIndex)} blankLabel="Blank page" /></div>
                    <div className="os-reader__page os-reader__page--right"><PageFace page={pageAt(rightIndex)} blankLabel="Blank page" /></div>
                  </>
                ) : (
                  <div className="os-reader__page os-reader__page--solo"><PageFace page={pageAt(pageIndex)} blankLabel="Blank page" /></div>
                )}
                {turn && (
                  <div className={`os-reader__turn-sheet ${spread ? `is-spread is-${turnSide}` : 'is-single'} ${turn.dragging ? 'is-dragging' : ''}`} style={turnStyle} aria-hidden="true">
                    <div className="os-reader__turn-face os-reader__turn-front"><PageFace page={pageAt(turn.frontIndex)} blankLabel="Page" /></div>
                    <div className="os-reader__turn-face os-reader__turn-back">
                      <PageFace page={turn.backIndex == null ? undefined : pageAt(turn.backIndex)} coverSrc={turn.backCover === 'front' ? comic.cover : turn.backCover === 'back' ? comic.backCover : undefined} coverAlt={turn.backCover === 'front' ? `${comic.title} front cover` : `${comic.title} back cover`} blankLabel="Page" />
                    </div>
                    <div className="os-reader__curl-shadow" />
                  </div>
                )}
              </div>
            )}
            {!isOpen && !openingCover && (
              <div className={`os-reader__closed-cover ${atBackCover ? 'is-back-cover' : ''}`}>
                <img className="os-reader__page-image" src={atBackCover ? comic.backCover : comic.cover} alt={atBackCover ? `${comic.title} back cover` : `${comic.title} front cover`} draggable={false} decoding="async" />
              </div>
            )}
            {(openingCover || (!isOpen && !openingCover)) && !atBackCover && (
              <button
                type="button"
                className={`os-reader__cover-flap ${openingCover ? 'is-opening' : ''}`}
                style={{ '--os-reader-cover-angle': coverAngle } as CSSProperties}
                onClick={openCover}
                aria-label={`Open ${comic.title}`}
                tabIndex={openingCover ? -1 : 0}
              >
                <img className="os-reader__page-image" src={comic.cover} alt="" draggable={false} decoding="async" />
                <span className="os-reader__cover-hint">Open comic <span aria-hidden="true">→</span></span>
              </button>
            )}
          </div>
        </div>
        <span className="os-reader__gesture-hint" aria-hidden="true">{zoom > 1 ? 'Drag to pan' : 'Drag or swipe to turn'}</span>
      </div>

      <div className="os-reader__toolbar">
        <div className="os-reader__navigation" aria-label="Page navigation">
          <button type="button" className="os-reader__nav-button" onClick={previousPage} disabled={previousDisabled} aria-label={atBackCover ? 'Reopen comic at last page' : 'Previous page'}>
            <span aria-hidden="true">{direction === 'rtl' ? '›' : '‹'}</span><span className="os-reader__button-text">{atBackCover ? 'Reopen' : 'Previous'}</span>
          </button>
          {!isOpen && !atBackCover && <button type="button" className="os-reader__primary-button" onClick={openCover} disabled={pageCount === 0}>Open comic</button>}
          <button type="button" className="os-reader__nav-button" onClick={nextPage} disabled={nextDisabled} aria-label={isOpen && pageIndex >= pageCount - (spread ? 2 : 1) ? 'Turn to back cover' : 'Next page'}>
            <span className="os-reader__button-text">{isOpen && pageIndex >= pageCount - (spread ? 2 : 1) ? 'Finish' : 'Next'}</span><span aria-hidden="true">{direction === 'rtl' ? '‹' : '›'}</span>
          </button>
        </div>
        <div className="os-reader__progress-wrap">
          <div className="os-reader__progress-copy"><span aria-live="polite">{pageLabel}</span><span>{Math.round(progressPercent)}%</span></div>
          <div className="os-reader__progress-track" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={pageCount} aria-valuenow={isOpen ? visiblePageCount : 0} aria-valuetext={pageLabel}>
            <span className="os-reader__progress-value" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>
        <div className="os-reader__zoom-controls" aria-label="Zoom controls">
          <button type="button" className="os-reader__icon-button" onClick={() => changeZoom(zoom - 0.25)} disabled={zoom <= 1} aria-label="Zoom out">−</button>
          <output className="os-reader__zoom-readout" aria-live="polite">{Math.round(zoom * 100)}%</output>
          <button type="button" className="os-reader__icon-button" onClick={() => changeZoom(zoom + 0.25)} disabled={zoom >= 3} aria-label="Zoom in">+</button>
          <button type="button" className="os-reader__reset-button" onClick={() => changeZoom(1)} disabled={zoom === 1} aria-label="Reset zoom and pan">Reset</button>
        </div>
      </div>
      <p className="os-reader__keyboard-hint">Keyboard: ← / → turn pages · Page Up / Page Down navigate · Home / End jump to comic edges</p>
    </section>
  );
}

export default ComicReader;
