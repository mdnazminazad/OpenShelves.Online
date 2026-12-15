import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { ArrowRight, Check, CornerDownLeft, Plus, RotateCcw } from 'lucide-react';
import { HOME_BOOKS, homeGenres, homeState } from '../../api/books';
import type { Book } from '../../api/books';
import { catalogHandoff, curatorHandoff } from './coverHandoffs';
import { useSectionText } from '../../homepage/HomepageProvider';

interface CuratorPromptSectionProps {
  onSelectBook: (book: Book) => void;
  selectedBookIds: string[];
}

const DEMO_PRESETS = [
  {
    id: 'coastal',
    prompt: 'Moody coastal mystery & lyrical fiction',
    toolCall: 'openshelves / match_mood({ mood: "atmospheric", limit: 2 })',
    bookIds: ['book_2', 'book_4'],
  },
  {
    id: 'epic',
    prompt: 'Expansive fantasy & cosmic sci-fi worlds',
    toolCall: 'openshelves / match_genres({ genres: ["Fantasy", "Sci-Fi"] })',
    bookIds: ['book_1', 'book_3'],
  },
  {
    id: 'mind',
    prompt: 'Sharp nonfiction & deliberate focus',
    toolCall: 'openshelves / curate_editorial({ lane: "Non-fiction" })',
    bookIds: ['book_6', 'book_7'],
  },
];

/** for uploaded books: each prompt pairs two of the library's own categories and matches a book from each */
function livePresets() {
  const genres = homeGenres(6);
  const pairs: string[][] = [];
  for (let i = 0; i < genres.length; i += 2) pairs.push(genres.slice(i, i + 2));
  return pairs.slice(0, 3).map((pair, i) => {
    const picks: Book[] = [];
    for (const g of pair) {
      const b = HOME_BOOKS.find((x) => x.genre === g && !picks.includes(x));
      if (b) picks.push(b);
    }
    // one category on its own: fill the second match from the rest of the shelf
    for (const b of HOME_BOOKS) {
      if (picks.length >= 2) break;
      if (!picks.includes(b)) picks.push(b);
    }
    return {
      id: `genres-${i}`,
      prompt: `${pair.join(' & ')} worth staying up for`,
      toolCall: `openshelves / match_genres({ genres: [${pair.map((g) => JSON.stringify(g)).join(', ')}] })`,
      bookIds: picks.map((b) => b.id),
    };
  });
}

