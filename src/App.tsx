
import { createBrowserRouter, RouterProvider, Outlet, Navigate, useLocation } from 'react-router-dom';
import { useEffect, lazy } from 'react';
import { Dashboard } from './pages/Dashboard';
import { MobileLayout } from './components/Layout/MobileLayout';

import { useFinanceStore } from './store/useFinanceStore';
import { keepUpToDate, whenUpToDate } from './lib/sync';
import { followSystemTheme } from './lib/theme';
import { shouldLockOnReturn, getAutoLockMinutes } from './lib/security';
import { useBackupScheduler } from './hooks/useBackupScheduler';

import { useAutoReport } from './hooks/useAutoReport';

import { LockScreen } from './components/Security/LockScreen';
import { NoticeBanner } from './components/NoticeBanner';

// Route pages are code-split so the initial load only ships the dashboard
const Accounts = lazy(() => import('./pages/Accounts').then((m) => ({ default: m.Accounts })));
const AccountDetails = lazy(() => import('./pages/AccountDetails').then((m) => ({ default: m.AccountDetails })));
const TransactionForm = lazy(() => import('./pages/TransactionForm').then((m) => ({ default: m.TransactionForm })));
const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })));
const ReportTransactions = lazy(() => import('./pages/ReportTransactions').then((m) => ({ default: m.ReportTransactions })));
const Events = lazy(() => import('./pages/Events').then((m) => ({ default: m.Events })));
const EventDetails = lazy(() => import('./pages/EventDetails').then((m) => ({ default: m.EventDetails })));
const EventForm = lazy(() => import('./pages/EventForm').then((m) => ({ default: m.EventForm })));
const LogForm = lazy(() => import('./pages/LogForm').then((m) => ({ default: m.LogForm })));
const PlanForm = lazy(() => import('./pages/PlanForm').then((m) => ({ default: m.PlanForm })));
const ReportSources = lazy(() => import('./pages/ReportSources').then((m) => ({ default: m.ReportSources })));
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const AppPreferences = lazy(() => import('./pages/AppPreferences').then((m) => ({ default: m.AppPreferences })));
const AuditTrail = lazy(() => import('./pages/AuditTrail').then((m) => ({ default: m.AuditTrail })));
const Categories = lazy(() => import('./pages/Categories').then((m) => ({ default: m.Categories })));
const Mandates = lazy(() => import('./pages/Mandates').then((m) => ({ default: m.Mandates })));
const BackupConfiguration = lazy(() => import('./pages/BackupConfiguration').then((m) => ({ default: m.BackupConfiguration })));
const TransactionSettings = lazy(() => import('./pages/TransactionSettings').then((m) => ({ default: m.TransactionSettings })));
const AccountOrderSettings = lazy(() => import('./pages/AccountOrderSettings').then((m) => ({ default: m.AccountOrderSettings })));
const About = lazy(() => import('./pages/About').then((m) => ({ default: m.About })));
const UserGuide = lazy(() => import('./pages/UserGuide').then((m) => ({ default: m.UserGuide })));
const Activity = lazy(() => import('./pages/Activity').then((m) => ({ default: m.Activity })));
const Budgets = lazy(() => import('./pages/Budgets').then((m) => ({ default: m.Budgets })));
const SyncSettings = lazy(() => import('./pages/SyncSettings').then((m) => ({ default: m.SyncSettings })));
const SecuritySettings = lazy(() => import('./pages/SecuritySettings').then((m) => ({ default: m.SecuritySettings })));

/**
 * A new form for every address: going from "edit" to "duplicate" (or to another transaction)
 * must not carry over the previous form's state, such as edit mode or the old date.
 */
function FreshTransactionForm() {
  const { pathname, search } = useLocation();
  return <TransactionForm key={pathname + search} />;
}

function RootLayout() {
  const isLocked = useFinanceStore((state) => state.isLocked);
  return (
    <>
      {isLocked && <LockScreen />}
      <NoticeBanner />
      <Outlet />
    </>
  );
}

const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      {
        element: <MobileLayout />,
        children: [
          { path: '/', element: <Dashboard /> },
          { path: '/accounts', element: <Accounts /> },
          { path: '/accounts/:id', element: <AccountDetails /> },
          { path: '/add', element: <FreshTransactionForm /> },
          { path: '/edit/:id', element: <FreshTransactionForm /> },
          { path: '/events', element: <Events /> },
          { path: '/events/new', element: <EventForm /> },
          { path: '/events/edit/:id', element: <EventForm /> },
          { path: '/events/:id', element: <EventDetails /> },
          { path: '/reports', element: <Reports /> },
          { path: '/reports/transactions', element: <ReportTransactions /> },
          { path: '/settings', element: <Settings /> },
          { path: '/settings/preferences', element: <AppPreferences /> },
          { path: '/settings/account-order', element: <AccountOrderSettings /> },
          { path: '/settings/transactions', element: <TransactionSettings /> },
          { path: '/activity', element: <Activity /> },
          { path: '/budgets', element: <Budgets /> },
          { path: '/settings/sync', element: <SyncSettings /> },
          { path: '/settings/security', element: <SecuritySettings /> },
          { path: '/settings/audit-trail', element: <AuditTrail /> },
          { path: '/mandates', element: <Mandates /> },
          { path: '/settings/backup', element: <BackupConfiguration /> },
          { path: '/settings/about', element: <About /> },
          { path: '/settings/user-guide', element: <UserGuide /> },
          { path: '/logs/new', element: <LogForm /> },
          { path: '/logs/edit/:id', element: <LogForm /> },
          { path: '/plans/new', element: <PlanForm /> },
          { path: '/plans/edit/:id', element: <PlanForm /> },
          { path: '/settings/report-sources', element: <ReportSources /> },
          { path: '/categories', element: <Categories /> },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]);

function App() {
  const initialize = useFinanceStore((state) => state.initialize);
  const checkAndRunMandates = useFinanceStore((state) => state.checkAndRunMandates);

  // Enable automatic daily backups
  useBackupScheduler();

  // Enable automatic monthly PDF reports
  useAutoReport();

  useEffect(() => {
    // Initialize store from IndexedDB on app startup
    const init = async () => {
      await initialize();
      whenUpToDate(() => { void checkAndRunMandates(); });
    };
    init();
  }, [initialize, checkAndRunMandates]);

  useEffect(() => keepUpToDate(), []);
  useEffect(() => followSystemTheme(), []);

  // Lock again after the app has been in the background for the chosen time
  useEffect(() => {
    let hiddenAt: number | null = null;
    const onChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
      } else if (hiddenAt !== null) {
        if (shouldLockOnReturn(hiddenAt, Date.now(), getAutoLockMinutes())) useFinanceStore.getState().lockApp();
        hiddenAt = null;
      }
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  return <RouterProvider router={router} />;
}

export default App;
