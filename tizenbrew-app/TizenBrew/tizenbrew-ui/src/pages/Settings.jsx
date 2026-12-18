import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useContext } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { useTranslation } from 'react-i18next';
import {
    RocketLaunchIcon,
    ServerStackIcon,
    GlobeAltIcon,
    LanguageIcon,
    NoSymbolIcon,
    CheckCircleIcon
} from '@heroicons/react/16/solid';
import { GlobalStateContext } from '../components/ClientContext.jsx';
import { Events } from '../components/WebSocketClient.js';
import FocusableCard, { getModuleAccent, getMonogram } from '../components/ui/FocusableCard.jsx';

const BASE_PATH = '/tizenbrew-ui/dist/index.html';

const LANGUAGES = [
    { code: 'en', label: 'English' },
    { code: 'da', label: 'Dansk' },
    { code: 'de', label: 'Deutsch' },
    { code: 'es', label: 'Español' },
    { code: 'fr', label: 'Français' },
    { code: 'it', label: 'Italiano' },
    { code: 'nl', label: 'Nederlands' },
    { code: 'pl', label: 'Polski' },
    { code: 'pt-br', label: 'Português (BR)' },
    { code: 'ru', label: 'Русский' },
    { code: 'tr', label: 'Türkçe' },
    { code: 'zh', label: '中文' }
];

export default function Settings() {
    const { state, dispatch } = useContext(GlobalStateContext);
    const loc = useLocation();
    const { t, i18n } = useTranslation();

    let customUA = null;
    try {
        customUA = localStorage.getItem('userAgent');
    } catch (e) {}

    function openNoModulesAlert() {
        dispatch({
            type: 'OPEN_MODAL',
            payload: {
                title: t('settings.noModules'),
                message: t('errors.noModules'),
                isAlert: true
            }
        });
    }

    return (
        <section className="tm-animate-in max-w-[94vw] mx-auto">
            <div className="mb-5">
                <h1 className="text-[3vh] font-bold text-white tracking-tight">
                    {t('header.settings', { defaultValue: 'Settings' })}
                </h1>
                <p className="text-slate-400 text-[1.95vh] mt-1">
                    {t('ui.settingsDesc', { defaultValue: 'Configure autolaunch behavior, User-Agent, and interface language.' })}
                </p>
            </div>

            <div className="tm-grid">
                <div className="tm-grid-item">
                    <FocusableCard
                        focusKey="SETTINGS_AUTOLAUNCH"
                        autoFocus={true}
                        accentBar="#0dc1e9"
                        focusHint={t('ui.pressOkSelect', { defaultValue: 'Press OK to select' })}
                        className="h-[31vh]"
                        onClick={() => {
                            if (!state.sharedData.modules || state.sharedData.modules.length === 0) {
                                return openNoModulesAlert();
                            }
                            loc.route(`${BASE_PATH}/settings/change?type=autolaunch`);
                        }}
                    >
                        <div className="flex items-center mb-3">
                            <div className="h-12 w-12 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 mr-3.5 flex-shrink-0">
                                <RocketLaunchIcon className="h-7 w-7" />
                            </div>
                            <h3 className="text-[2.2vh] font-bold text-white leading-tight">
                                {t('settings.autolaunch')}
                            </h3>
                        </div>
                        <p className="text-slate-300 text-[1.9vh] leading-relaxed tm-clamp-3 mt-1">
                            {t('settings.autolaunchDesc')}
                        </p>
                    </FocusableCard>
                </div>

                <div className="tm-grid-item">
                    <FocusableCard
                        focusKey="SETTINGS_AUTOLAUNCH_SERVICE"
                        accentBar="#818cf8"
                        focusHint={t('ui.pressOkSelect', { defaultValue: 'Press OK to select' })}
                        className="h-[31vh]"
                        onClick={() => {
                            if (!state.sharedData.modules || state.sharedData.modules.length === 0) {
                                return openNoModulesAlert();
                            }
                            loc.route(`${BASE_PATH}/settings/change?type=autolaunchService`);
                        }}
                    >
                        <div className="flex items-center mb-3">
                            <div className="h-12 w-12 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 mr-3.5 flex-shrink-0">
                                <ServerStackIcon className="h-7 w-7" />
                            </div>
                            <h3 className="text-[2.2vh] font-bold text-white leading-tight">
                                {t('settings.autolaunchService')}
                            </h3>
                        </div>
                        <p className="text-slate-300 text-[1.9vh] leading-relaxed tm-clamp-3 mt-1">
                            {t('settings.autolaunchServiceDesc')}
                        </p>
                    </FocusableCard>
                </div>

                <div className="tm-grid-item">
                    <FocusableCard
                        focusKey="SETTINGS_UA"
                        accentBar="#34d399"
                        focusHint={t('ui.pressOkSelect', { defaultValue: 'Press OK to select' })}
                        className="h-[31vh]"
                        onClick={() => loc.route(`${BASE_PATH}/settings/change-ua`)}
                    >
                        <div className="flex items-start justify-between mb-3">
                            <div className="flex items-center min-w-0">
                                <div className="h-12 w-12 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300 mr-3.5 flex-shrink-0">
                                    <GlobeAltIcon className="h-7 w-7" />
                                </div>
                                <div>
                                    <h3 className="text-[2.2vh] font-bold text-white leading-tight">
                                        {t('settings.useragent')}
                                    </h3>
                                    <span className={`inline-block mt-1 text-xs font-semibold px-2 py-0.5 rounded-md ${customUA ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30' : 'bg-slate-800 text-slate-300 border border-slate-700'}`}>
                                        {customUA ? t('ui.custom', { defaultValue: 'Custom' }) : t('settings.default')}
                                    </span>
                                </div>
                            </div>
                        </div>
                        <p className="text-slate-300 text-[1.9vh] leading-relaxed tm-clamp-3 mt-1">
                            {t('settings.useragentDesc')}
                        </p>
                    </FocusableCard>
                </div>

                <div className="tm-grid-item">
                    <FocusableCard
                        focusKey="SETTINGS_LANGUAGE"
                        accentBar="#fbbf24"
                        focusHint={t('ui.pressOkSelect', { defaultValue: 'Press OK to select' })}
                        className="h-[31vh]"
                        onClick={() => loc.route(`${BASE_PATH}/settings/language`)}
                    >
                        <div className="flex items-center mb-3">
                            <div className="h-12 w-12 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300 mr-3.5 flex-shrink-0">
                                <LanguageIcon className="h-7 w-7" />
                            </div>
                            <div>
                                <h3 className="text-[2.2vh] font-bold text-white leading-tight">
                                    {t('settings.language', { defaultValue: 'Language Settings' })}
                                </h3>
                                <span className="inline-block mt-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-800 text-amber-300 border border-slate-700 uppercase">
                                    {(i18n.language || 'en').slice(0, 5)}
                                </span>
                            </div>
                        </div>
                        <p className="text-slate-300 text-[1.9vh] leading-relaxed tm-clamp-3 mt-1">
                            {t('settings.languageDesc', { defaultValue: 'Change the language of the app.' })}
                        </p>
                    </FocusableCard>
                </div>
            </div>
        </section>
    );
}

