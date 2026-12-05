import { useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router-dom';

/**
 * Hook that warns users when they try to navigate away from a page with unsaved changes.
 * Handles both in-app navigation (via React Router) and browser-level navigation
 * (tab close, refresh, browser back).
 *
 * @param hasUnsavedChanges - Whether the form currently has unsaved data
 * @param message - Custom confirmation message (optional)
 */
export function useUnsavedChanges(
    hasUnsavedChanges: boolean,
    message: string = 'You have unsaved changes. Are you sure you want to leave? Your entered data will be lost.'
) {
    // Flag to bypass the blocker synchronously upon intentional submit/save
    const isBypassedRef = useRef(false);

    // Use a ref so the blocker callback always reads the latest value synchronously,
    // avoiding stale closure issues when state updates (e.g. setIsSaved) are batched
    const hasChangesRef = useRef(hasUnsavedChanges);
    useLayoutEffect(() => {
        hasChangesRef.current = hasUnsavedChanges;
    }, [hasUnsavedChanges]);

    const shouldBlock = useCallback<BlockerFunction>(
        ({ currentLocation, nextLocation }) => {
            if (isBypassedRef.current) return false;
            if (!hasChangesRef.current) return false;
            return currentLocation.pathname !== nextLocation.pathname;
        },
        []
    );

    // Block in-app navigation via React Router when path changes
    const blocker = useBlocker(shouldBlock);

    // Show confirmation dialog when blocker is triggered
    useEffect(() => {
        if (blocker.state === 'blocked') {
            if (isBypassedRef.current) {
                blocker.proceed();
                return;
            }
            const proceed = window.confirm(message);
            if (proceed) {
                blocker.proceed();
            } else {
                blocker.reset();
            }
        }
    }, [blocker, message]);

    // Handle browser-level navigation (tab close, refresh, external back)
    useEffect(() => {
        if (!hasUnsavedChanges) return;

        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            if (isBypassedRef.current) return;
            e.preventDefault();
            // Modern browsers show their own message, but returnValue is still needed
            e.returnValue = message;
            return message;
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [hasUnsavedChanges, message]);

    const markAsSaved = useCallback(() => {
        isBypassedRef.current = true;
        hasChangesRef.current = false;
    }, []);

    return { markAsSaved, bypass: markAsSaved };
}
