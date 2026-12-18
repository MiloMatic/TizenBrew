import { useTranslation } from 'react-i18next';

function KeyBadge({ label, text }) {
    return (
        <div className="flex items-center mr-6 text-slate-400 text-sm">
            <span className="inline-block px-2 py-0.5 mr-2 rounded bg-slate-800 border border-slate-600/70 text-slate-200 font-semibold text-xs tracking-wide">
                {label}
            </span>
            <span>{text}</span>
        </div>
    );
}

function ColorKey({ color, label, onClick }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="flex items-center ml-5 text-slate-300 hover:text-white text-sm cursor-pointer bg-transparent border-0 p-0 transition-colors"
        >
            <span
                className="inline-block h-3 w-3 rounded-full mr-2 shadow-sm"
                style={{ backgroundColor: color }}
            />
            <span>{label}</span>
        </button>
    );
}

export default function RemoteHintsBar({ onReload, onModules, onSettings, onAbout }) {
    const { t } = useTranslation();

    return (
        <footer className="h-[6.5vh] px-8 bg-[#0b1222] border-t border-slate-800/90 flex items-center justify-between flex-shrink-0">
            <div className="flex items-center">
                <KeyBadge label="OK" text={t('ui.select', { defaultValue: 'Select' })} />
                <KeyBadge label="BACK" text={t('ui.back', { defaultValue: 'Back' })} />
            </div>
            <div className="flex items-center">
                <ColorKey color="#ef4444" label={t('header.reloadModules', { defaultValue: 'Reload Modules' })} onClick={onReload} />
                <ColorKey color="#22c55e" label={t('header.modules', { defaultValue: 'Modules' })} onClick={onModules} />
                <ColorKey color="#eab308" label={t('header.settings', { defaultValue: 'Settings' })} onClick={onSettings} />
                <ColorKey color="#3b82f6" label={t('header.about', { defaultValue: 'About' })} onClick={onAbout} />
            </div>
        </footer>
    );
}
