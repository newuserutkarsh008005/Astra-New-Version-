import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import App from './App.jsx';
import RequireAuth from '../auth/RequireAuth.jsx';
import { PageLoader } from '../ui/Skeleton.jsx';

// The landing (/) stays eager and untouched; every app page is a separate chunk.
const AppShell = lazy(() => import('../shell/AppShell.jsx'));
const SignIn = lazy(() => import('../pages/SignIn.jsx'));
const AuthCallback = lazy(() => import('../pages/AuthCallback.jsx'));
const Home = lazy(() => import('../pages/Home.jsx'));
const NotFound = lazy(() => import('../pages/NotFound.jsx'));

export default function Router() {
  return (
    <Routes>
      <Route path="/" element={<App />} />
      <Route element={<Suspense fallback={<PageLoader />}><AppShell /></Suspense>}>
        <Route path="/sign-in" element={<Suspense fallback={<PageLoader />}><SignIn /></Suspense>} />
        <Route path="/auth/callback" element={<Suspense fallback={<PageLoader />}><AuthCallback /></Suspense>} />
        <Route element={<RequireAuth />}>
          <Route path="/home" element={<Suspense fallback={<PageLoader />}><Home /></Suspense>} />
        </Route>
        <Route path="*" element={<Suspense fallback={<PageLoader />}><NotFound /></Suspense>} />
      </Route>
    </Routes>
  );
}
