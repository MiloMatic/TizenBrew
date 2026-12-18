import { FocusContext, useFocusable, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect } from 'preact/hooks';
import { ExclamationTriangleIcon, InformationCircleIcon } from '@heroicons/react/16/solid';
import { useTranslation } from 'react-i18next';

function ModalButton({ label, onClick, focusKey, variant = 'secondary', autoFocus = false }) {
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

    let colorClasses = 'bg-slate-800 text-slate-200 hover:bg-slate-700';
    if (variant === 'primary') {
        colorClasses = 'bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400';
    } else if (variant === 'danger') {
        colorClasses = 'bg-rose-600 text-white font-semibold hover:bg-rose-500';
    }

    return (
        <button
            ref={ref}
            type="button"
            onClick={onClick}
            onMouseEnter={() => focusSelf()}
            className={`tm-btn px-7 py-3 rounded-xl text-lg cursor-pointer ${colorClasses} ${focused ? 'focus' : ''}`}
        >
            {label}
        </button>
    );
}

export default function Modal({ modal, onClose }) {
    const { t } = useTranslation();
    const { ref, focusKey } = useFocusable({
        focusKey: 'TM_MODAL_ROOT',
        isFocusBoundary: true,
        trackChildren: true
    });

    useEffect(() => {
        if (!modal) return;
        const timer = setTimeout(() => {
            setFocus(modal.isAlert ? 'TM_MODAL_CONFIRM' : (modal.danger ? 'TM_MODAL_CANCEL' : 'TM_MODAL_CONFIRM'));
        }, 30);
        return () => clearTimeout(timer);
    }, [modal]);

    if (!modal) return null;

    const handleConfirm = () => {
        const cb = modal.onConfirm;
        onClose();
        if (cb) cb();
    };

    const handleCancel = () => {
        const cb = modal.onCancel;
        onClose();
        if (cb) cb();
    };

    return (
        <FocusContext.Provider value={focusKey}>
            <div
                ref={ref}
                role="dialog"
                aria-modal="true"
                aria-labelledby="tm-modal-title"
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-6"
            >
                <div className="tm-modal-in w-full max-w-2xl rounded-3xl bg-[#111a2e] border border-slate-700/80 shadow-2xl p-8">
                    <div className="flex items-start">
                        <div className={`flex-shrink-0 flex items-center justify-center h-14 w-14 rounded-2xl mr-5 ${modal.danger ? 'bg-rose-500/15 text-rose-400' : 'bg-cyan-500/15 text-cyan-400'}`}>
                            {modal.danger ? (
                                <ExclamationTriangleIcon className="h-8 w-8" />
                            ) : (
                                <InformationCircleIcon className="h-8 w-8" />
                            )}
                        </div>
                        <div className="flex-1 min-w-0">
                            <h2 id="tm-modal-title" className="text-2xl font-bold text-white">
                                {modal.title}
                            </h2>
                            {modal.message && (
                                <p className="mt-3 text-lg text-slate-300 leading-relaxed whitespace-pre-line break-words">
                                    {modal.message}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="mt-8 flex items-center justify-end">
                        {!modal.isAlert && (
                            <div className="mr-4">
                                <ModalButton
                                    focusKey="TM_MODAL_CANCEL"
                                    label={modal.cancelLabel || t('ui.cancel', { defaultValue: 'Cancel' })}
                                    variant="secondary"
                                    autoFocus={Boolean(modal.danger)}
                                    onClick={handleCancel}
                                />
                            </div>
                        )}
                        <ModalButton
                            focusKey="TM_MODAL_CONFIRM"
                            label={modal.confirmLabel || (modal.isAlert ? t('ui.ok', { defaultValue: 'OK' }) : t('ui.confirm', { defaultValue: 'Confirm' }))}
                            variant={modal.danger ? 'danger' : 'primary'}
                            autoFocus={!modal.danger || Boolean(modal.isAlert)}
                            onClick={handleConfirm}
                        />
                    </div>
                </div>
            </div>
        </FocusContext.Provider>
    );
}
