import { useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect } from 'preact/hooks';

const ACCENTS = [
    { bg: 'bg-cyan-500/20', text: 'text-cyan-300', border: 'border-cyan-400/30', bar: '#0dc1e9' },
    { bg: 'bg-indigo-500/20', text: 'text-indigo-300', border: 'border-indigo-400/30', bar: '#818cf8' },
    { bg: 'bg-emerald-500/20', text: 'text-emerald-300', border: 'border-emerald-400/30', bar: '#34d399' },
    { bg: 'bg-amber-500/20', text: 'text-amber-300', border: 'border-amber-400/30', bar: '#fbbf24' },
    { bg: 'bg-rose-500/20', text: 'text-rose-300', border: 'border-rose-400/30', bar: '#fb7185' },
    { bg: 'bg-violet-500/20', text: 'text-violet-300', border: 'border-violet-400/30', bar: '#a78bfa' }
];

export function getModuleAccent(name) {
    const str = String(name || 'M');
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash) + str.charCodeAt(i);
        hash |= 0;
    }
    return ACCENTS[Math.abs(hash) % ACCENTS.length];
}

export function getMonogram(name) {
    const cleaned = String(name || 'M').trim();
    const parts = cleaned.split(/[\s\-_\/]+/).filter(Boolean);
    if (parts.length >= 2) {
        return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return cleaned.slice(0, 2).toUpperCase();
}

export default function FocusableCard({
    children,
    onClick,
    focusKey,
    autoFocus = false,
    danger = false,
    accentBar,
    className = '',
    focusHint
}) {
    const { ref, focused, focusSelf } = useFocusable({
        focusKey,
        onEnterPress: () => {
            if (onClick) onClick();
        }
    });

    useEffect(() => {
        if (autoFocus) {
            focusSelf();
        }
    }, [autoFocus, focusSelf]);

    useEffect(() => {
        if (focused && ref.current && typeof ref.current.scrollIntoView === 'function') {
            try {
                ref.current.scrollIntoView({
                    behavior: 'smooth',
                    block: 'nearest',
                    inline: 'nearest',
                });
            } catch (e) {
                ref.current.scrollIntoView(false);
            }
        }
    }, [focused, ref]);

    return (
        <div
            ref={ref}
            role="button"
            tabIndex={0}
            onClick={onClick}
            onMouseEnter={() => focusSelf()}
            className={`tm-card relative flex flex-col justify-between rounded-2xl p-6 cursor-pointer overflow-hidden ${danger ? 'tm-card-danger' : ''} ${focused ? 'focus' : ''} ${className}`}
        >
            {accentBar && (
                <div
                    className="absolute top-0 left-0 right-0 h-1 transition-opacity duration-150"
                    style={{
                        backgroundColor: accentBar,
                        opacity: focused ? 1 : 0.45
                    }}
                />
            )}
            <div className="flex-1 flex flex-col">
                {children}
            </div>
            {focusHint && (
                <div
                    className={`mt-4 pt-3 border-t border-slate-700/60 flex items-center justify-between text-sm font-medium transition-opacity duration-150 ${
                        focused
                            ? (danger ? 'opacity-100 text-rose-300' : 'opacity-100 text-cyan-300')
                            : 'opacity-40 text-slate-400'
                    }`}
                >
                    <span>{focusHint}</span>
                    <span className="inline-block px-2 py-0.5 rounded bg-slate-800/90 border border-slate-600/60 text-xs font-semibold tracking-wide">
                        OK
                    </span>
                </div>
            )}
        </div>
    );
}
