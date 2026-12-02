import type { AccountType } from '../types';

/**
 * Is this account type switched off for net worth? Takes the hidden list as an argument (rather than
 * reading it inside the store) so a page must subscribe to the list, and redraws when it changes.
 */
export const isAccountTypeHidden = (hiddenAccountTypes: string[], type: AccountType, group?: 'banking' | 'investment') =>
    // 'other' exists in both groups, so it has a key per group
    hiddenAccountTypes.includes(type === 'other' && group ? `${group}-other` : type);
