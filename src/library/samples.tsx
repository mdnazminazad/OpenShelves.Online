import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { assetUrl } from '../lib/apiOrigin';

export interface Track {
  id: string;
  label: string;
  url: string;
  book: string;
  cover: string | null;
}

interface Player {
  track: Track | null;
  playing: boolean;
  play: (t: Track) => void;
  toggle: () => void;
}
const Ctx = createContext<Player | null>(null);
export const useAudioSample = () => useContext(Ctx);

const clock = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
const RATES = [1, 1.25, 1.5, 2, 0.75];

/** Keeps one audio sample playing while the visitor moves between pages of the library, with a small player pinned to the bottom of the screen */
export function AudioSampleProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [track, setTrack] = useState<Track | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [failed, setFailed] = useState(false);

  const play = useCallback((t: Track) => {
    setFailed(false);
    setTrack((cur) => {
      if (cur?.id === t.id) {
        void audio.current?.play();
        return cur;
      }
      setTime(0);
      return t;
    });
  }, []);
  const toggle = useCallback(() => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => setFailed(true));
    else a.pause();
  }, []);

  // a new track starts as soon as it is chosen
  useEffect(() => {
    const a = audio.current;
    if (track && a) {
      a.playbackRate = rate;
      void a.play().catch(() => setFailed(true));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id]);

  const seek = (to: number) => {
    if (audio.current) audio.current.currentTime = Math.max(0, Math.min(duration || to, to));
  };

  return (
    <Ctx.Provider value={{ track, playing, play, toggle }}>
      {children}
      <audio
        ref={audio}
        src={track ? (assetUrl(track.url) ?? undefined) : undefined}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onError={() => setFailed(true)}
      />
      {track && (
        <div role="region" aria-label="Audio sample player" className="fixed inset-x-0 bottom-0 z-50 border-t border-[#1c4238]/15 bg-white/95 px-4 py-3 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] backdrop-blur-xl">
          <div className="mx-auto flex max-w-[60rem] flex-wrap items-center gap-x-4 gap-y-2">
            {track.cover && <img src={assetUrl(track.cover)!} alt="" className="h-11 w-8 rounded object-cover" />}
            <div className="min-w-0 flex-1 basis-40">
              <p className="truncate text-sm font-semibold">{track.label}</p>
              <p className="truncate text-xs text-[#6e6e73]">{failed ? 'This sample could not be played.' : track.book}</p>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" aria-label="Back 15 seconds" onClick={() => seek(time - 15)} className="cursor-pointer rounded-full px-2 py-1 text-xs hover:bg-[#f5f5f7]">
                −15
              </button>
              <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle} className="grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-[#1c4238] text-white hover:bg-[#12302a]">
                {playing ? '❚❚' : '▶'}
              </button>
              <button type="button" aria-label="Forward 15 seconds" onClick={() => seek(time + 15)} className="cursor-pointer rounded-full px-2 py-1 text-xs hover:bg-[#f5f5f7]">
                +15
              </button>
            </div>
            <div className="flex min-w-48 flex-1 basis-56 items-center gap-2 text-xs tabular-nums text-[#6e6e73]">
              <span>{clock(time)}</span>
              <input type="range" aria-label="Seek" min={0} max={Math.max(1, Math.floor(duration))} value={Math.floor(time)} onChange={(e) => seek(Number(e.target.value))} className="flex-1 accent-[#1c4238]" />
              <span>{clock(duration)}</span>
            </div>
            <button
              type="button"
              aria-label={`Speed ${rate}x. Change speed`}
              onClick={() => {
                const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length]!;
                setRate(next);
                if (audio.current) audio.current.playbackRate = next;
              }}
              className="cursor-pointer rounded-full border border-[#d2d2d7] px-3 py-1 text-xs"
            >
              {rate}×
            </button>
            <button
              type="button"
              aria-label="Close the player"
              onClick={() => {
                audio.current?.pause();
                setTrack(null);
                setPlaying(false);
              }}
              className="cursor-pointer rounded-full px-2 py-1 text-lg leading-none hover:bg-[#f5f5f7]"
            >
              ×
            </button>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

/** The sample chapter, open on the page: a full-screen reader with next / previous page and a jump-to-page box */
export function SampleReader({ url, label, onClose }: { url: string; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState(1);
  const [jump, setJump] = useState('1');
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const go = (n: number) => {
    const p = Math.max(1, n);
    setPage(p);
    setJump(String(p));
  };
  const src = `${assetUrl(url)!}#page=${page}&view=FitH&toolbar=1`;
  return (
    <dialog ref={ref} aria-label={`Sample: ${label}`} onClose={onClose} onCancel={onClose} className="m-0 h-dvh max-h-none w-screen max-w-none bg-[#1c1c1e] p-0 text-white backdrop:bg-black/70">
      <div className="flex h-full flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-white/10 px-4 py-3">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">{label}</p>
          <div className="flex items-center gap-1 text-sm">
            <button type="button" onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page" className="cursor-pointer rounded-full px-3 py-1.5 hover:bg-white/10 disabled:opacity-30">
              ‹ Prev
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                go(Number(jump) || 1);
              }}
              className="flex items-center gap-1"
            >
              <label htmlFor="sample-page" className="sr-only">
                Go to page
              </label>
              <input id="sample-page" inputMode="numeric" value={jump} onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))} className="w-14 rounded-lg bg-white/10 px-2 py-1 text-center" />
            </form>
            <button type="button" onClick={() => go(page + 1)} aria-label="Next page" className="cursor-pointer rounded-full px-3 py-1.5 hover:bg-white/10">
              Next ›
            </button>
          </div>
          <a href={assetUrl(url)!} target="_blank" rel="noopener noreferrer" className="rounded-full px-3 py-1.5 text-sm underline hover:bg-white/10">
            Open in a new tab
          </a>
          <button type="button" onClick={() => ref.current?.close()} className="cursor-pointer rounded-full bg-white px-4 py-1.5 text-sm font-medium text-[#1c1c1e]">
            Close
          </button>
        </div>
        <iframe key={page} title={label} src={src} className="min-h-0 flex-1 bg-white" />
      </div>
    </dialog>
  );
}