const PROMPT_PRESETS = homeState.demo ? DEMO_PRESETS : livePresets();
export const CuratorPromptSection: React.FC<CuratorPromptSectionProps> = ({
  onSelectBook,
  selectedBookIds,
}) => {
  const t = useSectionText('curator');
  const [activePresetIdx, setActivePresetIdx] = useState(0);
  const [dismissedToast, setDismissedToast] = useState(false);

  const preset = PROMPT_PRESETS[activePresetIdx];
  const matchedBooks = HOME_BOOKS.filter((b) => preset.bookIds.includes(b.id));

  // Matches that are on the Inspect stage above float down from it into these cards as the page
  // scrolls here (the Inspect section flies them), and scrolling on, every match floats on down into
  // its own card in the Catalog (the Catalog flies them). A card keeps its cover hidden while the cover
  // is still on its way here, or has left for the Catalog
  const flight = useSyncExternalStore(curatorHandoff.subscribe, curatorHandoff.get);
  const onward = useSyncExternalStore(catalogHandoff.subscribe, catalogHandoff.get);
  useEffect(() => {
    curatorHandoff.setIds(matchedBooks.map((b) => b.id));
  });
  useEffect(() => () => curatorHandoff.setIds([]), []);
  const coverAway = (id: string) =>
    (flight.on && !flight.landed && flight.pool.includes(id)) ||
    (onward.on && onward.started && onward.present.includes(id));

  const handleSelectPreset = (idx: number) => {
    setActivePresetIdx(idx);
    setDismissedToast(false);
  };

  return (
    <section
      id="curator"
      className="relative w-full bg-[#f5f5f7] py-24 lg:py-32 px-4 sm:px-8 lg:px-16 border-t border-[#1d1d1f]/10"
    >
      <div className="max-w-[90rem] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        {/* Left: Giant Headline, Tilted Floating Pills & Prompt Input Card */}
        <div className="lg:col-span-6 space-y-8">
          <div className="relative">
            <h2 className="premotio-h1 text-[#1d1d1f]">
              {t('titlePrefix')} <ArrowRight className="inline w-10 h-10 sm:w-14 sm:h-14" />{' '}
              {t('titleSuffix')}
            </h2>

            {/* Tilted Floating White Pill Badges (mirroring Premotio's MCP badges) */}
            <div className="flex flex-wrap items-center gap-3 mt-6">
              <span className="px-4 py-1.5 rounded-full bg-white border border-[#1d1d1f]/10 shadow-[0_6px_16px_rgba(0,0,0,0.06)] text-xs font-medium text-[#1d1d1f] -rotate-2">
                {t('pill1')}
              </span>
              <span className="px-4 py-1.5 rounded-full bg-white border border-[#1d1d1f]/10 shadow-[0_6px_16px_rgba(0,0,0,0.06)] text-xs font-medium text-[#1d1d1f] rotate-2">
                {t('pill2')}
              </span>
              <span className="px-4 py-1.5 rounded-full bg-white border border-[#1d1d1f]/10 shadow-[0_6px_16px_rgba(0,0,0,0.06)] text-xs font-medium text-[#1d1d1f] -rotate-1">
                {t('pill3')}
              </span>
            </div>
          </div>

          {/* Prompt Card */}
          <div className="rounded-[20px] bg-white border border-[#1d1d1f]/12 p-5 shadow-[0_14px_34px_rgba(29,29,31,0.06)] space-y-4">
            <div className="flex items-center justify-between text-xs border-b border-[#1d1d1f]/8 pb-3">
              <span className="font-semibold text-[#1d1d1f]">openshelves × Curator</span>
              <span className="inline-flex items-center gap-1.5 text-[#6e6e73] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-[#1d1d1f]" /> Connected
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-[12px] bg-[#f0f0f2] px-4 py-3">
              <span className="text-sm font-medium text-[#1d1d1f] truncate">{preset.prompt}</span>
              <span className="w-7 h-7 rounded-full bg-[#1d1d1f] text-white flex items-center justify-center shrink-0">
                <CornerDownLeft className="w-3.5 h-3.5" />
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {PROMPT_PRESETS.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectPreset(idx)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    idx === activePresetIdx
                      ? 'bg-[#1d1d1f] text-white'
                      : 'bg-[#f0f0f2] text-[#6e6e73] hover:text-[#1d1d1f]'
                  }`}
                >
                  {item.prompt}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Synchronized Dark #1d1d1f Canvas Preview + Undo Toast */}
        <div className="lg:col-span-6">
          <div className="relative rounded-[20px] bg-[#1d1d1f] text-[#f5f5f7] p-6 sm:p-8 min-h-[430px] flex flex-col justify-between border border-white/10 shadow-[0_24px_60px_rgba(29,29,31,0.18)]">
            <div className="flex items-center justify-between text-xs text-[#98989d] border-b border-white/10 pb-3 font-mono">
              <span className="truncate">{preset.toolCall}</span>
              <span className="shrink-0 ml-2 text-white">{matchedBooks.length} {matchedBooks.length === 1 ? 'match' : 'matches'}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-6">
              {matchedBooks.map((book) => {
                const isSelected = selectedBookIds.includes(book.id);
                return (
                  <div
                    key={book.id}
                    className="rounded-[14px] bg-white/8 border border-white/12 p-3.5 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <img
                        src={book.coverImage}
                        alt={book.title}
                        data-curator-cover={book.id}
                        className="w-16 h-22 object-cover rounded-[8px] shrink-0"
                        style={{ opacity: coverAway(book.id) ? 0 : 1 }}
                      />
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase tracking-wider text-[#98989d]">
                          {book.genre}
                        </span>
                        <h4 className="text-sm font-semibold text-white leading-snug mt-0.5">
                          {book.title}
                        </h4>
                        <p className="text-xs text-[#98989d] mt-0.5">{book.author}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectBook(book)}
                      className={`w-full h-9 rounded-full text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-white text-[#1d1d1f]'
                          : 'bg-white/12 text-white hover:bg-white hover:text-[#1d1d1f]'
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> Selected for box
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" /> Add to monthly box
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Bottom Floating Action Toast matching Premotio's MCP canvas toast */}
            {!dismissedToast ? (
              <div className="mx-auto inline-flex items-center gap-4 px-4 py-2 rounded-full bg-white text-[#1d1d1f] text-xs font-medium shadow-[0_8px_24px_rgba(0,0,0,0.28)]">
                <span>Curator updated your shortlist: 2 titles</span>
                <button
                  type="button"
                  onClick={() => {
                    setActivePresetIdx((prev) => (prev + 1) % PROMPT_PRESETS.length);
                    setDismissedToast(true);
                  }}
                  className="inline-flex items-center gap-1 text-[#6e6e73] hover:text-[#1d1d1f] font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Undo
                </button>
              </div>
            ) : (
              <div className="text-center text-xs text-[#98989d]">
                Switched back to previous curation preset
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

