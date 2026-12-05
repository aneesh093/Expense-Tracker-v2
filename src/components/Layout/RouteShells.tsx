import { lazy } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useFinanceStore } from '../../store/useFinanceStore';
import { LockScreen } from '../Security/LockScreen';
import { NoticeBanner } from '../NoticeBanner';

const TransactionForm = lazy(() => import('../../pages/TransactionForm').then((m) => ({ default: m.TransactionForm })));

/**
 * A new form for every address: going from "edit" to "duplicate" (or to another transaction)
 * must not carry over the previous form's state, such as edit mode or the old date.
 */
export function FreshTransactionForm() {
  const { pathname, search } = useLocation();
  return <TransactionForm key={pathname + search} />;
}

export function RootLayout() {
  const isLocked = useFinanceStore((state) => state.isLocked);
  return (
    <>
      {isLocked && <LockScreen />}
      <NoticeBanner />
      <Outlet />
    </>
  );
}
