import { useState, useEffect, useCallback } from 'react';
import { useFinanceStore } from '../../store/useFinanceStore';
import { useShallow } from 'zustand/react/shallow';
import { Fingerprint, Delete, Lock } from 'lucide-react';
import { cn } from '../../lib/utils';
import { lockoutRemaining } from '../../lib/security';
import { useNumberKeys } from '../../hooks/useNumberKeys';

export function LockScreen() {
    const { unlockApp, unlockWithBiometrics, useBiometrics } = useFinanceStore(useShallow((s) => ({
        unlockApp: s.unlockApp, unlockWithBiometrics: s.unlockWithBiometrics, useBiometrics: s.useBiometrics,
    })));
    const [input, setInput] = useState('');
    const [error, setError] = useState(false);
    const [checking, setChecking] = useState(false);
    const [waitSeconds, setWaitSeconds] = useState(() => Math.ceil(lockoutRemaining() / 1000));

    // Count down while too many wrong attempts have been made
    useEffect(() => {
        if (waitSeconds <= 0) return;
        const t = setTimeout(() => setWaitSeconds(Math.ceil(lockoutRemaining() / 1000)), 1000);
        return () => clearTimeout(t);
    }, [waitSeconds]);

    const handleNumber = async (num: string) => {
        if (checking || waitSeconds > 0 || input.length >= 4) return;
        setError(false);
        const newInput = input + num;
        setInput(newInput);
        if (newInput.length < 4) return;
        setChecking(true);
        const success = await unlockApp(newInput);
        setChecking(false);
        if (!success) {
            setError(true);
            setWaitSeconds(Math.ceil(lockoutRemaining() / 1000));
            setTimeout(() => setInput(''), 500);
        }
    };

    const handleDelete = () => {
        if (checking) return;
        setInput(prev => prev.slice(0, -1));
        setError(false);
    };

    useNumberKeys({ onNumber: (num) => void handleNumber(num), onDelete: handleDelete, always: true });

    // A field on the page behind may still have the focus: typing must not reach it
    useEffect(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }, []);

    const triggerBiometrics = useCallback(async () => {
        if (!useBiometrics) return;
        try {
            await unlockWithBiometrics(); // the phone checks fingerprint / face; on failure the passcode still works
        } catch (err) {
            console.warn('Biometric unlock not completed:', err);
        }
    }, [useBiometrics, unlockWithBiometrics]);

    useEffect(() => {
        triggerBiometrics();
    }, [triggerBiometrics]);

    return (
        <div className="fixed inset-0 z-[9999] bg-gradient-to-br from-blue-600 to-blue-900 flex flex-col items-center justify-center p-6 text-white min-h-screen">
            <div className="mb-12 text-center">
                <div className="w-20 h-20 bg-white/10 rounded-3xl flex items-center justify-center mx-auto mb-4 backdrop-blur-lg">
                    <Lock className="text-white" size={40} />
                </div>
                <h1 className="text-2xl font-bold mb-2">Finance Tracker</h1>
                <p className={cn('text-sm', waitSeconds > 0 ? 'text-amber-200' : 'text-blue-200')}>
                    {waitSeconds > 0 ? `Too many wrong tries. Try again in ${waitSeconds}s` : checking ? 'Checking…' : 'Enter Passcode to Unlock'}
                </p>
            </div>

            <div className="flex gap-4 mb-12">
                {[1, 2, 3, 4].map((i) => (
                    <div
                        key={i}
                        className={cn(
                            "w-4 h-4 rounded-full border-2 border-white/50 transition-all duration-200",
                            input.length >= i ? "bg-white border-white scale-110" : "bg-transparent",
                            error && "border-red-400 bg-red-400 animate-shake"
                        )}
                    />
                ))}
            </div>

            <div className="grid grid-cols-3 gap-6 sm:gap-8 max-w-xs w-full">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                    <button
                        key={num}
                        onClick={() => handleNumber(num.toString())}
                        className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-white/10 hover:bg-white/20 active:bg-white/30 flex items-center justify-center text-2xl font-semibold backdrop-blur-md transition-colors"
                    >
                        {num}
                    </button>
                ))}

                <div className="flex items-center justify-center">
                    {useBiometrics && (
                        <button
                            onClick={triggerBiometrics}
                            className="w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center text-white/80 hover:text-white transition-colors"
                        >
                            <Fingerprint size={32} />
                        </button>
                    )}
                </div>

                <button
                    onClick={() => handleNumber('0')}
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-white/10 hover:bg-white/20 active:bg-white/30 flex items-center justify-center text-2xl font-semibold backdrop-blur-md transition-colors"
                >
                    0
                </button>

                <button
                    onClick={handleDelete}
                    aria-label="Delete"
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center text-white/80 hover:text-white transition-colors"
                >
                    <Delete size={28} />
                </button>
            </div>

            <style dangerouslySetInnerHTML={{
                __html: `
                @keyframes shake {
                    0%, 100% { transform: translateX(0); }
                    25% { transform: translateX(-5px); }
                    75% { transform: translateX(5px); }
                }
                .animate-shake {
                    animation: shake 0.2s cubic-bezier(.36,.07,.19,.97) both;
                }
            `}} />
        </div>
    );
}
