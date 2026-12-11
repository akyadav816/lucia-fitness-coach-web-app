/**
 * Routes. Each group of pages is reachable only in the right state, like the
 * Android app's guarded screens: signed out (welcome, sign-in, code), consent,
 * onboarding, then the app. When the state changes (sign-in, consent,
 * onboarding done, sign-out, a session that ended) the matching group is
 * rendered and any other address redirects to its start page. Pages never
 * redirect by hand.
 */
import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';

import { DialogHost } from './components/dialogs';
import { AppShell, ScrollToTop } from './components/layout';
import { Loading } from './components/ui';
import CoachPage from './pages/Coach';
import ConsentPage from './pages/Consent';
import ExercisePage from './pages/Exercise';
import LibraryPage from './pages/Library';
import OnboardingPage from './pages/Onboarding';
import OtpPage from './pages/Otp';
import PlanPage from './pages/Plan';
import ProgressPage from './pages/Progress';
import SettingsPage from './pages/Settings';
import SignInPage from './pages/SignIn';
import SubscriptionPage from './pages/Subscription';
import TodayPage from './pages/Today';
import WeeklyReportPage from './pages/WeeklyReport';
import WelcomePage from './pages/Welcome';
import WorkoutPage from './pages/Workout';
import { useCoach } from './state/hooks';

// Calls (LiveKit) and the guided player are big and opened rarely, so they
// load on demand instead of in the first bundle.
const CallPage = lazy(() => import('./pages/Call'));
const PlayerPage = lazy(() => import('./pages/Player'));

export function AppRoutes() {
  return (
    <Suspense fallback={<Loading full />}>
      <GuardedRoutes />
    </Suspense>
  );
}

function GuardedRoutes() {
  const s = useCoach();
  if (!s.loaded) return <Loading full />;

  if (!s.signedIn)
    return (
      <Routes>
        <Route path="/welcome" element={<WelcomePage />} />
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/otp" element={<OtpPage />} />
        <Route path="*" element={<Navigate to="/welcome" replace />} />
      </Routes>
    );

  if (!s.consentGiven)
    return (
      <Routes>
        <Route path="/consent" element={<ConsentPage />} />
        <Route path="*" element={<Navigate to="/consent" replace />} />
      </Routes>
    );

  if (!s.onboarded)
    return (
      <Routes>
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="/call" element={<CallPage />} />
        <Route path="*" element={<Navigate to="/onboarding" replace />} />
      </Routes>
    );

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<TodayPage />} />
        <Route path="/plan" element={<PlanPage />} />
        <Route path="/coach" element={<CoachPage />} />
        <Route path="/progress" element={<ProgressPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/subscription" element={<SubscriptionPage />} />
        <Route path="/weekly-report" element={<WeeklyReportPage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/workout/:day" element={<WorkoutPage />} />
        <Route path="/exercise/:id" element={<ExercisePage />} />
      </Route>
      <Route path="/call" element={<CallPage />} />
      <Route path="/player/:day" element={<PlayerPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <AppRoutes />
      <DialogHost />
    </BrowserRouter>
  );
}
