import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiFail, loadAccount, useReader } from '../lib/readerAccount';
import { Link, navigate } from '../lib/router';
import { deleteReview, fetchReviews, notifyMe, reportReview, saveReview, suggest, type ReviewData, type ReviewKind, type SuggestGroup } from '../lib/engageApi';

const msg = (err: unknown, fallback: string) => (err instanceof ApiFail || err instanceof Error ? err.message : fallback);

/** A search box that offers matching books, authors, series, categories and tags as you type */
export function SuggestBox({ id, scope, value, onChange, placeholder, label }: { id: string; scope: 'books' | 'comics'; value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  const [groups, setGroups] = useState<SuggestGroup[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrap = useRef<HTMLDivElement>(null);
  const listId = useId();
  const flat = groups.flatMap((g) => g.items);

  useEffect(() => {
    const term = value.trim();
    if (term.length < 2) {
      setGroups([]);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      suggest(term, scope)
        .then((r) => live && (setGroups(r.groups), setActive(-1)))
        .catch(() => live && setGroups([]));
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [value, scope]);

  useEffect(() => {
    const close = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const show = open && flat.length > 0;
  return (
    <div ref={wrap} className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type="search"
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={show && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={value}
        onChange={(e) => (onChange(e.target.value), setOpen(true))}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && flat.length) (e.preventDefault(), setOpen(true), setActive((a) => (a + 1) % flat.length));
          else if (e.key === 'ArrowUp' && flat.length) (e.preventDefault(), setActive((a) => (a <= 0 ? flat.length - 1 : a - 1)));
          else if (e.key === 'Escape') setOpen(false);
          else if (e.key === 'Enter' && show && active >= 0) {
            e.preventDefault();
            setOpen(false);
            navigate(flat[active]!.href);
          }
        }}
        placeholder={placeholder}
        className="w-full rounded-full border border-[#d2d2d7] bg-white px-5 py-3 text-[15px] focus-visible:outline-2 focus-visible:outline-[#0a58ca]"
      />
      {show && (
        <div id={listId} role="listbox" aria-label="Suggestions" className="absolute left-0 right-0 top-full z-40 mt-2 max-h-96 overflow-y-auto rounded-2xl border border-[#d2d2d7] bg-white p-2 shadow-xl">
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label}>
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-[#6e6e73]">{g.label}</p>
              {g.items.map((it) => {
                const i = flat.indexOf(it);
                return (
                  <Link key={it.href + it.text} id={`${listId}-${i}`} role="option" aria-selected={i === active} to={it.href} onClick={() => setOpen(false)} className={`flex items-baseline justify-between gap-3 rounded-xl px-3 py-2 text-[15px] ${i === active ? 'bg-[#e9efe9]' : 'hover:bg-[#f5f5f7]'}`}>
                    <span className="truncate">{it.text}</span>
                    {it.hint && <span className="shrink-0 text-xs text-[#6e6e73]">{it.hint}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Stars({ value, size = 18 }: { value: number; size?: number }) {
  return (
    <span role="img" aria-label={`${value} out of 5 stars`} className="inline-flex" style={{ fontSize: size, lineHeight: 1 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} aria-hidden="true" className={n <= Math.round(value) ? 'text-[#c48a00]' : 'text-[#d2d2d7]'}>
          ★
        </span>
      ))}
    </span>
  );
}

/** Ratings and written reviews for a book or a comic; signed-in readers can add one, anyone can read them */
export function ReviewsSection({ kind, slug, noun }: { kind: ReviewKind; slug: string; noun: string }) {
  const { user } = useReader();
  const [data, setData] = useState<ReviewData | null>(null);
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const load = () =>
    fetchReviews(kind, slug)
      .then((d) => {
        setData(d);
        if (d.mine) (setRating(d.mine.rating), setTitle(d.mine.title ?? ''), setBody(d.mine.body ?? ''));
      })
      .catch(() => setData(null));
  useEffect(() => {
    void loadAccount().catch(() => undefined);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, slug, user?.id]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!rating) return setNote('Choose a star rating first.');
    setBusy(true);
    setNote('');
    try {
      await saveReview(kind, slug, { rating, title: title.trim() || null, body: body.trim() || null });
      setEditing(false);
      setNote('Thank you: your review is saved.');
      await load();
    } catch (err) {
      setNote(msg(err, 'Could not save your review.'));
    } finally {
      setBusy(false);
    }
  }

  const s = data?.summary;
  const showForm = user && (!data?.mine || editing);
  return (
    <section aria-labelledby={`reviews-${kind}`} className="mt-12">
      <h2 id={`reviews-${kind}`} className="text-xl font-semibold tracking-tight">
        Ratings and reviews
      </h2>
      {s && s.count > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <span className="text-4xl font-semibold tabular-nums">{s.average?.toFixed(1)}</span>
          <div>
            <Stars value={s.average ?? 0} size={22} />
            <p className="text-sm text-[#6e6e73]">
              {s.count} {s.count === 1 ? 'rating' : 'ratings'}
            </p>
          </div>
          <ul className="min-w-48 flex-1 space-y-1 text-xs text-[#6e6e73]" aria-label="How the ratings are spread">
            {[5, 4, 3, 2, 1].map((n) => (
              <li key={n} className="flex items-center gap-2">
                <span className="w-3">{n}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#e5e5ea]">
                  <span className="block h-full bg-[#c48a00]" style={{ width: `${(s.distribution[n - 1]! / s.count) * 100}%` }} />
                </span>
                <span className="w-6 text-right tabular-nums">{s.distribution[n - 1]}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-2 text-[#6e6e73]">No ratings yet. Be the first to rate this {noun}.</p>
      )}

      {!user && (
        <p className="mt-5 text-[15px]">
          <Link to={`/shelf?next=${encodeURIComponent(window.location.pathname)}`} className="font-medium underline">
            Sign in
          </Link>{' '}
          to rate and review this {noun}.
        </p>
      )}
      {data?.mine && !editing && user && (
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 text-[15px]">
          <span>Your rating:</span>
          <Stars value={data.mine.rating} />
          {data.mine.status === 'hidden' && <span className="rounded-full bg-[#fdf0d0] px-2.5 py-0.5 text-xs text-[#7a4a00]">Hidden by a moderator</span>}
          <button type="button" onClick={() => setEditing(true)} className="cursor-pointer underline">
            Edit
          </button>
          <button
            type="button"
            onClick={async () => {
              await deleteReview(kind, slug).catch(() => undefined);
              setRating(0);
              setTitle('');
              setBody('');
              await load();
            }}
            className="cursor-pointer text-[#8c1d18] underline"
          >
            Delete
          </button>
        </div>
      )}
      {showForm && (
        <form onSubmit={submit} className="mt-5 space-y-3 rounded-2xl bg-white p-5">
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Your rating</legend>
            <div className="flex gap-1" role="radiogroup" aria-label="Star rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n === 1 ? '' : 's'}`} onClick={() => setRating(n)} className={`cursor-pointer text-3xl leading-none ${n <= rating ? 'text-[#c48a00]' : 'text-[#d2d2d7] hover:text-[#c48a00]/60'}`}>
                  ★
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor={`rv-title-${kind}`} className="text-sm font-medium">
              Headline <span className="font-normal text-[#6e6e73]">(optional)</span>
            </label>
            <input id={`rv-title-${kind}`} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d2d2d7] px-4 py-2.5 text-[15px]" />
          </div>
          <div>
            <label htmlFor={`rv-body-${kind}`} className="text-sm font-medium">
              Your review <span className="font-normal text-[#6e6e73]">(optional)</span>
            </label>
            <textarea id={`rv-body-${kind}`} value={body} maxLength={4000} rows={4} onChange={(e) => setBody(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d2d2d7] px-4 py-2.5 text-[15px]" />
          </div>
          <div className="flex items-center gap-3">
            <button disabled={busy} className="cursor-pointer rounded-full bg-[#1c4238] px-6 py-2.5 text-[15px] font-medium text-white hover:bg-[#12302a] disabled:opacity-50">
              {busy ? 'Saving…' : data?.mine ? 'Save changes' : 'Post review'}
            </button>
            {editing && (
              <button type="button" onClick={() => setEditing(false)} className="cursor-pointer text-sm underline">
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
      {note && (
        <p role="status" className="mt-3 text-sm">
          {note}
        </p>
      )}

      {data && data.items.length > 0 && (
        <ul className="mt-6 space-y-4">
          {data.items.map((r) => (
            <li key={r.id} className="rounded-2xl bg-white p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Stars value={r.rating} />
                {r.title && <h3 className="font-semibold">{r.title}</h3>}
              </div>
              {r.body && <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-[#2c2c2e]">{r.body}</p>}
              <p className="mt-2 text-xs text-[#6e6e73]">
                {r.by} · {new Date(r.createdAt).toLocaleDateString()}
                {user && !r.mine && (
                  <button type="button" className="ml-3 cursor-pointer underline" onClick={() => void reportReview(r.id).then(() => setNote('Thanks: a moderator will take a look.')).catch((e) => setNote(msg(e, 'Could not send the report.')))}>
                    Report
                  </button>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "Notify me": for a book that is coming soon, a comic series (next issue), or the newsletter */
export function NotifyForm({ target, heading, blurb, button = 'Notify me' }: { target: { bookSlug?: string; seriesSlug?: string; newsletter?: boolean }; heading?: string; blurb?: string; button?: string }) {
  const { user } = useReader();
  const [email, setEmail] = useState('');
  const [trap, setTrap] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState('');
  const id = useId();
  useEffect(() => {
    if (user && !email) setEmail(user.email);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setState('busy');
    setError('');
    try {
      await notifyMe({ email: email.trim(), ...target, website: trap });
      setState('done');
    } catch (err) {
      setError(msg(err, 'Could not sign you up. Try again.'));
      setState('idle');
    }
  }

  if (state === 'done') {
    return (
      <p role="status" className="rounded-2xl bg-[#dff3e4] px-5 py-4 text-[15px] text-[#14532d]">
        You are on the list. We sent a confirmation to {email}.
      </p>
    );
  }
  return (
    <form onSubmit={submit} className="rounded-2xl bg-white p-5" aria-labelledby={`${id}-h`}>
      {heading && (
        <h2 id={`${id}-h`} className="text-base font-semibold">
          {heading}
        </h2>
      )}
      {blurb && <p className="mt-1 text-sm text-[#6e6e73]">{blurb}</p>}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label htmlFor={`${id}-e`} className="sr-only">
          Your email address
        </label>
        <input id={`${id}-e`} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="min-w-0 flex-1 rounded-full border border-[#d2d2d7] px-5 py-2.5 text-[15px]" />
        {/* a trap for bots: people never see or fill this */}
        <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={trap} onChange={(e) => setTrap(e.target.value)} className="absolute -left-[9999px] h-0 w-0 opacity-0" name="website" />
        <button disabled={state === 'busy'} className="cursor-pointer rounded-full bg-[#1c4238] px-6 py-2.5 text-[15px] font-medium text-white hover:bg-[#12302a] disabled:opacity-50">
          {state === 'busy' ? 'Signing up…' : button}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-[#8c1d18]">
          {error}
        </p>
      )}
    </form>
  );
}
