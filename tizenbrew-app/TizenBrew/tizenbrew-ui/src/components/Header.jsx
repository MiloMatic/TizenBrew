import {
    Cog6ToothIcon,
    ArchiveBoxIcon,
    HomeIcon,
    QuestionMarkCircleIcon,
    ArrowPathIcon,
    ArrowDownTrayIcon
} from '@heroicons/react/16/solid';
import { useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useContext, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { GlobalStateContext } from './ClientContext.jsx';
import { Events } from './WebSocketClient.js';
import TBLogo from '../assets/tizenbrew.svg';
import { useTranslation } from 'react-i18next';

const BASE_PATH = '/tizenbrew-ui/dist/index.html';

function NavButton({ icon: Icon, label, route, autoFocus = false, focusKey, isActive }) {
    const location = useLocation();
    const navigate = () => {
        const target = route === '/' ? BASE_PATH : `${BASE_PATH}${route}`;
        location.route(target);
    };

    const { ref, focusSelf, focused } = useFocusable({
        focusKey,
        onEnterPress: navigate
    });

    useEffect(() => {
        if (autoFocus) {
            focusSelf();
        }
    }, [autoFocus, focusSelf]);

    return (
        <button
            ref={ref}
            type="button"
            aria-label={label}
            aria-current={isActive ? 'page' : undefined}
            onClick={navigate}
            onMouseEnter={() => focusSelf()}
            className={`tm-btn flex items-center justify-center px-3.5 py-2 rounded-full cursor-pointer text-base font-medium ${
                isActive
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40'
                    : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700/90'
            } ${focused ? 'focus' : ''}`}
        >
            <Icon className="h-[2.8vh] w-[2.8vh] flex-shrink-0" />
            <span className="ml-2 hidden xl:inline text-[1.85vh] leading-none">{label}</span>
        </button>
    );
}

function ActionButton({ children, onClick, title, focusKey, className = '' }) {
    const { ref, focused, focusSelf } = useFocusable({
        focusKey,
        onEnterPress: () => {
            if (onClick) onClick();
        }
    });

    return (
        <button
            ref={ref}
            type="button"
            title={title}
            aria-label={title}
            onClick={onClick}
            onMouseEnter={() => focusSelf()}
            className={`tm-btn flex items-center justify-center px-3.5 py-2 rounded-full cursor-pointer ${
                className || 'bg-slate-800/90 hover:bg-slate-700/90 text-slate-200'
            } ${focused ? 'focus' : ''}`}
        >
            {children}
        </button>
    );
}

export default function Header() {
    const { state, dispatch } = useContext(GlobalStateContext);
    const location = useLocation();
    const { t } = useTranslation();
    const [fading, setFading] = useState(false);

    const updateInfo = state?.sharedData?.updateInfo;
    const updateStatus = state?.sharedData?.updateStatus;
    const connected = Boolean(state?.sharedData?.connected);
    const isUpdating = Boolean(updateStatus && ['downloading', 'uploading', 'installing'].includes(updateStatus.status));
    const stateKey = state?.sharedData?.state;
    const isReloading = stateKey === 'service.reloadingModules';
    const hiddenStates = ['service.alreadyRunning', 'service.started', 'service.connected'];
    const showStatusPill = Boolean(stateKey && !hiddenStates.includes(stateKey));

    const currentPath = location.path || BASE_PATH;
    const isHome = currentPath === BASE_PATH || currentPath === `${BASE_PATH}/` || currentPath === '/tizenbrew-ui/dist/' || currentPath === '/';
    const isModules = currentPath.includes('/module-manager');
    const isSettings = currentPath.includes('/settings');
    const isAbout = currentPath.includes('/about');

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
    }, [stateKey, dispatch]);

    function handleReloadModules() {
        if (!state?.client) return;
        state.client.reloadModules();
    }

    function handleInstallUpdate() {
        if (!state?.client || !updateInfo?.downloadUrl || isUpdating) return;
        dispatch({
            type: 'OPEN_MODAL',
            payload: {
                title: t('update.available', { version: updateInfo.latestVersion }),
                message: t('update.confirm', { version: updateInfo.latestVersion }),
                confirmLabel: t('ui.confirm', { defaultValue: 'Confirm' }),
                onConfirm: () => {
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
            }
        });
    }

    return (
        <header className="h-[9.5vh] px-8 bg-[#0b1222]/95 border-b border-slate-800/90 flex items-center justify-between flex-shrink-0">
            <div className="flex items-center">
                <img
                    src={TBLogo}
                    alt="TizenMilo"
                    className="h-[6.2vh] w-auto"
                />
                <span
                    title={connected ? 'Service Connected' : 'Connecting...'}
                    className={`ml-3 h-2.5 w-2.5 rounded-full flex-shrink-0 ${
                        connected ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-amber-400'
                    }`}
                />
            </div>

            <div className="flex-1 flex justify-center px-4">
                {showStatusPill && (
                    <div
                        className={`flex items-center rounded-full px-4 py-1.5 text-[1.9vh] font-medium bg-slate-800/95 border border-cyan-500/35 text-cyan-100 shadow-lg transition-opacity duration-500 ${
                            fading ? 'opacity-0' : 'opacity-100'
                        }`}
                    >
                        {(isReloading || isUpdating) && (
                            <span className="inline-block h-4 w-4 mr-2.5 rounded-full border-2 border-cyan-400/30 border-t-cyan-300 tm-spin flex-shrink-0" />
                        )}
                        <span>
                            {t(stateKey)}
                            {updateStatus?.detail && isUpdating ? ` (${updateStatus.detail})` : ''}
                        </span>
                    </div>
                )}
            </div>

            <nav aria-label="Global" className="flex items-center">
                {updateInfo?.hasUpdate && (
                    <div className="mr-2.5">
                        <ActionButton
                            focusKey="HEADER_UPDATE"
                            onClick={handleInstallUpdate}
                            title={t('update.available', { version: updateInfo.latestVersion })}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white px-4"
                        >
                            <ArrowDownTrayIcon className="h-[2.6vh] w-[2.6vh] mr-1.5" />
                            <span className="text-[1.85vh] font-semibold leading-none">v{updateInfo.latestVersion}</span>
                        </ActionButton>
                    </div>
                )}

                <div className="mr-2">
                    <NavButton
                        icon={HomeIcon}
                        label={t('header.home', { defaultValue: 'Home' })}
                        route="/"
                        autoFocus={true}
                        focusKey="sn:focusable-item-1"
                        isActive={isHome}
                    />
                </div>
                <div className="mr-2">
                    <ActionButton
                        focusKey="HEADER_RELOAD"
                        onClick={handleReloadModules}
                        title={t('header.reloadModules', { defaultValue: 'Reload Modules' })}
                    >
                        <ArrowPathIcon className={`h-[2.8vh] w-[2.8vh] ${isReloading ? 'tm-spin text-cyan-300' : ''}`} />
                    </ActionButton>
                </div>
                <div className="mr-2">
                    <NavButton
                        icon={ArchiveBoxIcon}
                        label={t('header.modules', { defaultValue: 'Modules' })}
                        route="/module-manager"
                        focusKey="HEADER_MODULES"
                        isActive={isModules}
                    />
                </div>
                <div className="mr-2">
                    <NavButton
                        icon={Cog6ToothIcon}
                        label={t('header.settings', { defaultValue: 'Settings' })}
                        route="/settings"
                        focusKey="HEADER_SETTINGS"
                        isActive={isSettings}
                    />
                </div>
                <div>
                    <NavButton
                        icon={QuestionMarkCircleIcon}
                        label={t('header.about', { defaultValue: 'About' })}
                        route="/about"
                        focusKey="HEADER_ABOUT"
                        isActive={isAbout}
                    />
                </div>
            </nav>
        </header>
    );
}
