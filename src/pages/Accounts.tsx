import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, TouchSensor, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { SortableAccountItem } from '../components/SortableAccountItem';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useFinanceStore } from '../store/useFinanceStore';
import { useShallow } from 'zustand/react/shallow';
import { isAccountTypeHidden } from '../lib/accountTypes';
import { useState, useEffect, useMemo } from 'react';
import React from 'react';
import { cn, generateId } from '../lib/utils';
import { type Account, type AccountType } from '../types';
import { Plus, Trash2, Wallet, X, AlertTriangle, ToggleLeft, ToggleRight, Eye, EyeOff, ArrowUpDown, TrendingUp } from 'lucide-react';
import { valueAccounts, shownValue } from '../lib/valuation';

const isInvestment = (type: AccountType) => type === 'stock' || type === 'mutual-fund' || type === 'land' || type === 'insurance' || type === 'other';

export function Accounts() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const {
        accounts,
        transactions,
        addAccount,
        updateAccount,
        deleteAccount,
        isAccountsBalanceHidden,
        toggleAccountsBalanceHidden,
        reorderList,
        toggleAccountTypeVisibility,
        hiddenAccountTypes,
        showInvestmentAccounts,
        getCreditCardStats,
        accountOrderMode,
        setAccountOrderMode,
        accountTypeOrder,
        investmentLogs
    } = useFinanceStore(useShallow((s) => ({ investmentLogs: s.investmentLogs, accounts: s.accounts, transactions: s.transactions, addAccount: s.addAccount, updateAccount: s.updateAccount, deleteAccount: s.deleteAccount, isAccountsBalanceHidden: s.isAccountsBalanceHidden, toggleAccountsBalanceHidden: s.toggleAccountsBalanceHidden, reorderList: s.reorderList, toggleAccountTypeVisibility: s.toggleAccountTypeVisibility, hiddenAccountTypes: s.hiddenAccountTypes, showInvestmentAccounts: s.showInvestmentAccounts, getCreditCardStats: s.getCreditCardStats, accountOrderMode: s.accountOrderMode, setAccountOrderMode: s.setAccountOrderMode, accountTypeOrder: s.accountTypeOrder })));
    const [isAdding, setIsAdding] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [accountToDelete, setAccountToDelete] = useState<Account | null>(null);
    const [isSelectMode, setIsSelectMode] = useState(false);
    const [selectedAccounts, setSelectedAccounts] = useState<Set<string>>(new Set());

    // Form State
    // Form State
    const [name, setName] = useState('');
    const [subName, setSubName] = useState('');
    const [type, setType] = useState<AccountType>('fixed-deposit');

    const [balance, setBalance] = useState('');
    const [currentAmount, setCurrentAmount] = useState('');
    const [isPrimary, setIsPrimary] = useState(false);
    const [includeInNetWorth, setIncludeInNetWorth] = useState(true);
    const [accountNumber, setAccountNumber] = useState('');
    const [customerId, setCustomerId] = useState('');
    const [dmatId, setDmatId] = useState('');

    // Loan Fields
    const [principalAmount, setPrincipalAmount] = useState('');
    const [interestRate, setInterestRate] = useState('');
    const [monthlyEmi, setMonthlyEmi] = useState('');
    const [emisLeft, setEmisLeft] = useState('');

    // Insurance Fields
    const [policyNumber, setPolicyNumber] = useState('');
    const [premiumAmount, setPremiumAmount] = useState('');
    const [renewalDate, setRenewalDate] = useState('');

    // Credit Card Fields
    const [statementDate, setStatementDate] = useState('');
    const [dueDate, setDueDate] = useState('');
    const [logsRequired, setLogsRequired] = useState(false);
    // Amounts are kept as typed ("10." on the way to "10.5") and turned into numbers on save
    const [sections, setSections] = useState<{ id: string; name: string; amount: string }[]>([]);

    const [chosenTab, setActiveTab] = useState<'banking' | 'investments'>('banking');
    // Investments tab falls back to banking while investment accounts are hidden
    const activeTab = showInvestmentAccounts ? chosenTab : 'banking';

    const [formGroup, setFormGroup] = useState<'banking' | 'investment'>('banking');

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8,
            },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        }),
        useSensor(TouchSensor)
    );

    const resetForm = React.useCallback(() => {
        setEditingId(null);
        setName('');
        setSubName('');
        setBalance('');
        setCurrentAmount('');
        setIsPrimary(false);
        setIncludeInNetWorth(true);
        setType('fixed-deposit');
        setAccountNumber('');
        setCustomerId('');
        setDmatId('');

        setPrincipalAmount('');
        setInterestRate('');
        setMonthlyEmi('');
        setEmisLeft('');

        setPolicyNumber('');
        setPremiumAmount('');
        setRenewalDate('');
        setStatementDate('');
        setDueDate('');
        setLogsRequired(false);
        setSections([]);
    }, []);

    // The account as it was when the form opened, so saving only writes what was actually changed here
    const editingOriginalRef = React.useRef<Account | null>(null);

    const handleEdit = React.useCallback((account: Account) => {
        editingOriginalRef.current = account;
        setEditingId(account.id);
        setName(account.name);
        setSubName(account.subName || '');
        setType(account.type);
        setBalance(account.balance?.toString() || '');
        setCurrentAmount(account.currentAmount !== undefined ? account.currentAmount.toString() : '');
        setIsPrimary(account.isPrimary || false);
        setIncludeInNetWorth(account.includeInNetWorth !== false);
        setFormGroup(account.group || (isInvestment(account.type) ? 'investment' : 'banking'));

        // Populate specific fields if they exist
        setAccountNumber(account.accountNumber || '');
        setCustomerId(account.customerId || '');
        setDmatId(account.dmatId || '');

        if (account.type === 'loan' && account.loanDetails) {
            setPrincipalAmount(account.loanDetails.principalAmount?.toString() || '');
            setInterestRate(account.loanDetails.interestRate?.toString() || '');
            setMonthlyEmi(account.loanDetails.monthlyEmi?.toString() || '');
            setEmisLeft(account.loanDetails.emisLeft?.toString() || '');
        } else {
            setPrincipalAmount('');
            setInterestRate('');
            setMonthlyEmi('');
            setEmisLeft('');
        }

        if (account.type === 'insurance' && account.insuranceDetails) {
            setPolicyNumber(account.insuranceDetails.policyNumber || '');
            setPremiumAmount(account.insuranceDetails.premiumAmount?.toString() || '');
            setRenewalDate(account.insuranceDetails.renewalDate || '');
        } else {
            setPolicyNumber('');
            setPremiumAmount('');
            setRenewalDate('');
        }

        if (account.type === 'credit' && account.creditCardDetails) {
            setStatementDate(account.creditCardDetails.statementDate?.toString() || '');
            setDueDate(account.creditCardDetails.dueDate?.toString() || '');
        } else {
            setStatementDate('');
            setDueDate('');
        }

        setLogsRequired(account.logsRequired || false);
        setSections((account.sections || []).map((sec) => ({ ...sec, amount: sec.amount ? String(sec.amount) : '' })));
        setIsAdding(true);
    }, []);

    const formatCurrency = React.useCallback((amount: number) => {
        return new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: 'INR',
        }).format(amount);
    }, []);

    // Investments show and sort by what they're worth (last recorded value)
    const valuations = useMemo(() => valueAccounts(accounts, transactions, investmentLogs), [accounts, transactions, investmentLogs]);

    const getAccountSortBalance = React.useCallback((acc: Account) => {
        if (acc.type === 'credit') {
            const stats = getCreditCardStats(acc.id);
            return stats.billed + stats.unbilled;
        }
        return shownValue(acc, valuations);
    }, [getCreditCardStats, valuations]);

    const sortAccounts = React.useCallback((list: Account[]) => {
        return [...list].sort((a, b) => {
            if (accountOrderMode === 'name') {
                return a.name.localeCompare(b.name);
            }
            if (accountOrderMode === 'name-desc') {
                return b.name.localeCompare(a.name);
            }
            if (accountOrderMode === 'balance-desc') {
                return getAccountSortBalance(b) - getAccountSortBalance(a);
            }
            if (accountOrderMode === 'balance-asc') {
                return getAccountSortBalance(a) - getAccountSortBalance(b);
            }
            // default / custom
            return (a.order || 0) - (b.order || 0);
        });
    }, [accountOrderMode, getAccountSortBalance]);

    const handleDragEnd = React.useCallback((event: DragEndEvent) => {
        const { active, over } = event;

        if (over && active.id !== over.id) {
            const activeAccount = accounts.find(a => a.id === active.id);
            const overAccount = accounts.find(a => a.id === over.id);

            if (activeAccount && overAccount && activeAccount.type === overAccount.type) {
                const groupItems = sortAccounts(accounts.filter(a => a.type === activeAccount.type));

                const oldIndex = groupItems.findIndex(item => item.id === active.id);
                const newIndex = groupItems.findIndex(item => item.id === over.id);

                if (oldIndex !== -1 && newIndex !== -1) {
                    const newOrder = arrayMove(groupItems, oldIndex, newIndex).map(item => item.id);
                    reorderList('accounts', newOrder);
                    if (accountOrderMode !== 'custom') {
                        setAccountOrderMode('custom');
                    }
                }
            }
        }
    }, [accounts, reorderList, sortAccounts, accountOrderMode, setAccountOrderMode]);

    const handleSave = React.useCallback(() => {
        if (!name.trim()) return;

        const isDuplicate = accounts.some(
            acc => acc.name.toLowerCase() === name.trim().toLowerCase() && acc.id !== editingId
        );

        if (isDuplicate) {
            alert('An account with this name already exists.');
            return;
        }

        // Rows left empty are dropped; a row with an amount needs a name
        const cleanSections = sections
            .map((sec) => ({ id: sec.id, name: sec.name.trim(), amount: Math.round((parseFloat(sec.amount) || 0) * 100) / 100 }))
            .filter((sec) => sec.name || sec.amount);
        if (cleanSections.some((sec) => !sec.name)) {
            alert('Give each section a name.');
            return;
        }
        if (cleanSections.some((sec) => sec.amount < 0)) {
            alert("A section's amount can't be below zero.");
            return;
        }
        if (new Set(cleanSections.map((sec) => sec.name.toLowerCase())).size < cleanSections.length) {
            alert('Two sections have the same name.');
            return;
        }

        // Sections are parts of the balance, so together they can't exceed it
        const sectionTotal = cleanSections.reduce((sum, s) => sum + s.amount, 0);
        const balanceValue = parseFloat(balance) || 0;
        if (type !== 'credit' && type !== 'loan' && cleanSections.length > 0 && sectionTotal > balanceValue + 0.005) {
            alert(`Sections add up to ${sectionTotal.toLocaleString('en-IN')}, which is more than the balance of ${balanceValue.toLocaleString('en-IN')}. Lower a section or raise the balance.`);
            return;
        }

        const accountData: Partial<Account> = {
            name,
            subName,
            type,
            balance: parseFloat(balance) || 0,
            color: 'blue',
            isPrimary,
            includeInNetWorth,
            group: formGroup,
            logsRequired,
            sections: cleanSections
        };

        if (type === 'stock' || type === 'mutual-fund') {
            if (currentAmount.trim() !== '') {
                accountData.currentAmount = parseFloat(currentAmount);
            } else {
                accountData.currentAmount = undefined;
            }
        }

        if (type === 'savings') {
            accountData.accountNumber = accountNumber;
            accountData.customerId = customerId;
        } else if (type === 'stock' || type === 'mutual-fund' || type === 'other' || type === 'land') {
            accountData.dmatId = dmatId;
            accountData.customerId = customerId;
        } else if (type === 'insurance') {
            accountData.insuranceDetails = {
                policyNumber,
                premiumAmount: parseFloat(premiumAmount) || 0,
                renewalDate
            };
        } else if (type === 'loan') {
            accountData.loanDetails = {
                principalAmount: parseFloat(principalAmount) || 0,
                interestRate: parseFloat(interestRate) || 0,
                monthlyEmi: parseFloat(monthlyEmi) || 0,
                emisLeft: parseFloat(emisLeft) || 0,
            };
        } else if (type === 'credit') {
            accountData.creditCardDetails = {
                statementDate: parseInt(statementDate) || 1,
                dueDate: parseInt(dueDate) || 1,
            };
        }

        if (editingId) {
            // Writing back untouched fields (above all the balance) would undo changes made meanwhile elsewhere
            const original = editingOriginalRef.current;
            const changed = Object.fromEntries(
                Object.entries(accountData).filter(([key, value]) =>
                    !original || JSON.stringify(original[key as keyof Account]) !== JSON.stringify(value))
            ) as Partial<Account>;
            updateAccount(editingId, changed);
        } else {
            addAccount({
                ...accountData,
                id: generateId(),
            } as Account);
        }

        setIsAdding(false);
        resetForm();
    }, [name, subName, type, balance, editingId, accounts, isPrimary, includeInNetWorth, formGroup, logsRequired, sections, currentAmount, accountNumber, customerId, dmatId, policyNumber, premiumAmount, renewalDate, principalAmount, interestRate, monthlyEmi, emisLeft, statementDate, dueDate, updateAccount, addAccount, resetForm]);

    const handleDeleteConfirm = React.useCallback(() => {
        if (accountToDelete) {
            deleteAccount(accountToDelete.id);
            setAccountToDelete(null);
        }
    }, [accountToDelete, deleteAccount]);


    const filteredAccounts = accounts.filter(acc => {
        // If account has a group, use that to determine tab
        if (acc.group) {
            return (activeTab === 'investments' ? 'investment' : 'banking') === acc.group;
        }

        // Fallback for generic categorization
        return activeTab === 'banking' ? !isInvestment(acc.type) : isInvestment(acc.type);
    });

    const sortedAccounts = sortAccounts(filteredAccounts);

    // Group accounts by type
    const groupedAccounts = sortedAccounts.reduce((groups, account) => {
        const type = account.type;
        if (!groups[type]) {
            groups[type] = [];
        }
        groups[type].push(account);
        return groups;
    }, {} as Record<string, Account[]>);

    // Determine ordered types based on accountTypeOrder
    const sortedGroupTypes = React.useMemo(() => {
        return Object.keys(groupedAccounts).sort((a, b) => {
            const indexA = accountTypeOrder.indexOf(a);
            const indexB = accountTypeOrder.indexOf(b);
            const orderA = indexA === -1 ? 999 : indexA;
            const orderB = indexB === -1 ? 999 : indexB;
            return orderA - orderB;
        });
    }, [groupedAccounts, accountTypeOrder]);

    // Get type display name
    const getTypeDisplayName = (type: AccountType): string => {
        switch (type) {
            case 'savings': return 'Savings';
            case 'fixed-deposit': return 'Fixed Deposit';
            case 'credit': return 'Credit Card';
            case 'cash': return 'Cash';
            case 'loan': return 'Loans';
            case 'stock': return 'Stock';
            case 'mutual-fund': return 'Mutual Fund';
            case 'other': return 'Other';
            case 'land': return 'Land';
            case 'insurance': return 'Insurance';
            case 'online-wallet': return 'Online Wallet';
            default: return type;
        }
    };

    // getAccountIcon removed as it is in SortableAccountItem or reused if needed.
    // Keeping it if needed for other parts, but SortableAccountItem handles it.
    // Actually, let's keep it for now or remove if unused. It was used in the list mapping.
    // I am replacing the list mapping, so I can remove it if I replace the list code.
    // It's still used in this snippet so I'm not including it here, I cut off before.

    const openAddModal = () => {
        resetForm();
        setIsAdding(true);
        // Default type based on tab
        const defaultGroup = activeTab === 'banking' ? 'banking' : 'investment';
        setFormGroup(defaultGroup);
        setType(defaultGroup === 'banking' ? 'fixed-deposit' : 'stock');
    };

    // Stable identity so memoized account rows don't re-render on unrelated changes
    const toggleSelectAccount = React.useCallback((accountId: string) => {
        setSelectedAccounts((prev) => {
            const newSelected = new Set(prev);
            if (newSelected.has(accountId)) {
                newSelected.delete(accountId);
            } else {
                newSelected.add(accountId);
            }
            return newSelected;
        });
    }, []);

    const handleBulkDelete = () => {
        if (selectedAccounts.size === 0) return;

        // Check if any selected account has transactions
        const processingAccounts = accounts.filter(acc => selectedAccounts.has(acc.id));
        const accountsWithTransactions = processingAccounts.filter(acc =>
            transactions.some(t => t.accountId === acc.id || t.toAccountId === acc.id)
        );

        if (accountsWithTransactions.length > 0) {
            alert(`Cannot delete the following accounts because they have associated transactions:\n${accountsWithTransactions.map(a => a.name).join(', ')}`);
            return;
        }

        const accountNames = processingAccounts
            .map(acc => acc.name)
            .filter(Boolean)
            .join(', ');

        if (confirm(`Delete ${selectedAccounts.size} account(s): ${accountNames}?`)) {
            selectedAccounts.forEach(id => deleteAccount(id));
            setSelectedAccounts(new Set());
            setIsSelectMode(false);
        }
    };

    // Trigger edit mode if editAccountId is present in URL
    useEffect(() => {
        const editId = searchParams.get('editAccountId');
        if (editId && accounts.length > 0 && !isAdding) {
            const accountToEdit = accounts.find(a => a.id === editId);
            if (accountToEdit) {
                // eslint-disable-next-line react-hooks/set-state-in-effect -- open the edit sheet a link asked for
                handleEdit(accountToEdit);
                // Clear the parameter so it doesn't re-trigger
                setSearchParams(params => {
                    const newParams = new URLSearchParams(params);
                    newParams.delete('editAccountId');
                    return newParams;
                }, { replace: true });
            }
        }
    }, [searchParams, accounts, isAdding, handleEdit, setSearchParams]);

    const cancelSelectMode = () => {
        setIsSelectMode(false);
        setSelectedAccounts(new Set());
    };

    return (
        <div className="space-y-6 pb-20">
            <header className="flex flex-col gap-4">
                <div className="flex justify-between items-center w-full">
                    <h1 className="text-2xl font-bold text-gray-900">Accounts</h1>
                    <div className="flex items-center space-x-2">
                        {!isSelectMode ? (
                            <>
                                <button
                                    onClick={() => setIsSelectMode(true)}
                                    className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors font-medium text-sm"
                                >
                                    Select
                                </button>
                                <button
                                    onClick={toggleAccountsBalanceHidden}
                                    className="p-2 bg-gray-100 text-gray-600 rounded-full hover:bg-gray-200 transition-colors"
                                    title={isAccountsBalanceHidden ? "Show Balances" : "Hide Balances"}
                                >
                                    {isAccountsBalanceHidden ? <EyeOff size={24} /> : <Eye size={24} />}
                                </button>
                                <button
                                    onClick={() => navigate('/settings/account-order')}
                                    className="p-2 bg-gray-100 text-gray-600 rounded-full hover:bg-gray-200 transition-colors"
                                    title="Account Ordering Settings"
                                >
                                    <ArrowUpDown size={22} />
                                </button>
                                <button
                                    onClick={openAddModal}
                                    className="p-2 bg-blue-100 text-blue-600 rounded-full hover:bg-blue-200 transition-colors"
                                >
                                    <Plus size={24} />
                                </button>
                            </>
                        ) : (
                            <button
                                onClick={cancelSelectMode}
                                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors font-medium text-sm"
                            >
                                Cancel
                            </button>
                        )}
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex p-1 bg-gray-100 rounded-xl">
                    <button
                        onClick={() => { setActiveTab('banking'); }}
                        className={cn(
                            "flex-1 py-2 text-sm font-bold rounded-lg transition-all",
                            activeTab === 'banking' ? "bg-white shadow-sm text-gray-900" : "text-gray-500 hover:text-gray-700"
                        )}
                    >
                        Banking
                    </button>
                    {showInvestmentAccounts && (
                        <button
                            onClick={() => { setActiveTab('investments'); }}
                            className={cn(
                                "flex-1 py-2 text-sm font-bold rounded-lg transition-all",
                                activeTab === 'investments' ? "bg-white shadow-sm text-gray-900" : "text-gray-500 hover:text-gray-700"
                            )}
                        >
                            Investments
                        </button>
                    )}
                </div>
                {activeTab === 'investments' && (
                    <button onClick={() => navigate('/accounts/values')} className="mt-3 w-full flex items-center justify-center gap-2 py-2.5 text-sm font-semibold text-blue-700 bg-blue-50 rounded-xl hover:bg-blue-100">
                        <TrendingUp size={16} /> Update investment values
                    </button>
                )}

            </header>

            {/* Add Account Modal */}
            {isAdding && (
                <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-md p-6 animate-in slide-in-from-bottom-10 fade-in zoom-in-95 duration-200 overflow-y-auto max-h-[90vh]">
                        <div className="flex justify-between items-center mb-6">
                            <h2 className="text-xl font-bold">{editingId ? 'Edit Account' : 'New Account'}</h2>
                            <button onClick={() => { setIsAdding(false); resetForm(); }} className="text-gray-400 hover:text-gray-600">
                                <X size={24} />
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Account Group</label>
                                <div className="flex p-1 bg-gray-100 rounded-lg mb-3">
                                    <button
                                        onClick={() => {
                                            setFormGroup('banking');
                                            // Reset type to a valid banking type if switching
                                            if (formGroup !== 'banking') setType('fixed-deposit');
                                        }}
                                        className={cn(
                                            "flex-1 py-1.5 text-sm font-medium rounded-md transition-all",
                                            formGroup === 'banking' ? "bg-white shadow-sm text-gray-900" : "text-gray-500 hover:text-gray-700"
                                        )}
                                    >
                                        Banking
                                    </button>
                                    {showInvestmentAccounts && (
                                        <button
                                            onClick={() => {
                                                setFormGroup('investment');
                                                // Reset type to a valid investment type if switching
                                                if (formGroup !== 'investment') setType('stock');
                                            }}
                                            className={cn(
                                                "flex-1 py-1.5 text-sm font-medium rounded-md transition-all",
                                                formGroup === 'investment' ? "bg-white shadow-sm text-gray-900" : "text-gray-500 hover:text-gray-700"
                                            )}
                                        >
                                            Investment
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Account Name</label>
                                <input
                                    type="text"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="e.g., Main Savings"
                                    className="w-full p-3 bg-gray-50 rounded-xl border-none focus:ring-2 focus:ring-blue-500"
                                    autoFocus
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Subname (Optional)</label>
                                <input
                                    type="text"
                                    value={subName}
                                    onChange={(e) => setSubName(e.target.value)}
                                    placeholder="e.g., Salary Account"
                                    className="w-full p-3 bg-gray-50 rounded-xl border-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">Account Type</label>
                                <div className="grid grid-cols-3 gap-2">
                                    {formGroup === 'banking' ? (
                                        ['fixed-deposit', 'savings', 'credit', 'cash', 'loan', 'online-wallet', 'other'].map((t) => (
                                            <button
                                                key={t}
                                                onClick={() => setType(t as AccountType)}
                                                className={cn(
                                                    "p-2 rounded-lg text-sm font-medium capitalize border transition-all",
                                                    type === t
                                                        ? "bg-blue-600 text-white border-blue-600 shadow-md"
                                                        : "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
                                                )}
                                            >
                                                {t === 'fixed-deposit' ? 'FD' : (t === 'online-wallet' ? 'Wallet' : t)}
                                            </button>
                                        ))
                                    ) : (
                                        ['stock', 'mutual-fund', 'land', 'insurance', 'other'].map((t) => (
                                            <button
                                                key={t}
                                                onClick={() => setType(t as AccountType)}
                                                className={cn(
                                                    "p-2 rounded-lg text-sm font-medium capitalize border transition-all",
                                                    type === t
                                                        ? "bg-blue-600 text-white border-blue-600 shadow-md"
                                                        : "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
                                                )}
                                            >
                                                {t === 'mutual-fund' ? 'Mutual Fund' : t}
                                            </button>
                                        ))
                                    )}
                                </div>
                            </div>

                            {/* Insurance Specific Fields */}
                            {type === 'insurance' && (
                                <div className="space-y-4 bg-purple-50 p-4 rounded-xl border border-purple-100">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Policy Number</label>
                                        <input
                                            type="text"
                                            value={policyNumber}
                                            onChange={(e) => setPolicyNumber(e.target.value)}
                                            className="w-full p-3 bg-white rounded-xl border border-purple-200 focus:ring-2 focus:ring-purple-500"
                                            placeholder="e.g. POL123456789"
                                        />
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">Premium Amount</label>
                                            <input
                                                type="number"
                                                value={premiumAmount}
                                                onChange={(e) => setPremiumAmount(e.target.value)}
                                                className="w-full p-3 bg-white rounded-xl border border-purple-200 focus:ring-2 focus:ring-purple-500"
                                                placeholder="0.00"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">Renewal Date</label>
                                            <input
                                                type="date"
                                                value={renewalDate}
                                                onChange={(e) => setRenewalDate(e.target.value)}
                                                className="w-full p-3 bg-white rounded-xl border border-purple-200 focus:ring-2 focus:ring-purple-500"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {type === 'loan' && (
                                <div className="space-y-4 bg-orange-50 p-4 rounded-xl border border-orange-100">
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">Principal Amount</label>
                                            <input
                                                type="number"
                                                value={principalAmount}
                                                onChange={(e) => setPrincipalAmount(e.target.value)}
                                                className="w-full p-3 bg-white rounded-xl border border-orange-200 focus:ring-2 focus:ring-orange-500"
                                                placeholder="0.00"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">Interest Rate (%)</label>
                                            <input
                                                type="number"
                                                value={interestRate}
                                                onChange={(e) => setInterestRate(e.target.value)}
                                                className="w-full p-3 bg-white rounded-xl border border-orange-200 focus:ring-2 focus:ring-orange-500"
                                                placeholder="e.g. 10.5"
                                            />
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">Monthly EMI</label>
                                            <input
                                                type="number"
                                                value={monthlyEmi}
                                                onChange={(e) => setMonthlyEmi(e.target.value)}
                                                className="w-full p-3 bg-white rounded-xl border border-orange-200 focus:ring-2 focus:ring-orange-500"
                                                placeholder="0.00"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">EMIs Left</label>
                                            <input
                                                type="number"
                                                value={emisLeft}
                                                onChange={(e) => setEmisLeft(e.target.value)}
                                                className="w-full p-3 bg-white rounded-xl border border-orange-200 focus:ring-2 focus:ring-orange-500"
                                                placeholder="e.g. 24"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {type === 'credit' && (
                                <div className="space-y-4 bg-purple-50 p-4 rounded-xl border border-purple-100">
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 px-1">Billing Date (Month Day)</label>
                                            <select
                                                value={statementDate}
                                                onChange={(e) => setStatementDate(e.target.value)}
                                                className="w-full p-3 bg-white rounded-xl border border-purple-200 focus:ring-2 focus:ring-purple-500 text-sm"
                                            >
                                                <option value="">Select Day</option>
                                                {[...Array(31)].map((_, i) => (
                                                    <option key={i + 1} value={i + 1}>{i + 1}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-1">Due Date</label>
                                            <select
                                                value={dueDate}
                                                onChange={(e) => setDueDate(e.target.value)}
                                                className="w-full p-3 bg-white rounded-xl border border-purple-200 focus:ring-2 focus:ring-purple-500 text-sm"
                                            >
                                                <option value="">Select Day</option>
                                                {[...Array(31)].map((_, i) => (
                                                    <option key={i + 1} value={i + 1}>{i + 1}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                    <p className="text-[10px] text-purple-600">
                                        These dates help calculate your billed and due amounts based on the monthly cycle.
                                    </p>
                                </div>
                            )}

                            {type === 'credit' ? (
                                <p className="text-xs text-gray-500 bg-gray-50 rounded-xl p-3">
                                    The amount owed on a card is worked out from its transactions (billed + unbilled), so there's no balance to enter.
                                </p>
                            ) : (
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    {type === 'loan' ? 'Outstanding Balance' : (type === 'stock' || type === 'mutual-fund' ? 'Invested Amount' : 'Balance')}
                                </label>
                                <input
                                    type="number"
                                    value={balance}
                                    onChange={(e) => setBalance(e.target.value)}
                                    placeholder="0.00"
                                    className="w-full p-3 bg-gray-50 rounded-xl border-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>
                            )}

                            {(type === 'stock' || type === 'mutual-fund') && (
                                <p className="text-xs text-gray-500 bg-blue-50 rounded-xl p-3">
                                    The balance above is what you've invested. Record what it's worth now from
                                    <strong> Accounts → Investments → Update investment values</strong>; net worth uses the latest value.
                                </p>
                            )}

                            {type === 'savings' && (
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Account Number</label>
                                        <input
                                            type="text"
                                            value={accountNumber}
                                            onChange={(e) => setAccountNumber(e.target.value)}
                                            className="w-full p-3 bg-gray-50 rounded-xl border-none focus:ring-2 focus:ring-blue-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Customer ID</label>
                                        <input
                                            type="text"
                                            value={customerId}
                                            onChange={(e) => setCustomerId(e.target.value)}
                                            className="w-full p-3 bg-gray-50 rounded-xl border-none focus:ring-2 focus:ring-blue-500"
                                        />
                                    </div>
                                </div>
                            )}

                            {(type === 'stock' || type === 'mutual-fund' || type === 'other' || type === 'land') && (
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">DMAT ID</label>
                                        <input
                                            type="text"
                                            value={dmatId}
                                            onChange={(e) => setDmatId(e.target.value)}
                                            className="w-full p-3 bg-gray-50 rounded-xl border-none focus:ring-2 focus:ring-blue-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Customer ID</label>
                                        <input
                                            type="text"
                                            value={customerId}
                                            onChange={(e) => setCustomerId(e.target.value)}
                                            className="w-full p-3 bg-gray-50 rounded-xl border-none focus:ring-2 focus:ring-blue-500"
                                        />
                                    </div>
                                </div>
                            )}
                            
                            <div className="space-y-3 bg-gray-50 p-4 rounded-xl">
                                <div className="flex justify-between items-center">
                                    <label className="block text-sm font-medium text-gray-700">Subsections / Envelopes</label>
                                    <button
                                        type="button"
                                        onClick={(e) => { e.preventDefault(); setSections([...sections, { id: generateId(), name: '', amount: '' }]); }}
                                        className="text-blue-600 hover:bg-blue-100 p-1 rounded transition-colors text-sm font-medium flex items-center space-x-1"
                                    >
                                        <Plus size={16} /> <span>Add</span>
                                    </button>
                                </div>
                                {sections.length > 0 && (
                                    <div className="space-y-2">
                                        {sections.map((section, index) => (
                                            <div key={section.id} className="flex space-x-2 items-center">
                                                <input
                                                    type="text"
                                                    value={section.name}
                                                    onChange={(e) => {
                                                        const newSections = [...sections];
                                                        newSections[index] = { ...newSections[index], name: e.target.value };
                                                        setSections(newSections);
                                                    }}
                                                    placeholder="e.g. Food"
                                                    aria-label="Section name"
                                                    className="flex-1 p-2 bg-white rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 text-sm"
                                                />
                                                <input
                                                    type="number"
                                                    inputMode="decimal"
                                                    min="0"
                                                    step="0.01"
                                                    aria-label={`Amount in ${section.name || 'section'}`}
                                                    value={section.amount}
                                                    onChange={(e) => {
                                                        const newSections = [...sections];
                                                        newSections[index] = { ...newSections[index], amount: e.target.value };
                                                        setSections(newSections);
                                                    }}
                                                    placeholder="0.00"
                                                    className="w-24 p-2 bg-white rounded-lg border border-gray-200 focus:ring-2 focus:ring-blue-500 text-sm"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        const newSections = [...sections];
                                                        newSections.splice(index, 1);
                                                        setSections(newSections);
                                                    }}
                                                    className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </div>
                                        ))}
                                        {(() => {
                                            const total = sections.reduce((sum, s) => sum + (parseFloat(s.amount) || 0), 0);
                                            const bal = parseFloat(balance) || 0;
                                            const inr = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
                                            const over = type !== 'credit' && type !== 'loan' && total > bal + 0.005;
                                            return (
                                                <div className={cn('text-right text-xs font-medium pt-1', over ? 'text-rose-600' : 'text-gray-500')}>
                                                    In sections {inr(total)} of {inr(bal)}{over ? ' (more than the balance)' : ` · Unassigned ${inr(Math.max(0, bal - total))}`}
                                                </div>
                                            );
                                        })()}
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-col space-y-3 pt-2">
                                <label className="flex items-center space-x-3 cursor-pointer group">
                                    <input
                                        type="checkbox"
                                        checked={isPrimary}
                                        onChange={(e) => setIsPrimary(e.target.checked)}
                                        className="w-5 h-5 text-blue-600 rounded focus:ring-blue-500"
                                    />
                                    <span className="text-gray-900 font-medium group-active:text-blue-600 transition-colors">Set as Primary Account</span>
                                </label>

                                <label className="flex items-center space-x-3 cursor-pointer group">
                                    <input
                                        type="checkbox"
                                        checked={includeInNetWorth}
                                        onChange={(e) => setIncludeInNetWorth(e.target.checked)}
                                        className="w-5 h-5 text-blue-600 rounded focus:ring-blue-500"
                                    />
                                    <span className="text-gray-900 font-medium group-active:text-blue-600 transition-colors">Include in Net Worth / Calculations</span>
                                </label>

                                <label className="flex items-center space-x-3 cursor-pointer group">
                                    <input
                                        type="checkbox"
                                        checked={logsRequired}
                                        onChange={(e) => setLogsRequired(e.target.checked)}
                                        className="w-5 h-5 text-blue-600 rounded focus:ring-blue-500"
                                    />
                                    <span className="text-gray-900 font-medium group-active:text-blue-600 transition-colors">Logs Required for this Account</span>
                                </label>
                            </div>

                        </div>

                        <button
                            onClick={handleSave}
                            className="w-full bg-blue-600 text-white font-bold py-4 rounded-xl mt-4 shadow-lg active:scale-[0.98] transition-transform"
                        >
                            {editingId ? 'Save Changes' : 'Create Account'}
                        </button>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            {
                accountToDelete && (
                    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
                        <div className="bg-white rounded-2xl w-full max-w-sm p-6 animate-in fade-in zoom-in-95 duration-200">
                            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-red-100 mx-auto mb-4">
                                <AlertTriangle className="text-red-600" size={24} />
                            </div>

                            <h3 className="text-lg font-bold text-center mb-2">Delete Account?</h3>
                            <p className="text-sm text-gray-600 text-center mb-6">
                                Delete "{accountToDelete.name}"? Any mandates and investment logs linked to it are deleted too. This can't be undone.
                            </p>

                            <div className="flex space-x-3">
                                <button
                                    onClick={() => setAccountToDelete(null)}
                                    className="flex-1 py-3 px-4 bg-gray-100 text-gray-700 font-semibold rounded-xl hover:bg-gray-200 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleDeleteConfirm}
                                    className="flex-1 py-3 px-4 bg-red-600 text-white font-semibold rounded-xl hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
                                >
                                    Delete
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Accounts List */}
            <div className="space-y-4">
                {filteredAccounts.length === 0 ? (
                    <div className="text-center py-12 bg-white rounded-2xl border-2 border-dashed border-gray-200">
                        <div className="bg-gray-100 h-16 w-16 rounded-full flex items-center justify-center mx-auto mb-4">
                            <Wallet size={32} className="text-gray-400" />
                        </div>
                        <h3 className="text-gray-900 font-medium">No accounts found</h3>
                        <p className="text-gray-500 text-sm mt-1">
                            Tap + to add your first account
                        </p>
                    </div>
                ) : (
                    <DndContext
                        sensors={sensors}
                        collisionDetection={closestCenter}
                        onDragEnd={handleDragEnd}
                    >
                        <div className="space-y-6">
                            {sortedGroupTypes.map((type) => {
                                const accountsInGroup = groupedAccounts[type];
                                if (!accountsInGroup || accountsInGroup.length === 0) return null;
                                const groupTotal = accountsInGroup
                                    .filter(acc => acc.includeInNetWorth !== false)
                                    .reduce((sum, acc) => sum + shownValue(acc, valuations), 0);
                                // Determine the group for this account type based on activeTab
                                const group = activeTab === 'investments' ? 'investment' : 'banking';
                                const isHidden = isAccountTypeHidden(hiddenAccountTypes, type as AccountType, group);

                                return (
                                    <div key={type}>
                                        {/* Type Header */}
                                        <div className="flex justify-between items-center mb-3 ml-1">
                                            <div className="flex items-center space-x-3">
                                                <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wider">
                                                    {getTypeDisplayName(type as AccountType)}
                                                </h3>
                                                <button
                                                    onClick={() => toggleAccountTypeVisibility(type as AccountType, group)}
                                                    className={cn(
                                                        "transition-colors rounded-full p-1",
                                                        isHidden ? "text-gray-400 hover:text-gray-600" : "text-blue-600 hover:text-blue-700"
                                                    )}
                                                    title={isHidden ? "Include in Net Worth" : "Exclude from Net Worth"}
                                                >
                                                    {isHidden ? (
                                                        <ToggleLeft size={24} />
                                                    ) : (
                                                        <ToggleRight size={24} />
                                                    )}
                                                </button>
                                            </div>
                                            <span className={cn(
                                                "text-[15px] font-extrabold px-3 py-1.5 rounded-xl border shadow-sm transition-all",
                                                type === 'credit' ? "text-purple-700 bg-purple-50 border-purple-100" :
                                                    type === 'cash' ? "text-green-700 bg-green-50 border-green-100" :
                                                        type === 'loan' ? "text-orange-700 bg-orange-50 border-orange-100" :
                                                            type === 'savings' ? "text-teal-700 bg-teal-50 border-teal-100" :
                                                                "text-blue-700 bg-blue-50 border-blue-100"
                                            )}>
                                                {isAccountsBalanceHidden
                                                    ? '•••••'
                                                    : formatCurrency(
                                                        type === 'credit'
                                                            ? accountsInGroup
                                                                .filter(acc => acc.includeInNetWorth !== false)
                                                                .reduce((total, acc) => {
                                                                    const stats = getCreditCardStats(acc.id);
                                                                    return total + stats.billed + stats.unbilled;
                                                                }, 0)
                                                            : groupTotal
                                                    )
                                                }
                                            </span>
                                        </div>

                                        {/* Accounts in this type */}
                                        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                                            <SortableContext items={accountsInGroup} strategy={verticalListSortingStrategy}>
                                                {accountsInGroup.map((acc) => {
                                                    const isSelected = selectedAccounts.has(acc.id);
                                                    const creditStats = acc.type === 'credit' ? getCreditCardStats(acc.id) : undefined;
                                                    const spentAmount = creditStats
                                                        ? creditStats.billed + creditStats.unbilled
                                                        : acc.balance;

                                                    return (
                                                        <SortableAccountItem
                                                            key={acc.id}
                                                            account={acc}
                                                            isSelectMode={isSelectMode}
                                                            isSelected={isSelected}
                                                            toggleSelectAccount={toggleSelectAccount}
                                                            navigate={navigate}
                                                            isBalanceHidden={isAccountsBalanceHidden}
                                                            formatCurrency={formatCurrency}
                                                            spentAmount={spentAmount}
                                                            creditStats={creditStats}
                                                            valuation={valuations.get(acc.id)}
                                                        />
                                                    );
                                                })}
                                            </SortableContext>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </DndContext>
                )}
            </div>

            {/* Bulk Action Bar */}
            {
                isSelectMode && selectedAccounts.size > 0 && (
                    <div className="fixed bottom-20 left-0 right-0 bg-white border-t border-gray-200 p-4 shadow-lg z-40">
                        <div className="max-w-2xl mx-auto flex items-center justify-between">
                            <p className="text-sm font-medium text-gray-700">
                                {selectedAccounts.size} account{selectedAccounts.size > 1 ? 's' : ''} selected
                            </p>
                            <button
                                onClick={handleBulkDelete}
                                className="px-6 py-2 bg-red-600 text-white font-semibold rounded-lg hover:bg-red-700 transition-colors shadow-md flex items-center space-x-2"
                            >
                                <Trash2 size={18} />
                                <span>Delete Selected</span>
                            </button>
                        </div>
                    </div>
                )
            }
        </div >
    );
}
