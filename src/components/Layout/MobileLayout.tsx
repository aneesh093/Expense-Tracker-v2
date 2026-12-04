
import { Suspense } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Wallet, Calendar, Settings, PieChart, Plus } from 'lucide-react';
import { addButtonTarget } from '../../lib/quickEntry';
import { cn } from '../../lib/utils';

export function MobileLayout() {
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const addTarget = addButtonTarget(pathname);
    return (
        <div className="flex flex-col h-screen bg-gray-50 text-gray-900">
            {/* Main Content Area */}
            <main className="flex-1 overflow-y-auto pb-20 no-scrollbar">
                <div className="p-4 max-w-md mx-auto">
                    <Suspense fallback={null}>
                        <Outlet />
                    </Suspense>
                </div>
            </main>

            {/* Add a transaction from any main screen */}
            {addTarget && (
                <div className="fixed bottom-20 inset-x-0 z-20 pointer-events-none">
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

            {/* Bottom Navigation */}
            <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 safe-area-bottom">
                <div className="flex justify-around items-center h-16 max-w-md mx-auto px-2">
                    <NavLink
                        to="/"
                        className={({ isActive }) =>
                            cn(
                                "flex flex-col items-center justify-center w-full h-full space-y-1",
                                isActive ? "text-blue-600" : "text-gray-500 hover:text-gray-700"
                            )
                        }
                    >
                        <LayoutDashboard size={24} />
                        <span className="text-[10px] font-medium">Home</span>
                    </NavLink>

                    <NavLink
                        to="/accounts"
                        className={({ isActive }) =>
                            cn(
                                "flex flex-col items-center justify-center w-full h-full space-y-1",
                                isActive ? "text-blue-600" : "text-gray-500 hover:text-gray-700"
                            )
                        }
                    >
                        <Wallet size={24} />
                        <span className="text-[10px] font-medium">Accounts</span>
                    </NavLink>

                    <NavLink
                        to="/events"
                        className={({ isActive }) =>
                            cn(
                                "flex flex-col items-center justify-center w-full h-full space-y-1",
                                isActive ? "text-blue-600" : "text-gray-500 hover:text-gray-700"
                            )
                        }
                    >
                        <Calendar size={24} />
                        <span className="text-[10px] font-medium">Events</span>
                    </NavLink>



                    <NavLink
                        to="/reports"
                        className={({ isActive }) =>
                            cn(
                                "flex flex-col items-center justify-center w-full h-full space-y-1",
                                isActive ? "text-blue-600" : "text-gray-500 hover:text-gray-700"
                            )
                        }
                    >
                        <PieChart size={24} />
                        <span className="text-[10px] font-medium">Reports</span>
                    </NavLink>

                    <NavLink
                        to="/settings"
                        className={({ isActive }) =>
                            cn(
                                "flex flex-col items-center justify-center w-full h-full space-y-1",
                                isActive ? "text-blue-600" : "text-gray-500 hover:text-gray-700"
                            )
                        }
                    >
                        <Settings size={24} />
                        <span className="text-[10px] font-medium">Settings</span>
                    </NavLink>
                </div>
            </nav>
        </div>
    );
}
