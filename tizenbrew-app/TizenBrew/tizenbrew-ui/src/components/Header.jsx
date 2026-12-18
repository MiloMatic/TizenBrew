import { Cog6ToothIcon, ArchiveBoxIcon, HomeIcon, QuestionMarkCircleIcon, ArrowPathIcon, ArrowDownTrayIcon } from '@heroicons/react/16/solid';
import { useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useContext, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { GlobalStateContext } from './ClientContext.jsx';
import { Events } from './WebSocketClient.js';
import TBLogo from '../assets/tizenbrew.svg';
import { useTranslation } from 'react-i18next';

function Button({ children, route, focus, focusKey }) {
    const { ref, focusSelf, focused } = useFocusable();
    const location = useLocation();

    if (focus) {
        useEffect(() => {
            focusSelf();
        }, []);
    }
    return (
        <button
            ref={ref}
            focusKey={focus ? 'sn:focusable-item-1' : focusKey}
            className={`flex items-center justify-center p-2 rounded-full bg-slate-800 hover:bg-slate-600 text-slate-100 ${focused ? 'focus' : ''}`}
            onClick={() => location.route(`/tizenbrew-ui/dist/index.html${route}`)}
        >
            {children}
        </button>
    );
}
function ActionButton({ children, onClick, title, focusKey, className }) {
    const { ref, focused } = useFocusable();
    return (
        <button
            ref={ref}
            focusKey={focusKey}
            title={title}
            aria-label={title}
            className={`flex items-center justify-center p-2 rounded-full ${className || 'bg-slate-800 hover:bg-slate-600 text-slate-100'} ${focused ? 'focus' : ''}`}
            onClick={onClick}
        >
            {children}
        </button>
    );
}

export default function Header() {
    const { state, dispatch } = useContext(GlobalStateContext);
    const { t } = useTranslation();
    const [fading, setFading] = useState(false);
    const updateInfo = state?.sharedData?.updateInfo;
    const updateStatus = state?.sharedData?.updateStatus;
    const isUpdating = Boolean(updateStatus && ['downloading', 'uploading', 'installing'].includes(updateStatus.status));
    const stateKey = state?.sharedData?.state;
    const hiddenStates = ['service.alreadyRunning', 'service.started', 'service.connected'];
    const showStatusPill = Boolean(stateKey && !hiddenStates.includes(stateKey));

    useEffect(() => {
        setFading(false);
        if (stateKey === 'service.modulesReloaded') {
            const fadeTimer = setTimeout(() => setFading(true), 2500);
            const clearTimer = setTimeout(() => {
                dispatch({ type: 'SET_STATE', payload: null });
                setFading(false);
            }, 3000);
            return () => {
                clearTimeout(fadeTimer);
                clearTimeout(clearTimer);
            };
        }
    }, [stateKey]);

    function handleReloadModules() {
        if (!state?.client) return;
        state.client.reloadModules();
    }

    function handleInstallUpdate() {
        if (!state?.client || !updateInfo?.downloadUrl || isUpdating) return;
        const ok = confirm(t('update.confirm', { version: updateInfo.latestVersion }));
        if (!ok) return;
        dispatch({
            type: 'SET_STATE',
            payload: 'update.downloading'
        });
        state.client.send({
            type: Events.InstallUpdate,
            payload: {
                downloadUrl: updateInfo.downloadUrl
            }
        });
    }

    return (
        <header className="inset-x-0 top-0 bg-slate-700 h-[8vh]">
            <nav aria-label="Global" className="flex items-center justify-between lg:px-8 h-[8vh]">
                <div className="flex lg:flex-1">
                    <a href="#" className="-m-1.5 p-1.5">
                        <img
                            src={TBLogo}
                            className="h-[8vh] w-auto"
                        />
                    </a>
                </div>
                <div className="hidden lg:flex lg:gap-x-12">
                    <div className="mx-auto max-w-[30vw] h-[2.5vh]">
                        <div className="hidden sm:mb-8 sm:flex sm:justify-center">
                            {showStatusPill && (
                                <div className={`relative rounded-full px-3 py-1 text-xl text-gray-200 ring-1 ring-gray-900/10 hover:ring-gray-900/20 transition-opacity duration-500 ${fading ? 'opacity-0' : 'opacity-100'}`}>
                                    {t(stateKey)}
                                    {state?.sharedData?.updateStatus?.detail && isUpdating ? ` (${state.sharedData.updateStatus.detail})` : ''}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
                <div className="hidden lg:flex lg:flex-1 lg:justify-end lg:gap-x-2">
                    {updateInfo?.hasUpdate && (
                        <ActionButton
                            onClick={handleInstallUpdate}
                            title={t('update.available', { version: updateInfo.latestVersion })}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 gap-x-1"
                        >
                            <ArrowDownTrayIcon className="h-[3.5vh] w-[1.8vw]" />
                            <span className="text-base font-semibold">v{updateInfo.latestVersion}</span>
                        </ActionButton>
                    )}
                    <Button route="/" focus={true} focusKey="sn:focusable-item-1">
                        <HomeIcon className="h-[4vh] w-[2vw]" />
                    </Button>
                    <ActionButton onClick={handleReloadModules} title={t('header.reloadModules')}>
                        <ArrowPathIcon className="h-[4vh] w-[2vw]" />
                    </ActionButton>
                    <Button route="/settings">
                        <Cog6ToothIcon className="h-[4vh] w-[2vw]" />
                    </Button>
                    <Button route="/module-manager">
                        <ArchiveBoxIcon className="h-[4vh] w-[2vw]" />
                    </Button>
                    <Button route="/about">
                        <QuestionMarkCircleIcon className="h-[4vh] w-[2vw]" />
                    </Button>
                </div>
            </nav>
        </header>
    );
}