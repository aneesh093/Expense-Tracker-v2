import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Clock, Layout, ArrowUpDown, type LucideIcon } from 'lucide-react';
import { useFinanceStore } from '../store/useFinanceStore';
import { useShallow } from 'zustand/react/shallow';
import { type AccountOrderMode } from '../types';
import { cn } from '../lib/utils';
import { useState } from 'react';
import { getThemeChoice, setThemeChoice, type ThemeChoice } from '../lib/theme';

type SettingRowProps = {
    icon: LucideIcon;
    title: string;
    description: string;
    children?: React.ReactNode;
    iconBg?: string;
    iconColor?: string;
};

const Toggle = ({ checked, onChange, color = "bg-blue-600" }: { checked: boolean, onChange: (val: boolean) => void, color?: string }) => (
    <button
        onClick={() => onChange(!checked)}
        className={cn(
            "w-11 h-6 rounded-full transition-colors relative flex-shrink-0",
            checked ? color : "bg-gray-200"
        )}
    >
        <span
            className={cn(
                "absolute top-1 w-4 h-4 rounded-full bg-white transition-transform",
                checked ? "left-6" : "left-1"
            )}
        />
    </button>
);

const SettingItem = ({ icon: Icon, title, description, children, iconBg = "bg-gray-100", iconColor = "text-gray-600" }: SettingRowProps) => (
    <div className="p-4 flex items-center justify-between">
        <div className="flex items-center space-x-3">
            <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center shrink-0", iconBg, iconColor)}>
                <Icon size={20} />
            </div>
            <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-800 truncate">{title}</p>
                <p className="text-[10px] text-gray-500 line-clamp-1">{description}</p>
            </div>
        </div>
        <div className="ml-4">
            {children}
        </div>
    </div>
);

export function AppPreferences() {
    const navigate = useNavigate();
    const [theme, setTheme] = useState<ThemeChoice>(getThemeChoice);

    const {
        showInvestmentAccounts, setShowInvestmentAccounts,
        showAuditTrail, setShowAuditTrail,
        accountOrderMode, setAccountOrderMode,
    } = useFinanceStore(useShallow((s) => ({
        showInvestmentAccounts: s.showInvestmentAccounts, setShowInvestmentAccounts: s.setShowInvestmentAccounts,
        showAuditTrail: s.showAuditTrail, setShowAuditTrail: s.setShowAuditTrail,
        accountOrderMode: s.accountOrderMode, setAccountOrderMode: s.setAccountOrderMode,
    })));

    return (
        <div className="flex flex-col min-h-screen bg-gray-50 pb-24">
            {/* Header */}
            <header className="bg-white px-4 py-4 flex items-center shadow-sm sticky top-0 z-10">
                <button
                    onClick={() => navigate(-1)}
                    className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                >
                    <ArrowLeft size={24} />
                </button>
                <div className="ml-2">
                    <h1 className="text-xl font-bold text-gray-900">App Preferences</h1>
                    <p className="text-[10px] text-gray-500 font-medium uppercase tracking-wider">Interface</p>
                </div>
            </header>

            <div className="p-4">
                <div className="space-y-6">
                        <section className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                            <h2 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-3 px-1">Appearance</h2>
                            <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-2xl mb-6" role="radiogroup" aria-label="Appearance">
                                {([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as const).map(([value, label]) => (
                                    <button
                                        key={value}
                                        role="radio"
                                        aria-checked={theme === value}
                                        onClick={() => { setTheme(value); setThemeChoice(value); }}
                                        className={cn('py-2.5 text-xs font-bold rounded-xl transition-all', theme === value ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500')}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                            <h2 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-3 px-1">Display & Interface</h2>
                            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 divide-y divide-gray-50 overflow-hidden">
                                <SettingItem
                                    icon={Layout}
                                    title="Investment Accounts"
                                    description="Show investments tab and total net worth"
                                    iconBg="bg-blue-50"
                                    iconColor="text-blue-600"
                                >
                                    <Toggle checked={showInvestmentAccounts} onChange={setShowInvestmentAccounts} />
                                </SettingItem>
                                <SettingItem
                                    icon={Clock}
                                    title="Audit Trail"
                                    description="Track all changes and modifications"
                                    iconBg="bg-orange-50"
                                    iconColor="text-orange-600"
                                >
                                    <Toggle checked={showAuditTrail} onChange={setShowAuditTrail} color="bg-orange-500" />
                                </SettingItem>
                                <SettingItem
                                    icon={ArrowUpDown}
                                    title="Account Ordering"
                                    description="Display order mode for accounts"
                                    iconBg="bg-teal-50"
                                    iconColor="text-teal-600"
                                >
                                    <div className="flex items-center space-x-2">
                                        <select
                                            value={accountOrderMode}
                                            onChange={(e) => setAccountOrderMode(e.target.value as AccountOrderMode)}
                                            className="text-xs bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 font-bold text-gray-700 focus:ring-2 focus:ring-blue-500"
                                        >
                                            <option value="custom">Custom (Drag & Drop)</option>
                                            <option value="name">Name (A → Z)</option>
                                            <option value="name-desc">Name (Z → A)</option>
                                            <option value="balance-desc">Balance (High → Low)</option>
                                            <option value="balance-asc">Balance (Low → High)</option>
                                        </select>
                                        <button
                                            onClick={() => navigate('/settings/account-order')}
                                            className="px-2.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-700 text-xs font-bold rounded-lg transition-colors whitespace-nowrap"
                                        >
                                            Customize
                                        </button>
                                    </div>
                                </SettingItem>
                            </div>
                        </section>
                </div>
            </div>
        </div>
    );
}
