/** Light / dark appearance for this device. "system" follows the phone or computer setting. */
export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'finance-theme';

export const getThemeChoice = (): ThemeChoice => {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
};

const prefersDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;

/** Put the "dark" class on <html> and match the phone's status bar colour. */
export function applyTheme(choice = getThemeChoice()) {
    const dark = choice === 'dark' || (choice === 'system' && prefersDark());
    document.documentElement.classList.toggle('dark', dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b1120' : '#ffffff');
}

export function setThemeChoice(choice: ThemeChoice) {
    if (choice === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
    applyTheme(choice);
}

/** Follow the system setting while "system" is chosen. */
export function followSystemTheme(): () => void {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onChange = () => { if (getThemeChoice() === 'system') applyTheme(); };
    media?.addEventListener('change', onChange);
    return () => media?.removeEventListener('change', onChange);
}
