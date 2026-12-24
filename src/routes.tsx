import { Navigate, type RouteObject } from 'react-router-dom';
import { lazy } from 'react';
import { Dashboard } from './pages/Dashboard';
import { MobileLayout } from './components/Layout/MobileLayout';
import { RootLayout, FreshTransactionForm } from './components/Layout/RouteShells';

// Route pages are code-split so the initial load only ships the dashboard
const Accounts = lazy(() => import('./pages/Accounts').then((m) => ({ default: m.Accounts })));
const AccountDetails = lazy(() => import('./pages/AccountDetails').then((m) => ({ default: m.AccountDetails })));
const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })));
const ReportTransactions = lazy(() => import('./pages/ReportTransactions').then((m) => ({ default: m.ReportTransactions })));
const Events = lazy(() => import('./pages/Events').then((m) => ({ default: m.Events })));
const EventDetails = lazy(() => import('./pages/EventDetails').then((m) => ({ default: m.EventDetails })));
const EventForm = lazy(() => import('./pages/EventForm').then((m) => ({ default: m.EventForm })));
const LogForm = lazy(() => import('./pages/LogForm').then((m) => ({ default: m.LogForm })));
const PlanForm = lazy(() => import('./pages/PlanForm').then((m) => ({ default: m.PlanForm })));
const InvestmentValues = lazy(() => import('./pages/InvestmentValues').then((m) => ({ default: m.InvestmentValues })));
const ReportSettings = lazy(() => import('./pages/ReportSettings').then((m) => ({ default: m.ReportSettings })));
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
const Capture = lazy(() => import('./pages/Capture').then((m) => ({ default: m.Capture })));
const ReviewCaptured = lazy(() => import('./pages/ReviewCaptured').then((m) => ({ default: m.ReviewCaptured })));
const CardStatement = lazy(() => import('./pages/CardStatement').then((m) => ({ default: m.CardStatement })));
const CaptureSettings = lazy(() => import('./pages/CaptureSettings').then((m) => ({ default: m.CaptureSettings })));
const SecuritySettings = lazy(() => import('./pages/SecuritySettings').then((m) => ({ default: m.SecuritySettings })));

/** Every screen of the app (used by the app's router and by the screen tests). */
export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    children: [
      {
        element: <MobileLayout />,
        children: [
          { path: '/', element: <Dashboard /> },
          { path: '/accounts', element: <Accounts /> },
          { path: '/accounts/values', element: <InvestmentValues /> },
          { path: '/accounts/:id', element: <AccountDetails /> },
          { path: '/accounts/:id/statement', element: <CardStatement /> },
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
          { path: '/settings/reports', element: <ReportSettings /> },
          { path: '/settings/report-sources', element: <Navigate to="/settings/reports" replace /> },
          { path: '/categories', element: <Categories /> },
          { path: '/capture', element: <Capture /> },
          { path: '/review', element: <ReviewCaptured /> },
          { path: '/settings/capture', element: <CaptureSettings /> },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
];
