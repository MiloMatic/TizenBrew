import { LocationProvider, ErrorBoundary, Router, Route, useLocation } from 'preact-iso';
import { useEffect, useContext } from 'preact/hooks';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import Home from './pages/Home.jsx';
import ModuleManager, { AddModule } from './pages/ModuleManager.jsx';
import Header from './components/Header.jsx';
import { GlobalStateContext } from './components/ClientContext.jsx';
import Client from './components/WebSocketClient.js';
import Settings, { Change, LanguageSettings } from './pages/Settings.jsx';
import About from './pages/About.jsx';
import UserAgentSettings from './pages/UserAgentSettings.jsx';
import Modal from './components/ui/Modal.jsx';
import RemoteHintsBar from './components/ui/RemoteHintsBar.jsx';
import { ErrorBanner, Toast, LaunchingOverlay } from './components/ui/ToastBanner.jsx';
import './components/i18n.js';

const BASE_PATH = '/tizenbrew-ui/dist/index.html';

function AppShell() {
    const context = useContext(GlobalStateContext);
    const { state, dispatch } = context;
    const location = useLocation();

    window.dispatch = dispatch;
    window.state = state;

    useEffect(() => {
        if (state.sharedData.error && state.sharedData.error.disappear) {
            const timer = setTimeout(() => {
                dispatch({
                    type: 'SET_ERROR',
                    payload: {
                        message: null,
                        args: null,
                        disappear: false
                    }
                });
            }, 5000);
            return () => clearTimeout(timer);
        }
    }, [state.sharedData.error, dispatch]);

    useEffect(() => {
        if (state.toast) {
            const timer = setTimeout(() => {
                dispatch({ type: 'CLEAR_TOAST' });
            }, state.toast.duration || 3200);
            return () => clearTimeout(timer);
        }
    }, [state.toast, dispatch]);

    useEffect(() => {
        if (!window.setClient) {
            startService(context);
            window.setClient = true;
        }
    }, []);

    // Global Samsung TV remote & keyboard shortcuts
    useEffect(() => {
        function handleKeyDown(e) {
            const activeTag = document.activeElement && document.activeElement.tagName;
            const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';

            // Arrow Up disables autolaunch
            if (e.keyCode === 38) {
                window.shouldDisableAutoLaunch = true;
            }

            // Return (Tizen 10009) or Escape (27)
            if (e.keyCode === 10009 || e.keyCode === 27) {
                e.preventDefault();
                if (state.modal) {
                    dispatch({ type: 'CLOSE_MODAL' });
                    setFocus('sn:focusable-item-1');
                    return;
                }
                const path = location.path || window.location.pathname;
                const isRoot = path === BASE_PATH || path === `${BASE_PATH}/` || path === '/tizenbrew-ui/dist/' || path === '/';
                if (!isRoot) {
                    history.back();
                    setTimeout(() => setFocus('sn:focusable-item-1'), 50);
                } else if (e.keyCode === 10009) {
                    try {
                        tizen.application.getCurrentApplication().exit();
                    } catch (err) {}
                }
                return;
            }

            if (isTyping || state.modal) return;

            // Samsung TV Color Keys: Red (403), Green (404), Yellow (405), Blue (406)
            if (e.keyCode === 403) {
                if (state.client) state.client.reloadModules();
            } else if (e.keyCode === 404) {
                location.route(`${BASE_PATH}/module-manager`);
            } else if (e.keyCode === 405) {
                location.route(`${BASE_PATH}/settings`);
            } else if (e.keyCode === 406) {
                location.route(`${BASE_PATH}/about`);
            }
        }

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [state.modal, state.client, location, dispatch]);

    return (
        <div className="tm-app-bg h-screen w-screen flex flex-col overflow-hidden text-slate-100">
            <Header />
            <ErrorBanner error={state.sharedData.error} />
            <main className="flex-1 min-h-0 tm-scroll px-8 py-6">
                <Router>
                    <Route component={Home} path={BASE_PATH} />
                    <Route component={ModuleManager} path={`${BASE_PATH}/module-manager`} />
                    <Route component={AddModule} path={`${BASE_PATH}/module-manager/add`} />
                    <Route component={Settings} path={`${BASE_PATH}/settings`} />
                    <Route component={Change} path={`${BASE_PATH}/settings/change`} />
                    <Route component={UserAgentSettings} path={`${BASE_PATH}/settings/change-ua`} />
                    <Route component={LanguageSettings} path={`${BASE_PATH}/settings/language`} />
                    <Route component={About} path={`${BASE_PATH}/about`} />
                    <Route default component={Home} />
                </Router>
            </main>
            <RemoteHintsBar
                onReload={() => state.client && state.client.reloadModules()}
                onModules={() => location.route(`${BASE_PATH}/module-manager`)}
                onSettings={() => location.route(`${BASE_PATH}/settings`)}
                onAbout={() => location.route(`${BASE_PATH}/about`)}
            />
            <Toast toast={state.toast} />
            <LaunchingOverlay module={state.sharedData.launchingModule} />
            {state.modal && (
                <Modal
                    modal={state.modal}
                    onClose={() => dispatch({ type: 'CLOSE_MODAL' })}
                />
            )}
        </div>
    );
}

export default function App() {
    return (
        <ErrorBoundary>
            <LocationProvider>
                <AppShell />
            </LocationProvider>
        </ErrorBoundary>
    );
}

function startService(context) {
    let testWS;
    try {
        testWS = new WebSocket('ws://localhost:8081');
    } catch (e) {
        return;
    }

    const earlyMessages = [];
    testWS.onmessage = (event) => {
        earlyMessages.push(event);
    };

    testWS.onerror = () => {
        try {
            if (typeof tizen === 'undefined') return;
            const pkgId = tizen.application.getCurrentApplication().appInfo.packageId;
            const serviceId = pkgId + ".StandaloneService";

            tizen.application.launchAppControl(
                new tizen.ApplicationControl("http://tizen.org/appcontrol/operation/service"),
                serviceId,
                function () {
                    context.dispatch({
                        type: 'SET_STATE',
                        payload: 'service.started'
                    });
                    window.location.reload();
                },
                function (e) {
                    context.dispatch({
                        type: 'SET_ERROR',
                        payload: {
                            message: `Launch Service failed: ${e.message}`,
                            disappear: false
                        }
                    });
                }
            );
        } catch (err) {}
    };

    testWS.onopen = () => {
        context.dispatch({
            type: 'SET_STATE',
            payload: 'service.alreadyRunning'
        });

        context.dispatch({
            type: 'SET_CLIENT',
            payload: new Client(context, testWS, earlyMessages)
        });
    };
}
