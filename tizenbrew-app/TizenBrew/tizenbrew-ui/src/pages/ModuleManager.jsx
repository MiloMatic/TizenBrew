import { setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useContext, useState, useRef } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { useTranslation } from 'react-i18next';
import {
    PlusCircleIcon,
    CodeBracketIcon,
    TrashIcon,
    ArrowLeftIcon,
    CheckIcon
} from '@heroicons/react/16/solid';
import { GlobalStateContext } from '../components/ClientContext.jsx';
import { Events } from '../components/WebSocketClient.js';
import FocusableCard, { getModuleAccent, getMonogram } from '../components/ui/FocusableCard.jsx';

const BASE_PATH = '/tizenbrew-ui/dist/index.html';

export default function ModuleManager() {
    const { state, dispatch } = useContext(GlobalStateContext);
    const loc = useLocation();
    const { t } = useTranslation();
    const modules = state?.sharedData?.modules || [];

    function handleRemoveModule(module) {
        dispatch({
            type: 'OPEN_MODAL',
            payload: {
                title: module.appName,
                message: t('moduleManager.confirmDelete', { packageName: module.appName }),
                confirmLabel: t('ui.remove', { defaultValue: 'Remove' }),
                danger: true,
                onConfirm: () => {
                    if (state.client) {
                        state.client.send({
                            type: Events.ModuleAction,
                            payload: {
                                action: 'remove',
                                module: module.fullName
                            }
                        });
                        state.client.send({
                            type: Events.GetModules,
                            payload: true
                        });
                    }
                    dispatch({
                        type: 'SHOW_TOAST',
                        payload: {
                            message: t('ui.moduleRemoved', { name: module.appName, defaultValue: `${module.appName} removed.` }),
                            variant: 'success'
                        }
                    });
                    setFocus('sn:focusable-item-1');
                }
            }
        });
    }

    return (
        <section className="tm-animate-in max-w-[94vw] mx-auto">
            <div className="mb-5">
                <h1 className="text-[3vh] font-bold text-white tracking-tight">
                    {t('header.modules', { defaultValue: 'Module Manager' })}
                </h1>
                <p className="text-slate-400 text-[1.95vh] mt-1">
                    {t('ui.manageDesc', { defaultValue: 'Add new modules or select an installed module to remove it.' })}
                </p>
            </div>

            <div className="tm-grid">
                <div className="tm-grid-item">
                    <FocusableCard
                        focusKey="MM_ADD_NPM"
                        autoFocus={true}
                        onClick={() => loc.route(`${BASE_PATH}/module-manager/add?type=npm`)}
                        accentBar="#0dc1e9"
                        focusHint={t('ui.pressOkSelect', { defaultValue: 'Press OK to select' })}
                        className="h-[30vh]"
                    >
                        <div className="flex items-center mb-3">
                            <div className="h-12 w-12 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 mr-3.5 flex-shrink-0">
                                <PlusCircleIcon className="h-7 w-7" />
                            </div>
                            <h3 className="text-[2.3vh] font-bold text-white leading-tight">
                                {t('moduleManager.addNPM')}
                            </h3>
                        </div>
                        <p className="text-slate-300 text-[1.95vh] leading-relaxed tm-clamp-3 mt-1">
                            {t('moduleManager.addNPMDesc')}
                        </p>
                    </FocusableCard>
                </div>

                <div className="tm-grid-item">
                    <FocusableCard
                        focusKey="MM_ADD_GH"
                        onClick={() => loc.route(`${BASE_PATH}/module-manager/add?type=gh`)}
                        accentBar="#a78bfa"
                        focusHint={t('ui.pressOkSelect', { defaultValue: 'Press OK to select' })}
                        className="h-[30vh]"
                    >
                        <div className="flex items-center mb-3">
                            <div className="h-12 w-12 rounded-xl bg-violet-500/20 border border-violet-400/30 flex items-center justify-center text-violet-300 mr-3.5 flex-shrink-0">
                                <CodeBracketIcon className="h-7 w-7" />
                            </div>
                            <h3 className="text-[2.3vh] font-bold text-white leading-tight">
                                {t('moduleManager.addGH')}
                            </h3>
                        </div>
                        <p className="text-slate-300 text-[1.95vh] leading-relaxed tm-clamp-3 mt-1">
                            {t('moduleManager.addGHDesc')}
                        </p>
                    </FocusableCard>
                </div>

                {modules.map((module, moduleIdx) => {
                    const accent = getModuleAccent(module.appName || module.name);
                    const monogram = getMonogram(module.appName || module.name);
                    return (
                        <div key={module.fullName || moduleIdx} className="tm-grid-item">
                            <FocusableCard
                                focusKey={`MM_MODULE_${moduleIdx}`}
                                onClick={() => handleRemoveModule(module)}
                                danger={true}
                                accentBar="#f43f5e"
                                focusHint={t('ui.pressOkRemove', { defaultValue: 'Press OK to remove' })}
                                className="h-[30vh]"
                            >
                                <div className="flex items-start justify-between mb-3">
                                    <div className="flex items-center min-w-0 pr-2">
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
                                    <TrashIcon className="h-5 w-5 text-rose-400/80 flex-shrink-0 mt-1" />
                                </div>
                                <p className="text-slate-300 text-[1.9vh] leading-relaxed tm-clamp-3 mt-1">
                                    {module.description || module.fullName}
                                </p>
                            </FocusableCard>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}

function FormButton({ children, onClick, focusKey, variant = 'secondary' }) {
    const { ref, focused, focusSelf } = useFocusable({
        focusKey,
        onEnterPress: () => {
            if (onClick) onClick();
        }
    });

    const colors = variant === 'primary'
        ? 'bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400'
        : 'bg-slate-800 text-slate-200 hover:bg-slate-700';

    return (
        <button
            ref={ref}
            type="button"
            onClick={onClick}
            onMouseEnter={() => focusSelf()}
            className={`tm-btn flex items-center justify-center px-6 py-3 rounded-xl text-lg cursor-pointer ${colors} ${focused ? 'focus' : ''}`}
        >
            {children}
        </button>
    );
}

function AddModule() {
    const [name, setName] = useState('');
    const loc = useLocation();
    const { state, dispatch } = useContext(GlobalStateContext);
    const inputRef = useRef(null);
    const { t } = useTranslation();

    const moduleType = (loc.query && loc.query.type) || 'npm';
    const isGitHub = moduleType === 'gh';

    const { ref: inputBoxRef, focused: inputFocused, focusSelf } = useFocusable({
        focusKey: 'ADD_MODULE_INPUT',
        onEnterPress: () => {
            if (inputRef.current) inputRef.current.focus();
        }
    });

    useEffect(() => {
        if (inputRef.current) {
            inputRef.current.focus();
        }
    }, []);

    function handleSubmit() {
        const trimmed = name.trim();
        if (!trimmed) {
            if (inputRef.current) inputRef.current.focus();
            return;
        }

        if (state.client) {
            state.client.send({
                type: Events.ModuleAction,
                payload: {
                    action: 'add',
                    module: `${moduleType}/${trimmed}`
                }
            });
            state.client.send({
                type: Events.GetModules,
                payload: true
            });
        }

        dispatch({
            type: 'SHOW_TOAST',
            payload: {
                message: t('ui.moduleAdded', { defaultValue: 'Module added! Reloading list...' }),
                variant: 'success'
            }
        });

        loc.route(`${BASE_PATH}/module-manager`);
        setTimeout(() => setFocus('sn:focusable-item-1'), 50);
    }

    function handleCancel() {
        loc.route(`${BASE_PATH}/module-manager`);
        setTimeout(() => setFocus('sn:focusable-item-1'), 50);
    }

    return (
        <section className="tm-animate-in flex items-center justify-center min-h-[70vh]">
            <div className="w-full max-w-2xl rounded-3xl bg-[#111a2e] border border-slate-700/80 shadow-2xl p-9">
                <div className="flex items-center mb-6">
                    <div className={`h-14 w-14 rounded-2xl flex items-center justify-center mr-4 ${isGitHub ? 'bg-violet-500/20 text-violet-300 border border-violet-400/30' : 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30'}`}>
                        {isGitHub ? <CodeBracketIcon className="h-8 w-8" /> : <PlusCircleIcon className="h-8 w-8" />}
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-white">
                            {isGitHub ? t('moduleManager.addGH') : t('moduleManager.addNPM')}
                        </h1>
                        <p className="text-slate-400 text-base mt-0.5">
                            {isGitHub
                                ? t('ui.exampleGh', { defaultValue: 'e.g. reisxd/TizenTube' })
                                : t('ui.exampleNpm', { defaultValue: 'e.g. @foxreis/tizentube' })}
                        </p>
                    </div>
                </div>

                <div
                    ref={inputBoxRef}
                    onClick={() => {
                        focusSelf();
                        if (inputRef.current) inputRef.current.focus();
                    }}
                    className={`rounded-2xl p-1 bg-slate-900/80 border-2 transition-colors ${inputFocused ? 'border-cyan-400' : 'border-slate-700'}`}
                >
                    <input
                        type="text"
                        ref={inputRef}
                        value={name}
                        onInput={(e) => setName(e.target.value)}
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.keyCode === 13) {
                                e.preventDefault();
                                handleSubmit();
                            }
                        }}
                        className="w-full px-5 py-4 rounded-xl bg-transparent text-white text-xl placeholder-slate-500 focus:outline-none"
                        placeholder={t('moduleManager.moduleName', { type: moduleType })}
                    />
                </div>

                <div className="mt-8 flex items-center justify-end">
                    <div className="mr-4">
                        <FormButton focusKey="ADD_MODULE_CANCEL" onClick={handleCancel} variant="secondary">
                            <ArrowLeftIcon className="h-5 w-5 mr-2" />
                            <span>{t('ui.cancel', { defaultValue: 'Cancel' })}</span>
                        </FormButton>
                    </div>
                    <FormButton focusKey="ADD_MODULE_SUBMIT" onClick={handleSubmit} variant="primary">
                        <CheckIcon className="h-5 w-5 mr-2" />
                        <span>{t('moduleManager.addModule')}</span>
                    </FormButton>
                </div>
            </div>
        </section>
    );
}

export {
    AddModule
};
