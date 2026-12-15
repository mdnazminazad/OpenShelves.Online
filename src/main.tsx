import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// The admin area and the public library are their own bundles: visitors to the home page never download them.
const AdminApp = React.lazy(() => import('./admin/AdminApp'));
const LibraryApp = React.lazy(() => import('./library/LibraryApp'));
const ComicsApp = React.lazy(() => import('./comics/ComicsApp'));
const ReaderDemo = React.lazy(() => import('./components/reader/ReaderDemo'));
const path = window.location.pathname;
const isAdmin = path === '/admin' || path.startsWith('/admin/');
const isLibrary = path === '/library' || path.startsWith('/library/') || path.startsWith('/books/');
const isComics = path === '/comics' || path.startsWith('/comics/') || path === '/account/sign-in';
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
    ) : isLibrary ? (
      <Suspense fallback={loading}>
        <LibraryApp />
      </Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
