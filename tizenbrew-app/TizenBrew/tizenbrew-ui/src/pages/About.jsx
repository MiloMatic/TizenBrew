import { useContext } from 'preact/hooks';
import { useTranslation } from 'react-i18next';
import { ArrowPathIcon, CheckCircleIcon } from '@heroicons/react/16/solid';
import { useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { GlobalStateContext } from '../components/ClientContext.jsx';
import TBLogo from '../assets/tizenbrew.svg';

function safeCapability(key, fallback = 'Unavailable') {
    try {
        return tizen.systeminfo.getCapability(key) || fallback;
    } catch (e) {
        return fallback;
    }
}

function safeAppVersion() {
    try {
        return tizen.application.getCurrentApplication().appInfo.version || '2.1.2';
    } catch (e) {
        return '2.1.2';
    }
}

function DebugBadge({ label, active }) {
    return (
        <div className={`flex items-center px-3.5 py-1.5 rounded-full text-sm font-medium border mr-3 ${
            active
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                : 'bg-slate-800/80 text-slate-400 border-slate-700/70'
        }`}>
            <span className={`h-2 w-2 rounded-full mr-2 ${active ? 'bg-emerald-400' : 'bg-slate-500'}`} />
            <span>{label}</span>
        </div>
    );
}

export default function About() {
    const { state, dispatch } = useContext(GlobalStateContext);
    const { t } = useTranslation();

    const tizenVersion = safeCapability('http://tizen.org/feature/platform.version', 'Browser Preview');
    const tvModel = safeCapability('http://tizen.org/system/model_name', 'Simulator / Web');
    const appVersion = safeAppVersion();
    const debugStatus = state?.sharedData?.debugStatus || {};
    const updateInfo = state?.sharedData?.updateInfo;

    function handleCheckUpdate() {
        if (!state?.client) {
            dispatch({
                type: 'SHOW_TOAST',
                payload: {
                    message: t('ui.serviceNotConnected', { defaultValue: 'Service is not connected yet.' }),
                    variant: 'error'
                }
            });
            return;
        }
        state.client.checkForUpdate();
        dispatch({
            type: 'SHOW_TOAST',
            payload: {
                message: t('ui.checkingUpdates', { defaultValue: 'Checking for updates...' }),
                variant: 'info'
            }
        });
    }

    const { ref, focused, focusSelf } = useFocusable({
        focusKey: 'ABOUT_CHECK_UPDATE',
        onEnterPress: handleCheckUpdate
    });

    return (
        <section className="tm-animate-in flex items-center justify-center min-h-[72vh]">
            <div className="w-full max-w-4xl rounded-3xl bg-[#111a2e] border border-slate-700/80 shadow-2xl p-10">
                <div className="flex flex-col items-center text-center">
                    <img src={TBLogo} alt="TizenMilo" className="h-[15vh] w-auto" />
                    <div className="mt-4 flex items-center">
                        <span className="px-3.5 py-1 rounded-full text-sm font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                            v{appVersion}
                        </span>
                        {updateInfo && !updateInfo.hasUpdate && (
                            <span className="ml-3 flex items-center px-3.5 py-1 rounded-full text-sm font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                                <CheckCircleIcon className="h-4 w-4 mr-1.5" />
                                {t('ui.upToDate', { defaultValue: "You're on the latest version" })}
                            </span>
                        )}
                    </div>
                </div>

                <div className="mt-8 flex flex-wrap -mx-2">
                    <div className="w-1/3 px-2 box-border">
                        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 text-center">
                            <p className="text-xs uppercase tracking-wider text-slate-400 font-semibold">App Version</p>
                            <p className="mt-2 text-2xl font-bold text-white">{appVersion}</p>
                        </div>
                    </div>
                    <div className="w-1/3 px-2 box-border">
                        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 text-center">
                            <p className="text-xs uppercase tracking-wider text-slate-400 font-semibold">Tizen Version</p>
                            <p className="mt-2 text-2xl font-bold text-white truncate">{tizenVersion}</p>
                        </div>
                    </div>
                    <div className="w-1/3 px-2 box-border">
                        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 text-center">
                            <p className="text-xs uppercase tracking-wider text-slate-400 font-semibold">TV Model</p>
                            <p className="mt-2 text-2xl font-bold text-white truncate">{tvModel}</p>
                        </div>
                    </div>
                </div>

                <div className="mt-7 pt-6 border-t border-slate-800 flex items-center justify-between flex-wrap">
                    <div className="flex items-center">
                        <DebugBadge label="RWI Debug" active={Boolean(debugStatus.rwiDebug)} />
                        <DebugBadge label="Web Debug" active={Boolean(debugStatus.webDebug)} />
                        <DebugBadge label="Tizen Debug" active={Boolean(debugStatus.tizenDebug)} />
                    </div>

                    <button
                        ref={ref}
                        type="button"
                        onClick={handleCheckUpdate}
                        onMouseEnter={() => focusSelf()}
                        className={`tm-btn flex items-center px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-base cursor-pointer ${focused ? 'focus' : ''}`}
                    >
                        <ArrowPathIcon className="h-5 w-5 mr-2 text-cyan-300" />
                        <span>{t('ui.checkUpdates', { defaultValue: 'Check for Updates' })}</span>
                    </button>
                </div>
            </div>
        </section>
    );
}