function Change() {
    const loc = useLocation();
    const { state, dispatch } = useContext(GlobalStateContext);
    const { t } = useTranslation();
    const actionType = (loc.query && loc.query.type) || 'autolaunch';
    const isService = actionType === 'autolaunchService';

    const modules = (state?.sharedData?.modules || []).filter((m) => !isService || Boolean(m.serviceFile));

    function selectModule(module) {
        dispatch({
            type: 'OPEN_MODAL',
            payload: {
                title: module.appName,
                message: t('settings.enableAutolaunchPrompt', { packageName: module.appName }),
                onConfirm: () => {
                    if (state.client) {
                        state.client.send({
                            type: Events.ModuleAction,
                            payload: {
                                action: actionType,
                                module: module.fullName
                            }
                        });
                    }
                    dispatch({
                        type: 'SHOW_TOAST',
                        payload: {
                            message: t('ui.autolaunchUpdated', { defaultValue: 'Autolaunch setting updated.' }),
                            variant: 'success'
                        }
                    });
                    loc.route(`${BASE_PATH}/settings`);
                    setTimeout(() => setFocus('sn:focusable-item-1'), 50);
                }
            }
        });
    }

    function disableAutolaunch() {
        dispatch({
            type: 'OPEN_MODAL',
            payload: {
                title: t('settings.disableAutolaunch'),
                message: t('settings.disableAutolaunchPrompt'),
                danger: true,
                onConfirm: () => {
                    if (state.client) {
                        state.client.send({
                            type: Events.ModuleAction,
                            payload: {
                                action: actionType,
                                module: ''
                            }
                        });
                    }
                    dispatch({
                        type: 'SHOW_TOAST',
                        payload: {
                            message: t('ui.autolaunchUpdated', { defaultValue: 'Autolaunch setting updated.' }),
                            variant: 'success'
                        }
                    });
                    loc.route(`${BASE_PATH}/settings`);
                    setTimeout(() => setFocus('sn:focusable-item-1'), 50);
                }
            }
        });
    }

    return (
        <section className="tm-animate-in max-w-[94vw] mx-auto">
            <div className="mb-5">
                <h1 className="text-[3vh] font-bold text-white tracking-tight">
                    {isService ? t('settings.autolaunchService') : t('settings.autolaunch')}
                </h1>
            </div>

            <div className="tm-grid">
                {modules.map((module, idx) => {
                    const accent = getModuleAccent(module.appName || module.name);
                    const monogram = getMonogram(module.appName || module.name);
                    return (
                        <div key={module.fullName || idx} className="tm-grid-item">
                            <FocusableCard
                                focusKey={`CHANGE_MODULE_${idx}`}
                                autoFocus={idx === 0}
                                accentBar={accent.bar}
                                focusHint={t('ui.pressOkSelect', { defaultValue: 'Press OK to select' })}
                                className="h-[30vh]"
                                onClick={() => selectModule(module)}
                            >
                                <div className="flex items-center mb-3">
                                    <div className={`h-11 w-11 rounded-xl flex items-center justify-center font-bold text-base border flex-shrink-0 mr-3 ${accent.bg} ${accent.text} ${accent.border}`}>
                                        {monogram}
                                    </div>
                                    <div className="min-w-0">
                                        <h3 className="text-[2.2vh] font-bold text-white truncate leading-tight">
                                            {module.appName}
                                        </h3>
                                        {module.version && (
                                            <span className="inline-block mt-1 text-xs font-medium px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700/70">
                                                v{module.version}
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <p className="text-slate-300 text-[1.9vh] leading-relaxed tm-clamp-3 mt-1">
                                    {module.description || module.fullName}
                                </p>
                            </FocusableCard>
                        </div>
                    );
                })}

                <div className="tm-grid-item">
                    <FocusableCard
                        focusKey="CHANGE_DISABLE"
                        autoFocus={modules.length === 0}
                        danger={true}
                        accentBar="#f43f5e"
                        focusHint={t('ui.pressOkSelect', { defaultValue: 'Press OK to select' })}
                        className="h-[30vh]"
                        onClick={disableAutolaunch}
                    >
                        <div className="flex items-center mb-3">
                            <div className="h-11 w-11 rounded-xl bg-rose-500/20 border border-rose-400/30 flex items-center justify-center text-rose-300 mr-3 flex-shrink-0">
                                <NoSymbolIcon className="h-6 w-6" />
                            </div>
                            <h3 className="text-[2.2vh] font-bold text-white leading-tight">
                                {t('settings.disableAutolaunch')}
                            </h3>
                        </div>
                        <p className="text-slate-300 text-[1.9vh] leading-relaxed mt-1">
                            {t('settings.disableAutolaunchPrompt')}
                        </p>
                    </FocusableCard>
                </div>
            </div>
        </section>
    );
}

function LanguageSettings() {
    const loc = useLocation();
    const { dispatch } = useContext(GlobalStateContext);
    const { t, i18n } = useTranslation();
    const currentLang = (i18n.language || 'en').toLowerCase();

    function pickLanguage(code) {
        try {
            localStorage.setItem('tizenmilo_lang', code);
        } catch (e) {}
        i18n.changeLanguage(code);
        dispatch({
            type: 'SHOW_TOAST',
            payload: {
                message: t('ui.languageUpdated', { defaultValue: 'Language updated.' }),
                variant: 'success'
            }
        });
        loc.route(`${BASE_PATH}/settings`);
        setTimeout(() => setFocus('sn:focusable-item-1'), 50);
    }

    return (
        <section className="tm-animate-in max-w-[94vw] mx-auto">
            <div className="mb-5">
                <h1 className="text-[3vh] font-bold text-white tracking-tight">
                    {t('settings.language', { defaultValue: 'Language Settings' })}
                </h1>
            </div>

            <div className="tm-grid">
                {LANGUAGES.map((lang, idx) => {
                    const isActive = currentLang === lang.code || currentLang.startsWith(`${lang.code}-`);
                    return (
                        <div key={lang.code} className="tm-grid-item">
                            <FocusableCard
                                focusKey={`LANG_${lang.code}`}
                                autoFocus={idx === 0}
                                accentBar={isActive ? '#34d399' : '#0dc1e9'}
                                className="py-5 px-6"
                                onClick={() => pickLanguage(lang.code)}
                            >
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h3 className="text-[2.4vh] font-bold text-white">
                                            {lang.label}
                                        </h3>
                                        <span className="text-sm text-slate-400 uppercase font-medium">
                                            {lang.code}
                                        </span>
                                    </div>
                                    {isActive && (
                                        <CheckCircleIcon className="h-7 w-7 text-emerald-400 flex-shrink-0" />
                                    )}
                                </div>
                            </FocusableCard>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}

export {
    Change,
    LanguageSettings
};
