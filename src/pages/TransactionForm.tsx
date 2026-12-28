import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useFinanceStore } from '../store/useFinanceStore';
import { useNumberKeys } from '../hooks/useNumberKeys';
import { useShallow } from 'zustand/react/shallow';
import { type Transaction, type TransactionType } from '../types';
import { ArrowLeft, ChevronDown, Check, Trash2, Copy } from 'lucide-react';
import { recentChoices } from '../lib/quickEntry';
import { db } from '../lib/db';
import { cn, generateId, formatCurrency } from '../lib/utils';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { shrinkImage } from '../lib/image';

export function TransactionForm() {
    const navigate = useNavigate();
    const { id } = useParams();
    const [searchParams] = useSearchParams();
    const { accounts, categories, events, addTransaction, editTransaction, transactions, deleteTransaction, restoreTransaction, showNotice, incomeIncludedAccountTypes, expenseIncludedAccountTypes, activeEventId } = useFinanceStore(useShallow((s) => ({ accounts: s.accounts, categories: s.categories, events: s.events, addTransaction: s.addTransaction, editTransaction: s.editTransaction, transactions: s.transactions, deleteTransaction: s.deleteTransaction, restoreTransaction: s.restoreTransaction, showNotice: s.showNotice, incomeIncludedAccountTypes: s.incomeIncludedAccountTypes, expenseIncludedAccountTypes: s.expenseIncludedAccountTypes, activeEventId: s.activeEventId })));

    const [amount, setAmount] = useState('0');
    const [type, setType] = useState<TransactionType>('expense');
    const [selectedAccountId, setSelectedAccountId] = useState('');
    const [toAccountId, setToAccountId] = useState('');
    const [selectedCategory, setSelectedCategory] = useState(() => {
        const sorted = categories.slice().sort((a, b) => a.name.localeCompare(b.name));
        return sorted.find(c => c.type === 'expense')?.id || categories[0]?.id || '';
    });
    const [sectionId, setSectionId] = useState<string>('');
    const [toSectionId, setToSectionId] = useState<string>('');
    const [selectedEventId, setSelectedEventId] = useState<string>('');
    const [note, setNote] = useState(() => {
        const sorted = categories.slice().sort((a, b) => a.name.localeCompare(b.name));
        const initCat = sorted.find(c => c.type === 'expense') || categories[0];
        return initCat?.defaultNote || '';
    });
    const [transactionDate, setTransactionDate] = useState(() => {
        const d = new Date();
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    });
    const [excludeFromBalance, setExcludeFromBalance] = useState(false);
    const [isBillPayment, setIsBillPayment] = useState(false);
    const [isAdjustment, setIsAdjustment] = useState(false);
    const [isRefundEntry, setIsRefundEntry] = useState(false);
    // A refund is income whose category is the EXPENSE category it gives money back for
    const categoryType: TransactionType = type === 'income' && isRefundEntry ? 'expense' : type;
    const [isEditing, setIsEditing] = useState(false);
    const [showKeypad, setShowKeypad] = useState(false);
    const [billImage, setBillImage] = useState<string | undefined>(undefined);
    const [billLoading, setBillLoading] = useState(false);
    const [showFullBill, setShowFullBill] = useState(false);
    const [isSaved, setIsSaved] = useState(false);
    const [initialValues, setInitialValues] = useState<{
        amount: string;
        note: string;
        accountId: string;
        toAccountId: string;
        type: TransactionType;
        category: string;
        date: string;
        billImage?: string;
    } | null>(null);

    // Track whether the form has unsaved user input
    const hasUnsavedChanges = useMemo(() => {
        if (isSaved) return false;
        // For new transactions: dirty if user entered an amount, custom note, or bill
        if (!isEditing) {
            const currentCat = categories.find(c => c.id === selectedCategory);
            const isAutoNote = currentCat?.defaultNote && note.trim() === currentCat.defaultNote.trim();
            const hasCustomNote = note.trim() !== '' && !isAutoNote;
            return amount !== '0' || hasCustomNote || !!billImage;
        }
        // For editing: dirty if anything changed from initial loaded values
        if (!initialValues) return false;
        return (
            amount !== initialValues.amount ||
            note !== initialValues.note ||
            type !== initialValues.type ||
            selectedAccountId !== initialValues.accountId ||
            toAccountId !== initialValues.toAccountId ||
            selectedCategory !== initialValues.category ||
            transactionDate !== initialValues.date ||
            billImage !== initialValues.billImage
        );
    }, [amount, note, billImage, isEditing, isSaved, initialValues, type, selectedAccountId, toAccountId, selectedCategory, transactionDate, categories]);

    const { markAsSaved } = useUnsavedChanges(hasUnsavedChanges);

    const getVisibleAccounts = useCallback((currentType: TransactionType) => {
        let list = accounts;
        if (currentType !== 'transfer') {
            const includedTypes = currentType === 'income'
                ? incomeIncludedAccountTypes
                : expenseIncludedAccountTypes;

            list = accounts.filter(acc =>
                !includedTypes || includedTypes.includes(acc.type)
            );
        }
        return list.slice().sort((a, b) => a.name.localeCompare(b.name));
    }, [accounts, incomeIncludedAccountTypes, expenseIncludedAccountTypes]);

    const loadedTxIdRef = useRef<string | null>(null);

    // "Duplicate": a new transaction pre-filled from an existing one (dated today, no bill photo)
    const duplicatedFromRef = useRef<string | null>(null);
    useEffect(() => {
        const fromId = searchParams.get('from');
        if (id || !fromId || duplicatedFromRef.current === fromId) return;
        const source = transactions.find(t => t.id === fromId);
        if (!source) return;
        duplicatedFromRef.current = fromId;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- copy the original once it arrives (Duplicate)
        setType(source.type);
        setAmount(String(source.amount));
        setSelectedAccountId(source.accountId);
        setToAccountId(source.toAccountId || '');
        setSectionId(source.sectionId || '');
        setToSectionId(source.toSectionId || '');
        const category = categories.find(c => c.name === source.category && c.type === (source.type === 'income' && source.isRefund ? 'expense' : source.type));
        if (category) setSelectedCategory(category.id);
        setSelectedEventId(source.eventId || '');
        setNote(source.note || '');
        setExcludeFromBalance(!!source.excludeFromBalance);
        setIsBillPayment(source.isBillPayment !== false);
        setIsAdjustment(!!source.isAdjustment);
        setIsRefundEntry(!!source.isRefund);
    }, [id, searchParams, transactions, categories]);

    // Accounts and categories used most recently for this type, offered as one-tap choices
    const recent = useMemo(() => recentChoices(transactions, categoryType), [transactions, categoryType]);

    // Load existing transaction for editing once per transaction id
    useEffect(() => {
        if (!id) {
            loadedTxIdRef.current = null;
            return;
        }

        if (loadedTxIdRef.current === id) return;

        const transaction = transactions.find(t => t.id === id);
        if (transaction) {
            loadedTxIdRef.current = id;
            // eslint-disable-next-line react-hooks/set-state-in-effect -- load the saved transaction once it arrives from the database
            setAmount(transaction.amount.toString());
            setType(transaction.type);
            setSelectedAccountId(transaction.accountId);
            if (transaction.type === 'transfer') {
                setToAccountId(transaction.toAccountId || '');
            }
            const category = categories.find(c => c.name === transaction.category && c.type === (transaction.type === 'income' && transaction.isRefund ? 'expense' : transaction.type))
                ?? categories.find(c => c.name === transaction.category);
            const categoryId = category ? category.id : (categories[0]?.id || '');
            setSelectedCategory(categoryId);
            setSectionId(transaction.sectionId || '');
            setToSectionId(transaction.toSectionId || '');
            setSelectedEventId(transaction.eventId || '');
            setNote(transaction.note || '');
            let formattedDate = '';
            if (transaction.date) {
                const d = new Date(transaction.date);
                const year = d.getFullYear();
                const month = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                formattedDate = `${year}-${month}-${day}`;
            } else {
                const d = new Date();
                const year = d.getFullYear();
                const month = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                formattedDate = `${year}-${month}-${day}`;
            }
            setTransactionDate(formattedDate);
            setExcludeFromBalance(!!transaction.excludeFromBalance);
            // Unset counts as a bill payment in card calculations, so load it as ON (not false)
            setIsBillPayment(transaction.isBillPayment !== false);
            setIsAdjustment(!!transaction.isAdjustment);
            setIsRefundEntry(!!transaction.isRefund);
            setBillImage(transaction.billImage);
            setIsEditing(true);
            // The photo is stored separately: fetch it, and don't allow saving until it's here
            // (saving without it would remove it)
            if (!transaction.billImage && transaction.hasBill) {
                setBillLoading(true);
                db.bills.get(transaction.id)
                    .then((bill) => {
                        setBillImage(bill?.image);
                        setInitialValues((v) => v && { ...v, billImage: bill?.image });
                    })
                    .catch((error) => console.error('Could not load the bill photo:', error))
                    .finally(() => setBillLoading(false));
            }
            setInitialValues({
                amount: transaction.amount.toString(),
                note: transaction.note || '',
                accountId: transaction.accountId,
                toAccountId: transaction.type === 'transfer' ? (transaction.toAccountId || '') : '',
                type: transaction.type,
                category: categoryId,
                date: formattedDate,
                billImage: transaction.billImage,
            });
        }
    }, [id, transactions, categories]);

    // Pre-fill defaults for NEW transactions only
    // New transactions go to the "current" event (e.g. the place you're at) unless a link chose one.
    // Done once, so choosing "None" afterwards isn't overridden.
    const eventPrefilledRef = useRef(false);
    useEffect(() => {
        if (id || eventPrefilledRef.current || searchParams.get('eventId') || searchParams.get('from')) return;
        const current = events.find(e => e.id === activeEventId);
        if (!current || current.kind === 'summary') return;
        if (current.endDate) {
            const end = new Date(current.endDate);
            end.setHours(23, 59, 59, 999);
            if (end < new Date()) return;
        }
        eventPrefilledRef.current = true;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- preselect the running event once
        setSelectedEventId(current.id);
    }, [id, activeEventId, events, searchParams]);

    useEffect(() => {
        if (id) return; // Don't run auto-selection logic if editing
        if (searchParams.get('from')) return; // a duplicate keeps the original's account and category

        // Pre-fill from URL params
        const eventIdParam = searchParams.get('eventId');
        const accountIdParam = searchParams.get('accountId');

        // eslint-disable-next-line react-hooks/set-state-in-effect -- defaults from the link or the first account
        if (eventIdParam) setSelectedEventId(eventIdParam);

        // Final account selection logic for NEW transactions
        const currentVisible = getVisibleAccounts(type);
        if (accountIdParam) {
            setSelectedAccountId(accountIdParam);
        } else if (currentVisible.length > 0 && (!selectedAccountId || !currentVisible.some(a => a.id === selectedAccountId))) {
            setSelectedAccountId(currentVisible[0].id);
        }

        // Final category selection logic for NEW transactions
        const sortedCategories = categories.slice().sort((a, b) => a.name.localeCompare(b.name));
        const activeCategoryObj = categories.find(c => c.id === selectedCategory);
        if (!selectedCategory || !activeCategoryObj || activeCategoryObj.type !== categoryType) {
            const firstValidCategory = sortedCategories.find(c => c.type === categoryType);
            if (firstValidCategory) {
                setSelectedCategory(firstValidCategory.id);
                setNote(prevNote => {
                    if (!prevNote.trim() && firstValidCategory.defaultNote) {
                        return firstValidCategory.defaultNote.trim();
                    }
                    return prevNote;
                });
            } else {
                setSelectedCategory('');
            }
        }
    }, [id, searchParams, type, categoryType, getVisibleAccounts, categories, selectedAccountId, selectedCategory]);

    const visibleAccounts = getVisibleAccounts(type);

    // Ensure selected account is visible in dropdown (for editing historical data or deep links)
    const accountsToList = (isEditing && selectedAccountId && !visibleAccounts.find(a => a.id === selectedAccountId))
        ? [accounts.find(a => a.id === selectedAccountId)!].concat(visibleAccounts).filter(Boolean)
        : visibleAccounts;

    const handleCategoryChange = (newCatId: string) => {
        const nextCategory = categories.find(c => c.id === newCatId);
        setSelectedCategory(newCatId);

        const nextDefaultNote = nextCategory?.defaultNote?.trim() || '';

        if (!isEditing) {
            setNote(nextDefaultNote);
        } else {
            const prevCategory = categories.find(c => c.id === selectedCategory);
            const noteTrimmed = note.trim();
            const prevDefaultNote = prevCategory?.defaultNote?.trim();

            if (!noteTrimmed || (prevDefaultNote && noteTrimmed === prevDefaultNote)) {
                setNote(nextDefaultNote);
            }
        }
    };

    const handleTypeChange = (newType: TransactionType) => {
        setType(newType);

        // Validate Account
        const newVisible = getVisibleAccounts(newType);
        // If current selected account is not valid for new type, switch it.
        if (selectedAccountId && !newVisible.find(a => a.id === selectedAccountId)) {
            if (newVisible.length > 0) {
                setSelectedAccountId(newVisible[0].id);
                setSectionId('');
            } else {
                setSelectedAccountId('');
                setSectionId('');
            }
        } else if (!selectedAccountId && newVisible.length > 0) {
            setSelectedAccountId(newVisible[0].id);
            setSectionId('');
        }

        // Validate Category
        // Always reset category to valid one for new type unless it matches
        const sortedCategories = categories.slice().sort((a, b) => a.name.localeCompare(b.name));
        const currentCategory = categories.find(c => c.id === selectedCategory);
        let nextCatId = selectedCategory;
        if (currentCategory && currentCategory.type !== newType) {
            const firstValidCategory = sortedCategories.find(c => c.type === newType);
            nextCatId = firstValidCategory ? firstValidCategory.id : '';
        } else if (!selectedCategory) {
            const firstValidCategory = sortedCategories.find(c => c.type === newType);
            if (firstValidCategory) {
                nextCatId = firstValidCategory.id;
            }
        }

        if (nextCatId !== selectedCategory) {
            handleCategoryChange(nextCatId);
        }
    };

    // Keypad logic
    const handleNumberClick = (num: string) => {
        if (amount === '0' && num !== '.') {
            setAmount(num);
        } else {
            if (num === '.' && amount.includes('.')) return;
            // Limit decimal places to 2
            if (amount.includes('.') && amount.split('.')[1].length >= 2) return;
            setAmount(prev => prev + num);
        }
    };

    const [showSuccess, setShowSuccess] = useState(false);

    const monthlyCategorySpending = useMemo(() => {
        if (type !== 'expense' || !selectedCategory) return { total: 0, cc: 0 };
        const category = categories.find(c => c.id === selectedCategory);
        if (!category) return { total: 0, cc: 0 };

        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

        return transactions
            .filter(t =>
                t.type === 'expense' &&
                t.category === category.name &&
                new Date(t.date) >= startOfMonth &&
                t.id !== id
            )
            .reduce((acc, t) => {
                acc.total += t.amount;
                const account = accounts.find(a => a.id === t.accountId);
                if (account?.type === 'credit') acc.cc += t.amount;
                return acc;
            }, { total: 0, cc: 0 });
    }, [transactions, selectedCategory, type, id, categories, accounts]);

    const activeCategory = categories.find(c => c.id === selectedCategory);
    const selectedAccount = accounts.find(a => a.id === selectedAccountId);
    const targetAccount = accounts.find(a => a.id === toAccountId);
    const isCreditCard = selectedAccount?.type === 'credit';
    const isLoanAccount = selectedAccount?.type === 'loan';
    const isToCreditCard = targetAccount?.type === 'credit';
    const isBalanceRestricted = !isCreditCard && !isLoanAccount;

    const existingTransaction = useMemo(() => {
        return isEditing && id ? transactions.find(t => t.id === id) : null;
    }, [isEditing, id, transactions]);

    const availableBalance = useMemo(() => {
        if (!selectedAccount || !isBalanceRestricted) return Infinity;

        // Account base balance (revert previous expense if editing this account)
        let accBal = selectedAccount.balance;
        const revertsOld = !!existingTransaction && !existingTransaction.excludeFromBalance &&
            (existingTransaction.type === 'expense' || existingTransaction.type === 'transfer') &&
            existingTransaction.accountId === selectedAccountId;
        if (revertsOld) {
            accBal += existingTransaction.amount;
        }

        // Section balance if a section is selected
        if (sectionId && selectedAccount.sections) {
            const selectedSection = selectedAccount.sections.find(s => s.id === sectionId);
            if (selectedSection) {
                let secBal = selectedSection.amount;
                if (revertsOld && existingTransaction.sectionId === sectionId) {
                    secBal += existingTransaction.amount;
                }
                return Math.min(accBal, secBal);
            }
        }

        return accBal;
    }, [selectedAccount, isBalanceRestricted, existingTransaction, selectedAccountId, sectionId]);

    // Money in the account that isn't in any section (what "no section" spends)
    const unassigned = useMemo(() => {
        if (!selectedAccount?.sections?.length || !isBalanceRestricted) return undefined;
        const inSections = selectedAccount.sections.reduce((sum, sec) => sum + sec.amount, 0);
        let free = selectedAccount.balance - inSections;
        const old = existingTransaction;
        if (old && !old.excludeFromBalance && !old.sectionId && old.accountId === selectedAccountId && (old.type === 'expense' || old.type === 'transfer')) free += old.amount;
        return Math.max(0, Math.round(free * 100) / 100);
    }, [selectedAccount, isBalanceRestricted, existingTransaction, selectedAccountId]);

    const parsedAmount = parseFloat(amount || '0');
    // Transfers out are limited by the balance too, not only expenses
    const isOverBalance = (type === 'expense' || type === 'transfer') && !excludeFromBalance && isBalanceRestricted && parsedAmount > availableBalance;

    const isOverLimit = type === 'expense' && (
        (activeCategory?.limit && (monthlyCategorySpending.total + parsedAmount) > activeCategory.limit) ||
        (isCreditCard && activeCategory?.ccLimit && (monthlyCategorySpending.cc + parsedAmount) > activeCategory.ccLimit)
    );

    const isOverCCLimit = isCreditCard && activeCategory?.ccLimit && (monthlyCategorySpending.cc + parsedAmount) > activeCategory.ccLimit;

    const handleDelete = () => {
        if (amount.length === 1) {
            setAmount('0');
        } else {
            setAmount(prev => prev.slice(0, -1));
        }
    };

    // Type the amount on a keyboard, with or without the pad open, unless a text box is in use
    const isLocked = useFinanceStore((st) => st.isLocked);
    useNumberKeys({
        onNumber: handleNumberClick,
        onDelete: handleDelete,
        onDone: showKeypad ? () => setShowKeypad(false) : undefined,
        decimal: true,
        enabled: !isLocked && !showFullBill,
        always: showKeypad,
    });

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = ''; // so the same file can be picked again
        if (!file) return;
        if (file.size > 20 * 1024 * 1024) {
            alert('That photo is larger than 20 MB. Please choose a smaller one.');
            return;
        }
        try {
            setBillImage(await shrinkImage(file));
        } catch {
            alert("That file couldn't be read as a photo. Try a JPG or PNG.");
        }
    };

    // Editing keeps the transaction's original time of day (it used to be reset to "now" on every save,
    // which reordered transactions and could move one across a card statement boundary).
    const buildTransactionDate = () => {
        const original = isEditing ? existingTransaction?.date : undefined;
        const time = original
            ? new Date(original).toTimeString().slice(0, 8)
            : new Date().toTimeString().slice(0, 8);
        return new Date(transactionDate + 'T' + time).toISOString();
    };

    const handleSubmit = (addAnother = false) => {
        const value = parseFloat(amount);
        if (value <= 0) return;
        if (!selectedAccountId) {
            alert("Please create an account first!"); // Simple validation
            return;
        }
        if (isOverBalance) {
            alert(`Amount exceeds the available balance of ${formatCurrency(availableBalance)}.`);
            return;
        }
        if (type === 'transfer') {
            if (!toAccountId) {
                alert("Please select a destination account!");
                return;
            }
            if (toAccountId === selectedAccountId && (!sectionId || !toSectionId || sectionId === toSectionId)) {
                alert(sectionId && sectionId === toSectionId ? 'Choose two different sections.' : 'To move money inside one account, choose the section it comes from and the section it goes to.');
                return;
            }
        }

        const categoryName = type === 'transfer'
            ? 'Transfer'
            : (categories.find(c => c.id === selectedCategory)?.name || 'Uncategorized');

        const transactionData: Transaction = {
            id: isEditing && id ? id : generateId(),
            accountId: selectedAccountId,
            toAccountId: type === 'transfer' ? toAccountId : undefined,
            amount: value,
            type,
            category: categoryName,
            date: buildTransactionDate(),
            note,
            eventId: selectedEventId || undefined,
            sectionId: sectionId || undefined,
            toSectionId: type === 'transfer' && toSectionId ? toSectionId : undefined,
            excludeFromBalance,
            isBillPayment: type === 'transfer' && isToCreditCard ? isBillPayment : undefined,
            isAdjustment: type === 'expense' && isCreditCard ? isAdjustment : undefined,
            isRefund: type === 'income' && isRefundEntry ? true : undefined,
            billImage: type !== 'transfer' ? billImage : undefined
        };

        const result = isEditing && id ? editTransaction(id, transactionData) : addTransaction(transactionData);
        if (!result.ok) {
            // Nothing was saved: say why instead of showing "saved"
            alert(result.error);
            return;
        }

        if (isEditing && id) {
            setInitialValues({
                amount: value.toString(),
                note,
                accountId: selectedAccountId,
                toAccountId: type === 'transfer' ? toAccountId : '',
                type,
                category: selectedCategory,
                date: transactionDate,
                billImage: type !== 'transfer' ? billImage : undefined,
            });
        } else if (!addAnother) {
            // Plain "Save": done, go back to where the transaction was started
            markAsSaved();
            setIsSaved(true);
            navigate(-1);
            return;
        } else {
            setAmount('0');
            setBillImage(undefined);
        }

        setIsSaved(true);
        setShowSuccess(true);
        setTimeout(() => setShowSuccess(false), 3000);
    };

    const handleDeleteTransaction = () => {
        const deleted = transactions.find(t => t.id === id);
        if (id && deleted && confirm('Delete this transaction?')) {
            const result = deleteTransaction(id);
            if (!result.ok) {
                alert(result.error);
                return;
            }
            markAsSaved();
            setIsSaved(true);
            navigate(-1);
            showNotice('info', 'Transaction deleted.', {
                label: 'Undo',
                run: () => {
                    const restored = restoreTransaction(deleted, billImage);
                    if (!restored.ok) alert(restored.error);
                },
            });
        }
    };

    return (
        <div className="flex flex-col h-screen bg-white pb-20 overflow-y-auto no-scrollbar">
            {/* Header */}
            <header className="flex items-center justify-between p-4 sticky top-0 bg-white z-10">
                <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-600">
                    <ArrowLeft size={24} />
                </button>
                <div className="flex bg-gray-100 rounded-lg p-1">
                    <button
                        onClick={() => handleTypeChange('expense')}
                        className={cn("px-4 py-1.5 rounded-md text-sm font-medium transition-colors", type === 'expense' ? "bg-white text-gray-900 shadow-sm" : "text-gray-500")}
                    >
                        Expense
                    </button>
                    <button
                        onClick={() => handleTypeChange('income')}
                        className={cn("px-4 py-1.5 rounded-md text-sm font-medium transition-colors", type === 'income' ? "bg-white text-gray-900 shadow-sm" : "text-gray-500")}
                    >
                        Income
                    </button>
                    <button
                        onClick={() => handleTypeChange('transfer')}
                        className={cn("px-4 py-1.5 rounded-md text-sm font-medium transition-colors", type === 'transfer' ? "bg-white text-gray-900 shadow-sm" : "text-gray-500")}
                    >
                        Transfer
                    </button>
                </div>
                {isEditing ? (
                    <div className="flex items-center -mr-2">
                        <button
                            onClick={() => navigate(`/add?from=${encodeURIComponent(id!)}`)}
                            className="p-2 text-gray-600"
                            aria-label="Duplicate as a new transaction"
                            title="Duplicate"
                        >
                            <Copy size={22} />
                        </button>
                        <button onClick={handleDeleteTransaction} className="p-2 text-red-500" aria-label="Delete transaction">
                            <Trash2 size={24} />
                        </button>
                    </div>
                ) : (
                    <div className="w-10" />
                )}
            </header>

            {/* Amount Display */}
            <div className="flex-shrink-0 flex flex-col justify-center items-center p-6">
                <p className="text-gray-400 font-medium mb-2">Amount</p>
                <div
                    onClick={() => setShowKeypad(true)}
                    className={cn(
                        "text-5xl font-bold tracking-tight flex items-center cursor-pointer hover:opacity-80 transition-opacity decoration-blue-500 underline decoration-2 underline-offset-8 decoration-dashed",
                        isOverBalance ? "text-red-600 decoration-red-500" : "text-gray-900"
                    )}
                >
                    <span className={cn("text-3xl mr-1", isOverBalance ? "text-red-400" : "text-gray-400")}>₹</span>
                    {amount}
                </div>
                {isOverBalance && (
                    <div className="mt-4 px-4 py-2 border rounded-lg flex items-center space-x-2 animate-in fade-in zoom-in duration-200 bg-red-50 border-red-200">
                        <div className="w-2 h-2 rounded-full animate-pulse bg-red-500 flex-shrink-0" />
                        <p className="text-[11px] font-bold uppercase tracking-tight text-red-700">
                            Amount exceeds available balance of {formatCurrency(availableBalance)}
                        </p>
                    </div>
                )}
                {isOverLimit && activeCategory && (
                    <div className={cn(
                        "mt-4 px-4 py-2 border rounded-lg flex items-center space-x-2 animate-in fade-in zoom-in duration-200",
                        isOverCCLimit ? "bg-indigo-50 border-indigo-100" : "bg-orange-50 border-orange-100"
                    )}>
                        <div className={cn(
                            "w-2 h-2 rounded-full animate-pulse",
                            isOverCCLimit ? "bg-indigo-500" : "bg-orange-500"
                        )} />
                        <p className={cn(
                            "text-[11px] font-bold uppercase tracking-tight",
                            isOverCCLimit ? "text-indigo-700" : "text-orange-700"
                        )}>
                            Warning: Exceeds {activeCategory.name} {isOverCCLimit ? 'CC' : 'global'} limit of ₹{new Intl.NumberFormat('en-IN').format(isOverCCLimit ? activeCategory.ccLimit! : activeCategory.limit!)}
                        </p>
                    </div>
                )}
            </div>

            {/* Form Fields */}
            <div className="px-4 space-y-3 mb-6">
                {/* Account Select */}
                <div className="bg-gray-50 p-4 rounded-xl space-y-1">
                    <div className="flex items-center justify-between">
                        <span className="text-gray-500 text-sm font-medium">Account</span>
                        <div className="relative">
                            <select
                                value={selectedAccountId}
                                onChange={(e) => {
                                    setSelectedAccountId(e.target.value);
                                    setSectionId('');
                                }}
                                className="appearance-none bg-transparent font-medium text-gray-900 pr-8 text-right focus:outline-none cursor-pointer"
                            >
                                {accountsToList
                                    .slice()
                                    .sort((a, b) => a.name.localeCompare(b.name))
                                    .map(acc => (
                                        <option key={acc.id} value={acc.id}>
                                            {acc.name}
                                        </option>
                                    ))}
                            </select>
                            <ChevronDown size={16} className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                        </div>
                    </div>
                    {!isEditing && (() => {
                        const choices = recent.accountIds.map(rid => accountsToList.find(a => a.id === rid)).filter(Boolean) as typeof accountsToList;
                        return choices.length > 1 ? (
                            <div className="flex gap-2 overflow-x-auto no-scrollbar pt-1" aria-label="Recent accounts">
                                {choices.map(acc => (
                                    <button key={acc.id} type="button" onClick={() => { setSelectedAccountId(acc.id); setSectionId(''); }}
                                        className={cn("px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap", selectedAccountId === acc.id ? "bg-blue-50 border-blue-300 text-blue-700" : "bg-white border-gray-200 text-gray-600")}>
                                        {acc.name}
                                    </button>
                                ))}
                            </div>
                        ) : null;
                    })()}
                    {selectedAccount && isBalanceRestricted && (
                        <div className="flex justify-between items-center pt-1 border-t border-gray-200/60 text-xs">
                            <span className="text-gray-400">Available Balance</span>
                            <span className={cn(
                                "font-semibold",
                                availableBalance <= 0 ? "text-red-500" : "text-gray-700"
                            )}>
                                {formatCurrency(availableBalance)}
                            </span>
                        </div>
                    )}
                </div>

                {/* Section Select */}
                {selectedAccount?.sections && selectedAccount.sections.length > 0 && (
                    <div className="flex items-center justify-between bg-gray-50 p-4 rounded-xl animate-in fade-in zoom-in duration-200">
                        <span className="text-gray-500 text-sm font-medium">Section</span>
                        <div className="relative">
                            <select
                                value={sectionId}
                                onChange={(e) => setSectionId(e.target.value)}
                                className="appearance-none bg-transparent font-medium text-gray-900 pr-8 text-right focus:outline-none cursor-pointer"
                            >
                                <option value="">{unassigned !== undefined ? `Not in a section (${formatCurrency(unassigned)})` : 'None'}</option>
                                {selectedAccount.sections.map(sec => (
                                    <option key={sec.id} value={sec.id}>{sec.name} ({formatCurrency(sec.amount)})</option>
                                ))}
                            </select>
                            <ChevronDown size={16} className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                        </div>
                    </div>
                )}

                {!sectionId && unassigned !== undefined && !excludeFromBalance && (type === 'expense' || type === 'transfer') && parsedAmount > unassigned + 0.005 && (
                    <p className="-mt-2 px-1 text-[11px] font-medium text-amber-700">
                        Only {formatCurrency(unassigned)} of this account isn't in a section. Choose the section this comes from, so the sections stay right.
                    </p>
                )}

                {/* Category Select OR To Account Select */}
                {type === 'transfer' ? (
                    <div className="flex items-center justify-between bg-gray-50 p-4 rounded-xl">
                        <span className="text-gray-500 text-sm font-medium">To Account</span>
                        <div className="relative">
                            <select
                                value={toAccountId}
                                onChange={(e) => { setToAccountId(e.target.value); setToSectionId(''); }}
                                className="appearance-none bg-transparent font-medium text-gray-900 pr-8 text-right focus:outline-none"
                            >
                                <option value="" disabled>Select Account</option>
                                {accounts
                                    // The same account only to move money between its sections
                                    .filter(acc => acc.id !== selectedAccountId || ((acc.sections?.length ?? 0) >= 2 && acc.type !== 'credit' && acc.type !== 'loan'))
                                    .sort((a, b) => a.name.localeCompare(b.name))
                                    .map(acc => (
                                        <option key={acc.id} value={acc.id}>{acc.id === selectedAccountId ? `${acc.name} (another section)` : acc.name}</option>
                                    ))}
                            </select>
                            <ChevronDown size={16} className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                        </div>
                    </div>
                ) : null}

                {/* Destination section (transfers into an account with sections) */}
                {type === 'transfer' && targetAccount?.sections && targetAccount.sections.length > 0 && (
                    <div className="flex items-center justify-between bg-gray-50 p-4 rounded-xl animate-in fade-in zoom-in duration-200">
                        <span className="text-gray-500 text-sm font-medium">To Section</span>
                        <div className="relative">
                            <select
                                value={toSectionId}
                                onChange={(e) => setToSectionId(e.target.value)}
                                className="appearance-none bg-transparent font-medium text-gray-900 pr-8 text-right focus:outline-none cursor-pointer"
                            >
                                <option value="">None</option>
                                {targetAccount.sections.filter(sec => targetAccount.id !== selectedAccountId || sec.id !== sectionId).map(sec => (
                                    <option key={sec.id} value={sec.id}>{sec.name} ({formatCurrency(sec.amount)})</option>
                                ))}
                            </select>
                            <ChevronDown size={16} className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                        </div>
                    </div>
                )}

                {type !== 'transfer' ? (
                    <div className="bg-gray-50 p-4 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-gray-500 text-sm font-medium">Category</span>
                        <div className="relative">
                            <select
                                value={selectedCategory}
                                onChange={(e) => handleCategoryChange(e.target.value)}
                                className="appearance-none bg-transparent font-medium text-gray-900 pr-8 text-right focus:outline-none cursor-pointer"
                            >
                                {categories
                                    .filter(cat => cat.type === categoryType)
                                    .sort((a, b) => a.name.localeCompare(b.name))
                                    .map(cat => (
                                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                                    ))
                                }
                            </select>
                            <ChevronDown size={16} className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                        </div>
                    </div>
                    {!isEditing && (() => {
                        const choices = recent.categoryNames.map(n => categories.find(c => c.name === n && c.type === categoryType)).filter(Boolean) as typeof categories;
                        return choices.length > 1 ? (
                            <div className="flex gap-2 overflow-x-auto no-scrollbar" aria-label="Recent categories">
                                {choices.map(cat => (
                                    <button key={cat.id} type="button" onClick={() => handleCategoryChange(cat.id)}
                                        className={cn("px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap", selectedCategory === cat.id ? "bg-blue-50 border-blue-300 text-blue-700" : "bg-white border-gray-200 text-gray-600")}>
                                        {cat.name}
                                    </button>
                                ))}
                            </div>
                        ) : null;
                    })()}
                    </div>
                ) : null}

                {/* Bill Payment Toggle for CC Transfers */}
                {type === 'transfer' && isToCreditCard && (
                    <div className="bg-purple-50/50 border border-purple-100 p-4 rounded-2xl">
                        <div className="flex items-center justify-between">
                            <div className="flex flex-col">
                                <span className="text-purple-900 text-sm font-bold">Bill Payment</span>
                                <span className="text-purple-600 text-[11px] font-medium leading-tight">Mark this as a credit card bill payment</span>
                            </div>
                            <button
                                onClick={() => setIsBillPayment(!isBillPayment)}
                                className={cn(
                                    "relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none",
                                    isBillPayment ? "bg-purple-600" : "bg-gray-200"
                                )}
                            >
                                <span
                                    className={cn(
                                        "inline-block h-4 w-4 transform rounded-full bg-white transition-transform",
                                        isBillPayment ? "translate-x-6" : "translate-x-1"
                                    )}
                                />
                            </button>
                        </div>
                    </div>
                )}

                {/* Adjustment Transaction Toggle for CC Expenses */}
                {type === 'expense' && isCreditCard && (
                    <div className="bg-amber-50/50 border border-amber-100 p-4 rounded-2xl">
                        <div className="flex items-center justify-between">
                            <div className="flex flex-col">
                                <span className="text-amber-900 text-sm font-bold">Adjustment Transaction</span>
                                <span className="text-amber-600 text-[11px] font-medium leading-tight">Add this charge to the billed amount</span>
                            </div>
                            <button
                                onClick={() => setIsAdjustment(!isAdjustment)}
                                className={cn(
                                    "relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none",
                                    isAdjustment ? "bg-amber-500" : "bg-gray-200"
                                )}
                            >
                                <span
                                    className={cn(
                                        "inline-block h-4 w-4 transform rounded-full bg-white transition-transform",
                                        isAdjustment ? "translate-x-6" : "translate-x-1"
                                    )}
                                />
                            </button>
                        </div>
                        {isAdjustment && (
                            <p className="text-[10px] text-amber-500 italic mt-1 leading-tight">
                                * This charge will be added to the current billed amount instead of unbilled.
                            </p>
                        )}
                    </div>
                )}

                {/* Date Picker */}
                <div className="flex items-center justify-between bg-gray-50 p-4 rounded-xl">
                    <span className="text-gray-500 text-sm font-medium">Date</span>
                    <input
                        type="date"
                        value={transactionDate}
                        onChange={(e) => setTransactionDate(e.target.value)}
                        className="bg-transparent text-right font-medium text-gray-900 focus:outline-none appearance-none cursor-pointer"
                        max={(() => {
                            const d = new Date();
                            const year = d.getFullYear();
                            const month = String(d.getMonth() + 1).padStart(2, '0');
                            const day = String(d.getDate()).padStart(2, '0');
                            return `${year}-${month}-${day}`;
                        })()}
                    />
                </div>

                {/* Note Input */}
                <div className="flex items-center justify-between bg-gray-50 p-4 rounded-xl">
                    <span className="text-gray-500 text-sm font-medium">Note</span>
                    <input
                        type="text"
                        placeholder="Add a note..."
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="bg-transparent text-right font-medium text-gray-900 placeholder-gray-400 focus:outline-none w-1/2"
                    />
                </div>

                {/* Bill / receipt photo (expenses and income) */}
                {type !== 'transfer' && (
                    <div className="bg-gray-50 border border-gray-100 p-4 rounded-xl space-y-3">
                        <div className="flex items-center justify-between">
                            <div className="flex flex-col">
                                <span className="text-gray-500 text-sm font-medium">{type === 'income' ? 'Attach Receipt' : 'Attach Bill'}</span>
                                <span className="text-gray-400 text-[10px] font-medium leading-tight">{type === 'income' ? 'Optional proof of income, e.g. payslip or invoice' : 'Optional proof of expense'}</span>
                            </div>
                            {billImage ? (
                                <button
                                    type="button"
                                    onClick={() => setBillImage(undefined)}
                                    className="text-xs text-red-500 font-bold hover:text-red-700 transition-colors"
                                >
                                    {type === 'income' ? 'Remove Receipt' : 'Remove Bill'}
                                </button>
                            ) : (
                                <label className="cursor-pointer bg-blue-50 text-blue-600 hover:bg-blue-100 px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-95">
                                    <span>Choose File</span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={handleFileChange}
                                    />
                                </label>
                            )}
                        </div>

                        {billImage && (
                            <div className="relative group rounded-xl overflow-hidden border border-gray-200 w-fit max-w-full">
                                <img
                                    src={billImage}
                                    alt={type === 'income' ? 'Receipt attachment' : 'Bill attachment'}
                                    className="max-h-40 rounded-xl object-contain cursor-pointer hover:opacity-90 transition-opacity"
                                    onClick={() => setShowFullBill(true)}
                                />
                                <div className="text-[10px] text-gray-400 mt-1 text-center italic">
                                    Click image to enlarge
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* Event Select */}
                <div className="flex items-center justify-between bg-gray-50 p-4 rounded-xl">
                    <span className="text-gray-500 text-sm font-medium">Event</span>
                    <div className="relative">
                        <select
                            value={selectedEventId}
                            onChange={(e) => setSelectedEventId(e.target.value)}
                            className="appearance-none bg-transparent font-medium text-gray-900 pr-8 text-right focus:outline-none"
                        >
                            <option value="">None</option>
                            {events
                                .filter(event => {
                                    if (event.id === selectedEventId) return true;
                                    // Monthly summaries fill themselves from rules, so they can't be picked
                                    if (event.kind === 'summary') return false;
                                    if (!event.endDate) return true;
                                    const end = new Date(event.endDate);
                                    end.setHours(23, 59, 59, 999);
                                    return end >= new Date();
                                })
                                .slice()
                                .sort((a, b) => a.name.localeCompare(b.name))
                                .map(event => (
                                    <option key={event.id} value={event.id}>{event.icon} {event.name}{event.id === activeEventId ? ' (current)' : ''}</option>
                                ))}
                        </select>
                        <ChevronDown size={16} className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                    </div>
                </div>

                {/* Refund: money back for a purchase, counted against that purchase's category */}
                {type === 'income' && (
                    <button
                        type="button"
                        onClick={() => setIsRefundEntry(!isRefundEntry)}
                        className="w-full flex items-center justify-between bg-emerald-50/60 border border-emerald-100 p-4 rounded-2xl text-left"
                    >
                        <span className="flex flex-col">
                            <span className="text-emerald-900 text-sm font-bold">This is a refund</span>
                            <span className="text-emerald-700 text-[11px] font-medium leading-tight">
                                Lowers spending in the purchase's category instead of counting as income
                            </span>
                        </span>
                        <span className={cn('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors', isRefundEntry ? 'bg-emerald-600' : 'bg-gray-200')}>
                            <span className={cn('inline-block h-4 w-4 transform rounded-full bg-white transition-transform', isRefundEntry ? 'translate-x-6' : 'translate-x-1')} />
                        </span>
                    </button>
                )}

                {/* Balance Exclusion Toggle */}
                <div className="bg-blue-50/50 border border-blue-100 p-4 rounded-2xl">
                    <div className="flex items-center justify-between mb-2">
                        <div className="flex flex-col">
                            <span className="text-blue-900 text-sm font-bold">Manual Transaction</span>
                            <span className="text-blue-600 text-[11px] font-medium leading-tight">Does not affect account balance</span>
                        </div>
                        <button
                            onClick={() => setExcludeFromBalance(!excludeFromBalance)}
                            className={cn(
                                "relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none",
                                excludeFromBalance ? "bg-blue-600" : "bg-gray-200"
                            )}
                        >
                            <span
                                className={cn(
                                    "inline-block h-4 w-4 transform rounded-full bg-white transition-transform",
                                    excludeFromBalance ? "translate-x-6" : "translate-x-1"
                                )}
                            />
                        </button>
                    </div>
                    {excludeFromBalance && (
                        <p className="text-[10px] text-blue-500 italic mt-1 leading-tight">
                            * Useful for past transactions, cash expenses already paid, or tracking costs in events without affecting your digital balances.
                        </p>
                    )}
                </div>
            </div>

            {/* Number Pad Popup */}
            {showKeypad && (
                <>
                    <div className="fixed inset-0 bg-black/20 z-40" onClick={() => setShowKeypad(false)} />
                    <div className="fixed bottom-0 left-0 right-0 bg-white z-50 rounded-t-3xl p-4 shadow-[0_-4px_20px_rgba(0,0,0,0.1)] animate-in slide-in-from-bottom duration-200">
                        <div className="flex justify-end mb-2">
                            <button
                                onClick={() => setShowKeypad(false)}
                                className="px-4 py-2 bg-blue-100 text-blue-600 rounded-full font-bold text-sm"
                            >
                                Done
                            </button>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, '.', 0].map((num) => (
                                <button
                                    key={num}
                                    onClick={() => handleNumberClick(num.toString())}
                                    className="h-16 rounded-xl text-2xl font-semibold text-gray-900 bg-gray-50 active:bg-gray-200 transition-colors"
                                >
                                    {num}
                                </button>
                            ))}
                            <button
                                onClick={handleDelete}
                                aria-label="Delete"
                                className="h-16 rounded-xl flex items-center justify-center text-gray-900 bg-gray-50 active:bg-gray-200 transition-colors"
                            >
                                <ArrowLeft size={24} />
                            </button>
                        </div>
                    </div>
                </>
            )}

            <div className="px-4 pb-4 mt-auto space-y-3">
                {showSuccess && (
                    <div className="bg-green-100 text-green-700 px-4 py-2 rounded-xl text-sm font-bold flex items-center justify-center animate-in fade-in slide-in-from-bottom-2 duration-300">
                        <Check size={16} className="mr-2" />
                        Transaction Saved Successfully!
                    </div>
                )}
                {!isEditing && (
                    <button
                        onClick={() => handleSubmit(true)}
                        disabled={isOverBalance || billLoading}
                        className="w-full font-semibold py-3 rounded-xl border-2 border-blue-100 text-blue-700 bg-white active:scale-[0.98] disabled:opacity-40"
                    >
                        Save & add another
                    </button>
                )}
                <button
                    onClick={() => handleSubmit()}
                    disabled={isOverBalance || billLoading}
                    className={cn(
                        "w-full font-bold py-4 rounded-xl shadow-lg transition-all flex items-center justify-center space-x-2",
                        isOverBalance
                            ? "bg-gray-300 text-gray-500 cursor-not-allowed shadow-none"
                            : "bg-blue-600 text-white active:scale-[0.98]"
                    )}
                >
                    <Check size={20} />
                    <span>{isEditing ? 'Update Transaction' : 'Save'}</span>
                </button>
            </div>

            {/* Full-size Bill Modal */}
            {showFullBill && billImage && (
                <div className="fixed inset-0 bg-black/85 z-[100] flex flex-col items-center justify-center p-4 animate-in fade-in duration-200" onClick={() => setShowFullBill(false)}>
                    <div className="absolute top-4 right-4 flex space-x-2">
                        <button
                            onClick={() => setShowFullBill(false)}
                            className="bg-white/20 text-white hover:bg-white/35 px-4 py-2 rounded-full font-bold text-sm transition-all"
                        >
                            Close
                        </button>
                    </div>
                    <div className="max-w-full max-h-[80vh] overflow-auto flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
                        <img
                            src={billImage}
                            alt="Full Bill"
                            className="max-w-full max-h-[80vh] object-contain rounded-lg shadow-2xl"
                        />
                    </div>
                </div>
            )}

        </div>
    );
}
