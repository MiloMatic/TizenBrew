import { useContext } from 'preact/hooks';
import { useTranslation } from 'react-i18next';
import { GlobeAltIcon, CheckCircleIcon, ArrowUturnLeftIcon } from '@heroicons/react/16/solid';
import { GlobalStateContext } from '../components/ClientContext.jsx';
import FocusableCard from '../components/ui/FocusableCard.jsx';

function exitAppIntentionally() {
    if (typeof window.__TM_MARK_INTENTIONAL_EXIT__ === 'function') {
        window.__TM_MARK_INTENTIONAL_EXIT__();
    }
    try {
        tizen.application.getCurrentApplication().exit();
    } catch (e) {}
}

function fetchDeviceUserAgent() {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', 'http://127.0.0.1:8001/api/v2/', true);
        xhr.timeout = 4000;
        xhr.onload = () => {
            try {
                const apiData = JSON.parse(xhr.responseText);
                const firmware = tizen.systeminfo.getCapability('http://tizen.org/custom/sw_version');
                const model = tizen.systeminfo.getCapability('http://tizen.org/system/model_name');
                const rawModel = apiData && apiData.device && apiData.device.model ? String(apiData.device.model) : '';
                const parts = rawModel.split('_');
                const chipsetModel = parts.length > 1 ? parts[1] : rawModel;
                if (!chipsetModel) {
                    return reject(new Error('Could not read TV chipset model'));
                }
                const deviceName = `_TV_${chipsetModel}`;
                resolve(`${window.navigator.userAgent}, ${deviceName}/${firmware} (Samsung, ${model}, Wired)`);
            } catch (e) {
                reject(new Error('Failed to parse device API response'));
            }
        };
        xhr.onerror = () => reject(new Error('Failed to contact TV device API'));
        xhr.ontimeout = () => reject(new Error('Timed out contacting TV device API'));
        try {
            xhr.send();
        } catch (e) {
            reject(e);
        }
    });
}

const UserAgents = [
    {
        name: 'UE50MU7000',
        worksOnTizen: 3,
        userAgent: 'Mozilla/5.0 (LINUX; Tizen/3.0/2017.1.0) Cobalt/9.lts-gold (unlike Gecko) gles Evergreen/1.0.0 Starboard/9, Samsung_TV_KANTM_2017/T-MDEUC-1420.0 (Samsung, UE50MU7000, Wired)'
    },
    {
        name: 'QN55Q80AAFXZA',
        worksOnTizen: 6,
        userAgent: 'Mozilla/5.0 (LINUX; Tizen/6.0/2021.1.3) Cobalt/21.lts.4.302899-gold (unlike Gecko) v8/7.7.299.8-jit gles Evergreen/1.4.3 Starboard/12, Samsung_TV_NIKEM2_2021/T-NKM2AKUC-2111.1 (Samsung, QN55Q80AAFXZA, Wired)'
    },
    {
        name: 'settings.uaBasedOnDevice',
        userAgent: fetchDeviceUserAgent
    }
];

