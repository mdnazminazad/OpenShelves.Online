import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { loadHomeLibrary } from './visuals/homeLibrary';
import { setHomeBooks } from './api/books';

// The admin area, the library, the comics and the home page (with its 3D scenes) are separate bundles: a visitor who lands on a book
// or a comic never downloads the home page's 3D code, and the home page never downloads the admin.
// The home page's sections read the book list when their code loads, so the uploaded books are fetched first (at most 1.5 s;
// with none, or no answer, the demo shelf stays).
const App = React.lazy(async () => {
  const library = await loadHomeLibrary().catch(() => null);
  setHomeBooks(library?.books ?? []);
  return import('./App.tsx');
});
const AdminApp = React.lazy(() => import('./admin/AdminApp'));
const LibraryApp = React.lazy(() => import('./library/LibraryApp'));
const ComicsApp = React.lazy(() => import('./comics/ComicsApp'));
const ShelfApp = React.lazy(() => import('./shelf/ShelfApp'));
const ReaderDemo = React.lazy(() => import('./components/reader/ReaderDemo'));
const path = window.location.pathname;
const isAdmin = path === '/admin' || path.startsWith('/admin/');
const isLibrary = path === '/library' || path.startsWith('/library/') || path.startsWith('/books/') || path === '/collections' || path.startsWith('/collections/');
const isComics = path === '/comics' || path.startsWith('/comics/') || path === '/account/sign-in';
const isShelf = path === '/shelf' || path.startsWith('/shelf/') || path === '/account';
const isReaderDemo = path === '/reader-demo' || path.startsWith('/reader-demo/');

const loading = (
  <div role="status" className="grid min-h-screen place-items-center bg-[#f5f5f7] text-sm text-[#6e6e73]">
    Loading…
  </div>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isReaderDemo ? (
      <Suspense fallback={loading}>
        <ReaderDemo />
      </Suspense>
    ) : isAdmin ? (
      <Suspense fallback={loading}>
        <AdminApp />
      </Suspense>
    ) : isComics ? (
      <Suspense fallback={loading}>
        <ComicsApp />
      </Suspense>
    ) : isShelf ? (
      <Suspense fallback={loading}>
        <ShelfApp />
      </Suspense>
    ) : isLibrary ? (
      <Suspense fallback={loading}>
        <LibraryApp />
      </Suspense>
    ) : (
      <Suspense fallback={null}>
        <App />
      </Suspense>
    )}
  </React.StrictMode>,
);
