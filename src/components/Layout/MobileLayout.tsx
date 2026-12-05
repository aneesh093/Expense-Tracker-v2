import { Suspense } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Wallet, Calendar, Settings, PieChart, Plus, List, Target } from 'lucide-react';
import { cn } from '../../lib/utils';
import { addButtonTarget } from '../../lib/quickEntry';

const NAV = [
    { to: '/', label: 'Home', icon: LayoutDashboard },
    { to: '/accounts', label: 'Accounts', icon: Wallet },
    { to: '/events', label: 'Events', icon: Calendar },
    { to: '/reports', label: 'Reports', icon: PieChart },
    { to: '/settings', label: 'Settings', icon: Settings },
];
// Extra shortcuts that only fit in the wide-screen sidebar
const SIDEBAR_EXTRA = [
    { to: '/activity', label: 'Activity', icon: List },
    { to: '/budgets', label: 'Budgets', icon: Target },
];

/**
 * Phones: content in a single column with a bottom tab bar (unchanged).
 * Wide screens (1024 px and up): a left sidebar with the same destinations, and a wider content column.
 */
export function MobileLayout() {
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const addTarget = addButtonTarget(pathname);
    return (
        <div className="flex flex-col h-screen bg-gray-50 text-gray-900">
            {/* Sidebar (wide screens) */}
            <aside className="hidden lg:flex fixed inset-y-0 left-0 w-60 flex-col bg-white border-r border-gray-200 px-3 py-5 z-30">
                <p className="px-3 mb-6 text-lg font-black text-gray-900">Personal Finance</p>
                <button
                    onClick={() => navigate(addTarget ?? '/add')}
                    className="mb-4 mx-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold hover:bg-blue-700"
                >
                    <Plus size={18} /> Add transaction
                </button>
                <nav className="space-y-1" aria-label="Main">
                    {[...NAV.slice(0, 4), ...SIDEBAR_EXTRA, NAV[4]].map(({ to, label, icon: Icon }) => (
                        <NavLink
                            key={to}
                            to={to}
                            end={to === '/'}
                            className={({ isActive }) => cn(
                                'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold',
                                isActive ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50'
                            )}
                        >
                            <Icon size={20} /> {label}
                        </NavLink>
                    ))}
                </nav>
            </aside>

            {/* Main Content Area */}
            <main className="flex-1 overflow-y-auto pb-20 lg:pb-8 lg:pl-60 no-scrollbar">
                <div className="p-4 max-w-md lg:max-w-3xl lg:px-8 lg:py-6 mx-auto">
                    <Suspense fallback={null}>
                        <Outlet />
                    </Suspense>
                </div>
            </main>

            {/* Add a transaction from any main screen (phones; the sidebar has its own button) */}
            {addTarget && (
                <div className="fixed bottom-20 inset-x-0 z-20 pointer-events-none lg:hidden">
                    <div className="max-w-md mx-auto px-4 flex justify-end">
                        <button
                            onClick={() => navigate(addTarget)}
                            aria-label="Add transaction"
                            className="pointer-events-auto w-14 h-14 rounded-full bg-blue-600 text-white shadow-lg shadow-blue-600/30 flex items-center justify-center active:scale-95 transition-transform"
                        >
                            <Plus size={26} />
                        </button>
                    </div>
                </div>
            )}

            {/* Bottom Navigation (phones) */}
            <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 safe-area-bottom" aria-label="Main">
                <div className="flex justify-around items-center h-16 max-w-md mx-auto px-2">
                    {NAV.map(({ to, label, icon: Icon }) => (
                        <NavLink
                            key={to}
                            to={to}
                            end={to === '/'}
                            className={({ isActive }) => cn(
                                'flex flex-col items-center justify-center w-full h-full space-y-1',
                                isActive ? 'text-blue-600' : 'text-gray-500 hover:text-gray-700'
                            )}
                        >
                            <Icon size={24} />
                            <span className="text-[10px] font-medium">{label}</span>
                        </NavLink>
                    ))}
                </div>
            </nav>
        </div>
    );
}