export default function UserAgentSettings() {
    const { dispatch } = useContext(GlobalStateContext);
    const { t } = useTranslation();

    let activeUA = null;
    try {
        activeUA = localStorage.getItem('userAgent');
    } catch (e) {}

    function openConfirmModal(ua, userAgent) {
        dispatch({
            type: 'OPEN_MODAL',
            payload: {
                title: t(ua.name),
                message: `${t('settings.setUaTo', { userAgent })}\n\n${t('settings.uaNegativeEffects')}`,
                onConfirm: () => {
                    try {
                        localStorage.setItem('userAgent', userAgent);
                    } catch (e) {}
                    dispatch({
                        type: 'OPEN_MODAL',
                        payload: {
                            title: t('settings.useragent'),
                            message: t('settings.uaSetRelaunch'),
                            isAlert: true,
                            onConfirm: exitAppIntentionally
                        }
                    });
                }
            }
        });
    }

    function handleSelectUA(ua) {
        if (typeof ua.userAgent === 'function') {
            Promise.resolve()
                .then(() => ua.userAgent())
                .then((resolvedUA) => openConfirmModal(ua, resolvedUA))
                .catch((e) => {
                    dispatch({
                        type: 'SHOW_TOAST',
                        payload: {
                            message: (e && e.message) || 'Could not detect device User-Agent.',
                            variant: 'error'
                        }
                    });
                });
            return;
        }
        openConfirmModal(ua, ua.userAgent);
    }

    function handleResetDefault() {
        try {
            localStorage.removeItem('userAgent');
        } catch (e) {}
        dispatch({
            type: 'OPEN_MODAL',
            payload: {
                title: t('settings.default'),
                message: t('settings.uaSetRelaunch'),
                isAlert: true,
                onConfirm: exitAppIntentionally
            }
        });
    }

    return (
        <section className="tm-animate-in max-w-[94vw] mx-auto">
            <div className="mb-5">
                <h1 className="text-[3vh] font-bold text-white tracking-tight">
                    {t('settings.useragent')}
                </h1>
                <p className="text-slate-400 text-[1.95vh] mt-1">
                    {t('settings.useragentDesc')}
                </p>
            </div>

            <div className="tm-grid">
                {UserAgents.map((ua, idx) => {
                    const isActive = typeof ua.userAgent === 'string' && activeUA === ua.userAgent;
                    return (
                        <div key={idx} className="tm-grid-item">
                            <FocusableCard
                                focusKey={`UA_ITEM_${idx}`}
                                autoFocus={idx === 0}
                                accentBar={isActive ? '#34d399' : '#0dc1e9'}
                                focusHint={t('ui.pressOkSelect', { defaultValue: 'Press OK to select' })}
                                className="h-[30vh]"
                                onClick={() => handleSelectUA(ua)}
                            >
                                <div className="flex items-start justify-between mb-3">
                                    <div className="flex items-center min-w-0 pr-2">
                                        <div className="h-11 w-11 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 mr-3 flex-shrink-0">
                                            <GlobeAltIcon className="h-6 w-6" />
                                        </div>
                                        <h3 className="text-[2.1vh] font-bold text-white leading-tight">
                                            {t(ua.name)}
                                        </h3>
                                    </div>
                                    {isActive && (
                                        <span className="flex items-center text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 flex-shrink-0">
                                            <CheckCircleIcon className="h-3.5 w-3.5 mr-1" />
                                            {t('ui.active', { defaultValue: 'Active' })}
                                        </span>
                                    )}
                                </div>
                                <p className="text-slate-300 text-[1.9vh] leading-relaxed mt-1">
                                    {ua.worksOnTizen ? t('settings.worksOnTizen', { version: ua.worksOnTizen }) : t('settings.uaNegativeEffects')}
                                </p>
                            </FocusableCard>
                        </div>
                    );
                })}

                <div className="tm-grid-item">
                    <FocusableCard
                        focusKey="UA_DEFAULT"
                        accentBar={!activeUA ? '#34d399' : '#94a3b8'}
                        focusHint={t('ui.pressOkSelect', { defaultValue: 'Press OK to select' })}
                        className="h-[30vh]"
                        onClick={handleResetDefault}
                    >
                        <div className="flex items-start justify-between mb-3">
                            <div className="flex items-center">
                                <div className="h-11 w-11 rounded-xl bg-slate-700/60 border border-slate-600/60 flex items-center justify-center text-slate-200 mr-3 flex-shrink-0">
                                    <ArrowUturnLeftIcon className="h-6 w-6" />
                                </div>
                                <h3 className="text-[2.1vh] font-bold text-white leading-tight">
                                    {t('settings.default')}
                                </h3>
                            </div>
                            {!activeUA && (
                                <span className="flex items-center text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 flex-shrink-0">
                                    <CheckCircleIcon className="h-3.5 w-3.5 mr-1" />
                                    {t('ui.active', { defaultValue: 'Active' })}
                                </span>
                            )}
                        </div>
                        <p className="text-slate-300 text-[1.9vh] leading-relaxed mt-1">
                            Reset User-Agent back to the TV default.
                        </p>
                    </FocusableCard>
                </div>
            </div>
        </section>
    );
}
