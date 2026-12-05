
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { useEffect } from 'react';
import { routes } from './routes';

import { useFinanceStore } from './store/useFinanceStore';
import { keepUpToDate, whenUpToDate } from './lib/sync';
import { followSystemTheme } from './lib/theme';
import { shouldLockOnReturn, getAutoLockMinutes } from './lib/security';
import { useBackupScheduler } from './hooks/useBackupScheduler';

import { useAutoReport } from './hooks/useAutoReport';


const router = createBrowserRouter(routes);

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
