import '@fontsource-variable/archivo/wdth.css';
import './ui/base.css';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, Outlet, RouterProvider } from 'react-router-dom';
import { apiUrl } from './api';
import { BoardPage } from './board/BoardPage';
import { SessionProvider } from './session';
import { LinksPage } from './links/LinksPage';
import { LoggedOut } from './ui/LoggedOut';
import { Notices } from './ui/Notices';
import { PageProblem } from './ui/PageProblem';

// The editor is large, and most visits only play sounds.
const AddPage = lazy(() => import('./add/AddPage'));

const router = createBrowserRouter([
  {
    element: (
      <SessionProvider>
        <Suspense fallback={null}><Outlet /></Suspense>
        <Notices />
        <LoggedOut />
      </SessionProvider>
    ),
    errorElement: <PageProblem />,
    children: [
      { path: '/', element: <BoardPage /> },
      { path: '/add', element: <AddPage /> },
      { path: '/links', element: <LinksPage /> },
    ],
  },
  // Links from before 2027-01 have a token in the address. They work for 7 days, and the browser can play them itself.
  {
    path: '/Audio/:id',
    loader: ({ request }) => {
      const { pathname, search } = new URL(request.url);
      window.location.replace(apiUrl.replace(/\/$/, '') + pathname + search);
      return null;
    },
    element: null,
  },
  { path: '*', element: <Navigate to='/' replace /> },
]);

createRoot(document.getElementById('root')!).render(<StrictMode><RouterProvider router={router} /></StrictMode>);
