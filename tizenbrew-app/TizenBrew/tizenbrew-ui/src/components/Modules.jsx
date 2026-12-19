import { useContext } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { useTranslation } from 'react-i18next';
import { ArchiveBoxIcon, PlusCircleIcon } from '@heroicons/react/16/solid';
import { GlobalStateContext } from './ClientContext.jsx';
import { Events } from './WebSocketClient.js';
import FocusableCard, { getModuleAccent, getMonogram } from './ui/FocusableCard.jsx';

const BASE_PATH = '/tizenbrew-ui/dist/index.html';

function ModuleSkeleton() {
    return (
        <div className="tm-grid">
            {[0, 1, 2, 3].map((i) => (
                <div key={i} className="tm-grid-item">
                    <div className="h-[31vh] rounded-2xl p-6 bg-[#111a2e] border border-slate-800/80 flex flex-col justify-between">
                        <div>
                            <div className="flex items-center mb-4">
                                <div className="h-12 w-12 rounded-xl tm-skeleton mr-4" />
                                <div className="flex-1">
                                    <div className="h-5 w-3/4 rounded tm-skeleton mb-2" />
                                    <div className="h-3.5 w-1/3 rounded tm-skeleton" />
                                </div>
                            </div>
                            <div className="h-4 w-full rounded tm-skeleton mb-2.5 mt-4" />
                            <div className="h-4 w-5/6 rounded tm-skeleton" />
                        </div>
                        <div className="h-4 w-1/2 rounded tm-skeleton" />
                    </div>
                </div>
            ))}
        </div>
    );
}

function ModuleCard({ module, index, onLaunch, launchHint }) {
    const { t } = useTranslation();
    const accent = getModuleAccent(module.appName || module.name);
    const monogram = getMonogram(module.appName || module.name);
    const sourceLabel = module.moduleType === 'gh' ? 'GitHub' : (module.moduleType ? module.moduleType.toUpperCase() : 'APP');

    return (
        <div className="tm-grid-item">
            <FocusableCard
                focusKey={`HOME_MODULE_${index}`}
                onClick={() => onLaunch(module)}
                accentBar={accent.bar}
                focusHint={launchHint}
                className="h-[31vh]"
            >
                <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center min-w-0 pr-2">
                        <div className={`h-12 w-12 rounded-xl flex items-center justify-center font-bold text-lg border flex-shrink-0 mr-3.5 ${accent.bg} ${accent.text} ${accent.border}`}>
                            {monogram}
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-[2.3vh] font-bold text-white truncate leading-tight">
                                {module.appName}
                            </h3>
                            <div className="flex items-center mt-1 flex-wrap">
                                {module.version && (
                                    <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-slate-800/90 text-slate-300 border border-slate-700/70 mr-1.5">
                                        v{module.version}
                                    </span>
                                )}
                                <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-slate-800/70 text-cyan-300 border border-slate-700/60 mr-1.5">
                                    {sourceLabel}
                                </span>
                                {module.serviceFile && (
                                    <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                                        {t('ui.serviceBadge', { defaultValue: 'Service' })}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                <p className="text-slate-300 text-[1.95vh] leading-relaxed tm-clamp-3 mt-1">
                    {module.description || module.fullName}
                </p>
            </FocusableCard>
        </div>
    );
}

export default function Modules() {
    const { state, dispatch } = useContext(GlobalStateContext);
    const location = useLocation();
    const { t } = useTranslation();
    const modules = state?.sharedData?.modules;

    function handleLaunchModule(module) {
        if (!state?.client) {
            dispatch({
                type: 'SHOW_TOAST',
                payload: {
                    message: t('errors.serviceDidntConnectYet'),
                    variant: 'error'
                }
            });
            return;
        }

        if (!module || !module.appPath || module.isBroken) {
            dispatch({
                type: 'SHOW_TOAST',
                payload: {
                    message: t('errors.moduleNotFound', { moduleName: (module && (module.appName || module.fullName)) || 'Module' }),
                    variant: 'error'
                }
            });
            return;
        }

        dispatch({ type: 'SET_LAUNCHING_MODULE', payload: module });

        try {
            if (Array.isArray(module.keys) && typeof tizen !== 'undefined' && tizen.tvinputdevice) {
                for (let i = 0; i < module.keys.length; i++) {
                    try {
                        tizen.tvinputdevice.registerKey(module.keys[i]);
                    } catch (err) {}
                }
            }
        } catch (e) {}

        state.client.send({
            type: Events.LaunchModule,
            payload: module
        });

        if (!module.evaluateScriptOnDocumentStart && module.appPath) {
            setTimeout(() => {
                if (typeof state.client.navigateToUrl === 'function') {
                    state.client.navigateToUrl(module.appPath);
                } else {
                    if (typeof window.__TM_MARK_INTENTIONAL_EXIT__ === 'function') {
                        window.__TM_MARK_INTENTIONAL_EXIT__();
                    }
                    window.location.href = module.appPath;
                }
            }, 120);
        }
    }

    return (
        <section className="tm-animate-in max-w-[94vw] mx-auto">
            <div className="flex items-center justify-between mb-5">
                <div className="flex items-center">
                    <h1 className="text-[3vh] font-bold text-white tracking-tight">
                        {t('ui.installedModules', { defaultValue: 'Installed Modules' })}
                    </h1>
                    {Array.isArray(modules) && (
                        <span className="ml-3 px-3 py-0.5 rounded-full text-sm font-semibold bg-slate-800 border border-slate-700 text-cyan-300">
                            {modules.length}
                        </span>
                    )}
                </div>
            </div>

            {modules === null ? (
                <ModuleSkeleton />
            ) : modules.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12">
                    <div className="max-w-xl w-full rounded-3xl bg-[#111a2e] border border-slate-800 p-10 text-center shadow-2xl">
                        <div className="mx-auto mb-5 h-16 w-16 rounded-2xl bg-cyan-500/15 border border-cyan-400/25 flex items-center justify-center text-cyan-400">
                            <ArchiveBoxIcon className="h-9 w-9" />
                        </div>
                        <h2 className="text-2xl font-bold text-white">
                            {t('ui.noModulesTitle', { defaultValue: 'No modules installed yet' })}
                        </h2>
                        <p className="mt-3 text-lg text-slate-300 leading-relaxed">
                            {t('errors.noModules')}
                        </p>
                        <div className="mt-7 max-w-xs mx-auto">
                            <FocusableCard
                                focusKey="HOME_EMPTY_ADD"
                                onClick={() => location.route(`${BASE_PATH}/module-manager`)}
                                accentBar="#0dc1e9"
                                className="py-4 px-5"
                            >
                                <div className="flex items-center justify-center text-cyan-300 font-semibold text-lg">
                                    <PlusCircleIcon className="h-6 w-6 mr-2" />
                                    <span>{t('ui.openModuleManager', { defaultValue: 'Open Module Manager' })}</span>
                                </div>
                            </FocusableCard>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="tm-grid">
                    {modules.map((module, moduleIdx) => (
                        <ModuleCard
                            key={module.fullName || moduleIdx}
                            module={module}
                            index={moduleIdx}
                            onLaunch={handleLaunchModule}
                            launchHint={t('ui.pressOkLaunch', { defaultValue: 'Press OK to launch' })}
                        />
                    ))}
                </div>
            )}
        </section>
    );
}
