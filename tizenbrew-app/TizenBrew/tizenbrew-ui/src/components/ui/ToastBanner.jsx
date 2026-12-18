import { ExclamationCircleIcon, CheckCircleIcon, InformationCircleIcon } from '@heroicons/react/16/solid';
import { useTranslation } from 'react-i18next';

export function ErrorBanner({ error }) {
    const { t } = useTranslation();
    if (!error || !error.message) return null;

    return (
        <div className="px-8 pt-4 flex-shrink-0 tm-animate-in">
            <div
                className="flex items-center px-5 py-4 rounded-2xl bg-rose-950/85 border border-rose-500/40 text-rose-200 shadow-lg"
                role="alert"
            >
                <ExclamationCircleIcon className="h-7 w-7 text-rose-400 mr-4 flex-shrink-0" />
                <span className="text-lg font-medium leading-snug">
                    {t(error.message, error.args || {})}
                </span>
            </div>
        </div>
    );
}

export function Toast({ toast }) {
    if (!toast || !toast.message) return null;

    const isError = toast.variant === 'error';
    const isSuccess = toast.variant === 'success';

    return (
        <div className="fixed bottom-[9vh] left-1/2 -translate-x-1/2 z-40 tm-animate-in pointer-events-none">
            <div
                role="status"
                className={`flex items-center px-6 py-3.5 rounded-full border shadow-2xl text-lg font-medium ${
                    isError
                        ? 'bg-rose-950/95 border-rose-500/50 text-rose-100'
                        : isSuccess
                            ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100'
                            : 'bg-slate-900/95 border-cyan-500/40 text-slate-100'
                }`}
            >
                {isError ? (
                    <ExclamationCircleIcon className="h-6 w-6 text-rose-400 mr-3 flex-shrink-0" />
                ) : isSuccess ? (
                    <CheckCircleIcon className="h-6 w-6 text-emerald-400 mr-3 flex-shrink-0" />
                ) : (
                    <InformationCircleIcon className="h-6 w-6 text-cyan-400 mr-3 flex-shrink-0" />
                )}
                <span>{toast.message}</span>
            </div>
        </div>
    );
}

export function LaunchingOverlay({ module }) {
    const { t } = useTranslation();
    if (!module) return null;

    return (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#080d18]/90 tm-animate-in">
            <div className="h-16 w-16 rounded-full border-4 border-cyan-500/25 border-t-cyan-400 tm-spin mb-6" />
            <h2 className="text-3xl font-bold text-white">
                {t('ui.launching', { name: module.appName, defaultValue: `Launching ${module.appName}...` })}
            </h2>
            {module.version && (
                <p className="mt-2 text-lg text-slate-400">v{module.version}</p>
            )}
        </div>
    );
}
