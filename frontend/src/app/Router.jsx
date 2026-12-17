import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import Landing from './Landing.jsx';
import RequireRole from '../auth/RequireRole.jsx';
import { PageLoader } from '../ui/Skeleton.jsx';

// The landing (/) stays eager and untouched; every app page is a separate chunk.
const AppShell = lazy(() => import('../shell/AppShell.jsx'));
const SignIn = lazy(() => import('../pages/SignIn.jsx'));
const AuthCallback = lazy(() => import('../pages/AuthCallback.jsx'));
const Home = lazy(() => import('../pages/Home.jsx'));
const Astrologer = lazy(() => import('../pages/Astrologer.jsx'));
const Charts = lazy(() => import('../pages/Charts.jsx'));
const ChartDetail = lazy(() => import('../pages/ChartDetail.jsx'));
const Book = lazy(() => import('../pages/Book.jsx'));
const Notifications = lazy(() => import('../pages/Notifications.jsx'));
const Journey = lazy(() => import('../pages/Journey.jsx'));
const Sessions = lazy(() => import('../pages/Sessions.jsx'));
const SessionDetail = lazy(() => import('../pages/SessionDetail.jsx'));
const Studio = lazy(() => import('../pages/Studio.jsx'));
const CalendarCallback = lazy(() => import('../pages/CalendarCallback.jsx'));
const Admin = lazy(() => import('../pages/Admin.jsx'));
const AdminBookings = lazy(() => import('../pages/admin/AdminBookings.jsx'));
const AdminUsers = lazy(() => import('../pages/admin/AdminUsers.jsx'));
const AdminReviews = lazy(() => import('../pages/admin/AdminReviews.jsx'));
const AdminSettings = lazy(() => import('../pages/admin/AdminSettings.jsx'));
const StudioAvailability = lazy(() => import('../pages/studio/StudioAvailability.jsx'));
const StudioProfile = lazy(() => import('../pages/studio/StudioProfile.jsx'));
const StudioServices = lazy(() => import('../pages/studio/StudioServices.jsx'));
const Account = lazy(() => import('../pages/Account.jsx'));
const NotFound = lazy(() => import('../pages/NotFound.jsx'));

export default function Router() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route element={<Suspense fallback={<PageLoader />}><AppShell /></Suspense>}>
        <Route path="/sign-in" element={<Suspense fallback={<PageLoader />}><SignIn /></Suspense>} />
        <Route path="/auth/callback" element={<Suspense fallback={<PageLoader />}><AuthCallback /></Suspense>} />
        <Route element={<RequireRole role="CUSTOMER" />}>
          <Route path="/home" element={<Suspense fallback={<PageLoader />}><Home /></Suspense>} />
          <Route path="/astrologer" element={<Suspense fallback={<PageLoader />}><Astrologer /></Suspense>} />
          <Route path="/charts" element={<Suspense fallback={<PageLoader />}><Charts /></Suspense>} />
          <Route path="/charts/:id" element={<Suspense fallback={<PageLoader />}><ChartDetail /></Suspense>} />
          <Route path="/book" element={<Suspense fallback={<PageLoader />}><Book /></Suspense>} />
          <Route path="/journey" element={<Suspense fallback={<PageLoader />}><Journey /></Suspense>} />
          <Route path="/sessions" element={<Suspense fallback={<PageLoader />}><Sessions /></Suspense>} />
          <Route path="/sessions/:bookingId" element={<Suspense fallback={<PageLoader />}><SessionDetail /></Suspense>} />
        </Route>
        <Route element={<RequireRole />}>
          <Route path="/account" element={<Suspense fallback={<PageLoader />}><Account /></Suspense>} />
          <Route path="/notifications" element={<Suspense fallback={<PageLoader />}><Notifications /></Suspense>} />
        </Route>
        <Route element={<RequireRole role="ASTROLOGER" />}>
          <Route path="/studio" element={<Suspense fallback={<PageLoader />}><Studio /></Suspense>} />
          <Route path="/studio/calendar/callback" element={<Suspense fallback={<PageLoader />}><CalendarCallback /></Suspense>} />
          <Route path="/studio/availability" element={<Suspense fallback={<PageLoader />}><StudioAvailability /></Suspense>} />
          <Route path="/studio/services" element={<Suspense fallback={<PageLoader />}><StudioServices /></Suspense>} />
          <Route path="/studio/profile" element={<Suspense fallback={<PageLoader />}><StudioProfile /></Suspense>} />
        </Route>
        <Route element={<RequireRole role="ADMIN" />}>
          <Route path="/admin" element={<Suspense fallback={<PageLoader />}><Admin /></Suspense>} />
          <Route path="/admin/bookings" element={<Suspense fallback={<PageLoader />}><AdminBookings /></Suspense>} />
          <Route path="/admin/users" element={<Suspense fallback={<PageLoader />}><AdminUsers /></Suspense>} />
          <Route path="/admin/reviews" element={<Suspense fallback={<PageLoader />}><AdminReviews /></Suspense>} />
          <Route path="/admin/settings" element={<Suspense fallback={<PageLoader />}><AdminSettings /></Suspense>} />
        </Route>
        <Route path="*" element={<Suspense fallback={<PageLoader />}><NotFound /></Suspense>} />
      </Route>
    </Routes>
  );
}
