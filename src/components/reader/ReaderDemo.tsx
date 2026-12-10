import { useCallback, useState } from 'react';
import { ComicReader } from './ComicReader';
import { demoComic } from './readerDemoData';
import './ReaderDemo.css';

export default function ReaderDemo() {
  const [userId, setUserId] = useState('demo-reader');
  const [savedPage, setSavedPage] = useState<number | null>(null);
  const handleProgressChange = useCallback((progress: { pageIndex: number }) => setSavedPage(progress.pageIndex + 1), []);

  return (
    <main className="reader-demo">
      <div className="reader-demo__topline">
        <a className="reader-demo__back" href="/" aria-label="Back to OpenShelves">← OpenShelves</a>
        <span>COMPONENT PLAYGROUND</span>
      </div>
      <div className="reader-demo__intro">
        <p className="reader-demo__kicker">40-PAGE PERFORMANCE FIXTURE</p>
        <h1>Read it like a book.</h1>
        <p>Try a swipe, a drag, the arrow keys, a two-page spread, or zoom and pan. This fixture uses local vector pages, so it needs no external assets or WebGL.</p>
      </div>
      <label className="reader-demo__user">
        Progress key / user ID
        <input value={userId} onChange={(event) => { setUserId(event.target.value || 'anonymous'); setSavedPage(null); }} aria-label="Progress key or user ID" />
        <span>Change this to verify that reading positions are stored separately per user.</span>
      </label>
      <ComicReader
        key={`${demoComic.id}:${userId}`}
        comic={demoComic}
        userId={userId}
        layout="auto"
        direction="ltr"
        onProgressChange={handleProgressChange}
      />
      <footer className="reader-demo__footer">
        <span>40 pages · SVG art · responsive single/spread layout</span>
        <span>Saved position: {savedPage ?? 1} / 40</span>
      </footer>
    </main>
  );
}
