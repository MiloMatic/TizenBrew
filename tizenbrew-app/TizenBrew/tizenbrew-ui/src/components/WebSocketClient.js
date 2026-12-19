const WS_URL = 'ws://127.0.0.1:8081';

const Events = {
    Ready: -1,
    AppControlData: 0,
    GetDebugStatus: 1,
    CanLaunchInDebug: 2,
    ReLaunchInDebug: 3,
    GetModules: 4,
    LaunchModule: 5,
    StartService: 6,
    GetServiceStatuses: 7,
    Error: 8,
    CanLaunchModules: 9,
    ModuleAction: 10,
    CheckUpdate: 11,
    InstallUpdate: 12
};

function registerModuleKeys(keys) {
    if (!Array.isArray(keys)) return;
    try {
        if (typeof tizen === 'undefined' || !tizen.tvinputdevice) return;
        for (let i = 0; i < keys.length; i++) {
            try {
                tizen.tvinputdevice.registerKey(keys[i]);
            } catch (err) {}
        }
    } catch (e) {}
}

function markHealthy() {
    if (typeof window.__TM_MARK_HEALTHY__ === 'function') {
        window.__TM_MARK_HEALTHY__();
    }
}

function markIntentionalExit() {
    if (typeof window.__TM_MARK_INTENTIONAL_EXIT__ === 'function') {
        window.__TM_MARK_INTENTIONAL_EXIT__();
    }
}

function extendWatchdog(ms) {
    if (typeof window.__TM_EXTEND_WATCHDOG__ === 'function') {
        window.__TM_EXTEND_WATCHDOG__(ms);
    }
}

function getSafeTvIp() {
    try {
        if (typeof webapis !== 'undefined' && webapis.network && typeof webapis.network.getIp === 'function') {
            const ip = webapis.network.getIp();
            if (typeof ip === 'string' && ip.length > 0 && ip !== '0.0.0.0') {
                return ip;
            }
        }
    } catch (e) {}
    return '127.0.0.1';
}

class Client {
    constructor(dispatch) {
        this.dispatch = dispatch;
        this.socket = null;
        this.pendingEvents = [];
        this.modulesLoaded = false;
        this.modules = [];
        this.isReloadingModules = false;
        this.checkedForUpdate = false;
        this.serviceLaunchAttempted = false;
        this.hasEverConnected = false;
        this.isRelaunchingInDebug = false;
        this.isNavigatingToModule = false;
        this.destroyed = false;

        this.connectAttempt = 0;
        this.canLaunchRetryCount = 0;
        this.modulesRetryCount = 0;

        this.reconnectTimer = null;
        this.modulesPollTimer = null;
        this.canLaunchRetryTimer = null;
        this.exitFallbackTimer = null;
        this.visibilityHandler = null;

        this.start();
    }

    start() {
        if (this.destroyed) return;

        // If Samsung Smart Hub prelaunched the app hidden in background, wait until visible
        if (typeof document !== 'undefined' && typeof document.hidden === 'boolean' && document.hidden) {
            this.visibilityHandler = () => {
                if (!document.hidden && !this.destroyed) {
                    document.removeEventListener('visibilitychange', this.visibilityHandler);
                    this.visibilityHandler = null;
                    this.connect();
                }
            };
            document.addEventListener('visibilitychange', this.visibilityHandler);
            return;
        }

        this.connect();
    }

    clearTimers() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        if (this.modulesPollTimer) {
            clearTimeout(this.modulesPollTimer);
            this.modulesPollTimer = null;
        }
        if (this.canLaunchRetryTimer) {
            clearTimeout(this.canLaunchRetryTimer);
            this.canLaunchRetryTimer = null;
        }
        if (this.exitFallbackTimer) {
            clearTimeout(this.exitFallbackTimer);
            this.exitFallbackTimer = null;
        }
    }

    destroy() {
        this.destroyed = true;
        this.clearTimers();
        if (this.visibilityHandler) {
            document.removeEventListener('visibilitychange', this.visibilityHandler);
            this.visibilityHandler = null;
        }
        this.cleanupSocket();
    }

    cleanupSocket() {
        if (this.socket) {
            try {
                this.socket.onopen = null;
                this.socket.onmessage = null;
                this.socket.onerror = null;
                this.socket.onclose = null;
                this.socket.close();
            } catch (e) {}
            this.socket = null;
        }
    }

    connect() {
        if (this.destroyed || this.isRelaunchingInDebug || this.isNavigatingToModule) return;
        this.cleanupSocket();

        let ws;
        try {
            ws = new WebSocket(WS_URL);
        } catch (e) {
            this.scheduleReconnect();
            return;
        }

        this.socket = ws;
        let opened = false;

        ws.onopen = () => {
            if (this.destroyed || this.socket !== ws) return;
            opened = true;
            this.connectAttempt = 0;
            this.hasEverConnected = true;
            this.dispatch({
                type: 'SET_STATE',
                payload: this.serviceLaunchAttempted ? 'service.started' : 'service.alreadyRunning'
            });
            this.onOpen();
        };

        ws.onmessage = (event) => {
            if (this.destroyed || this.socket !== ws) return;
            this.onMessage(event);
        };

        ws.onerror = () => {
            if (this.destroyed || this.socket !== ws) return;
            this.dispatch({ type: 'SET_CONNECTED', payload: false });

            if (!opened && !this.serviceLaunchAttempted && typeof tizen !== 'undefined') {
                this.launchTizenService();
            }
        };

        ws.onclose = () => {
            if (this.destroyed || this.socket !== ws) return;
            this.dispatch({ type: 'SET_CONNECTED', payload: false });
            this.socket = null;

            if (this.isRelaunchingInDebug || this.isNavigatingToModule) {
                return;
            }

            if (!opened && !this.serviceLaunchAttempted && typeof tizen !== 'undefined') {
                this.launchTizenService();
                return;
            }

            this.scheduleReconnect();
        };
    }

    launchTizenService() {
        if (this.serviceLaunchAttempted || this.destroyed) return;
        this.serviceLaunchAttempted = true;
        extendWatchdog(25000);

        try {
            const pkgId = tizen.application.getCurrentApplication().appInfo.packageId;
            const serviceId = `${pkgId}.StandaloneService`;

            tizen.application.launchAppControl(
                new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/service'),
                serviceId,
                () => {
                    if (this.destroyed) return;
                    this.dispatch({
                        type: 'SET_STATE',
                        payload: 'service.started'
                    });
                    // Wait in-place for the service to bind 127.0.0.1:8081 - NEVER reload the page!
                    this.scheduleReconnect(300);
                },
                (e) => {
                    if (this.destroyed) return;
                    markHealthy();
                    this.dispatch({
                        type: 'SET_ERROR',
                        payload: {
                            message: `Launch Service failed: ${e && e.message ? e.message : e}`,
                            disappear: false
                        }
                    });
                }
            );
        } catch (err) {
            this.scheduleReconnect(500);
        }
    }

    scheduleReconnect(overrideDelayMs) {
        if (this.destroyed || this.isRelaunchingInDebug || this.isNavigatingToModule || this.reconnectTimer) {
            return;
        }

        this.connectAttempt += 1;
        const maxInitialAttempts = 25;

        if (!this.hasEverConnected && this.connectAttempt > maxInitialAttempts) {
            markHealthy();
            this.dispatch({
                type: 'SET_ERROR',
                payload: {
                    message: 'errors.serviceDidntConnectYet',
                    disappear: false
                }
            });
            return;
        }

        // Fast initial polling while service starts (250ms -> 400ms -> 600ms -> 800ms -> 1200ms)
        const delayMs = typeof overrideDelayMs === 'number'
            ? overrideDelayMs
            : Math.min(2000, 200 + this.connectAttempt * 150);

        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
        }, delayMs);
    }

    onOpen() {
        this.dispatch({ type: 'SET_CONNECTED', payload: true });

        let data = [];
        try {
            if (typeof tizen !== 'undefined') {
                data = tizen.application.getCurrentApplication().getRequestedAppControl().appControl.data || [];
            }
        } catch (e) {}

        if (data.length > 0 && data[0].value && data[0].value.length > 0) {
            // TizenBrew allows other apps to launch a specific module outside of the TizenBrew app.
            try {
                const parsedData = JSON.parse(data[0].value[0]);
                const moduleName = parsedData.moduleName;
                const moduleType = parsedData.moduleType;
                const args = parsedData.args;

                if (!moduleName || !moduleType) {
                    return this.send({ type: Events.GetDebugStatus });
                }

                this.send({
                    type: Events.AppControlData,
                    payload: {
                        package: `${moduleType}/${moduleName}`,
                        args
                    }
                });
            } catch (e) {
                this.send({ type: Events.GetDebugStatus });
            }
        } else {
            this.send({ type: Events.GetDebugStatus });
        }
    }

    performIntentionalExit() {
        if (this.exitFallbackTimer) {
            clearTimeout(this.exitFallbackTimer);
            this.exitFallbackTimer = null;
        }
        markIntentionalExit();
        this.cleanupSocket();
        try {
            if (typeof tizen !== 'undefined') {
                tizen.application.getCurrentApplication().exit();
            }
        } catch (e) {}
    }

    navigateToUrl(url) {
        if (!url) return;
        this.isNavigatingToModule = true;
        markIntentionalExit();
        window.location.href = url;
    }

    onMessage(event) {
        let data;
        try {
            data = JSON.parse(event.data);
        } catch (e) {
            return;
        }
        if (!data || typeof data !== 'object') return;
        const { type, payload } = data;

        switch (type) {
            case Events.AppControlData: {
                this.send({ type: Events.GetDebugStatus });
                break;
            }

            case Events.GetDebugStatus: {
                const normalizedPayload = {
                    rwiDebug: Boolean(payload && payload.rwiDebug),
                    webDebug: Boolean(payload && (payload.webDebug || payload.appDebug)),
                    appDebug: Boolean(payload && (payload.webDebug || payload.appDebug)),
                    tizenDebug: Boolean(payload && payload.tizenDebug)
                };

                this.dispatch({
                    type: 'SET_DEBUG_STATUS',
                    payload: normalizedPayload
                });

                if (!normalizedPayload.rwiDebug && !normalizedPayload.webDebug && !normalizedPayload.tizenDebug) {
                    this.canLaunchRetryCount = 0;
                    this.send({ type: Events.CanLaunchInDebug });
                } else {
                    this.modulesRetryCount = 0;
                    this.send({ type: Events.GetModules });
                }

                break;
            }

            case Events.CanLaunchInDebug: {
                if (payload === true) {
                    if (this.isRelaunchingInDebug) break;
                    this.isRelaunchingInDebug = true;
                    markIntentionalExit();

                    const tvIP = getSafeTvIp();
                    this.send({
                        type: Events.ReLaunchInDebug,
                        payload: { tvIP }
                    });

                    // Wait for service ACK so the ReLaunchInDebug frame is 100% delivered before exit()
                    // Safety fallback: exit after 450ms if ACK doesn't arrive (e.g. older service)
                    this.exitFallbackTimer = setTimeout(() => {
                        this.performIntentionalExit();
                    }, 450);
                } else if (payload === null) {
                    if (this.canLaunchRetryCount < 6) {
                        this.canLaunchRetryCount += 1;
                        if (this.canLaunchRetryTimer) clearTimeout(this.canLaunchRetryTimer);
                        this.canLaunchRetryTimer = setTimeout(() => {
                            this.canLaunchRetryTimer = null;
                            this.send({ type: Events.CanLaunchInDebug });
                        }, 500);
                    } else {
                        markHealthy();
                        this.dispatch({
                            type: 'SET_ERROR',
                            payload: {
                                message: 'errors.debuggingNotEnabled',
                                disappear: false
                            }
                        });
                    }
                } else {
                    // Handled configuration error (Developer Mode / Host PC IP not set to 127.0.0.1).
                    // Mark UI healthy so Safe Mode does NOT hijack this helpful error banner!
                    markHealthy();
                    this.dispatch({
                        type: 'SET_ERROR',
                        payload: {
                            message: 'errors.debuggingNotEnabled',
                            disappear: false
                        }
                    });
                    // Also still load modules so user can access Settings / About / Module Manager
                    this.send({ type: Events.GetModules });
                }

                break;
            }

            case Events.ReLaunchInDebug: {
                // Service acknowledged ReLaunchInDebug - now safe to close WS & exit cleanly!
                if (this.isRelaunchingInDebug) {
                    this.performIntentionalExit();
                }
                break;
            }

            case Events.GetModules: {
                if (payload === null || !Array.isArray(payload)) {
                    if (this.modulesRetryCount < 15) {
                        this.modulesRetryCount += 1;
                        if (this.modulesPollTimer) clearTimeout(this.modulesPollTimer);
                        this.modulesPollTimer = setTimeout(() => {
                            this.modulesPollTimer = null;
                            this.send({ type: Events.GetModules });
                        }, 500);
                    }
                    return;
                }

                this.modulesRetryCount = 0;
                if (this.modulesPollTimer) {
                    clearTimeout(this.modulesPollTimer);
                    this.modulesPollTimer = null;
                }

                this.dispatch({
                    type: 'SET_MODULES',
                    payload
                });

                if (this.isReloadingModules) {
                    this.isReloadingModules = false;
                    this.dispatch({
                        type: 'SET_STATE',
                        payload: 'service.modulesReloaded'
                    });
                }

                this.modules = payload;
                const firstLoad = !this.modulesLoaded;
                this.modulesLoaded = true;
                markHealthy();

                if (firstLoad) {
                    this.send({ type: Events.Ready });
                }

                if (!this.checkedForUpdate) {
                    this.checkedForUpdate = true;
                    this.checkForUpdate();
                }

                this.processPendingEvents();
                break;
            }

            case Events.Error: {
                const errText = typeof payload === 'string'
                    ? payload
                    : (payload && payload.message ? payload.message : 'Unknown service error');
                this.dispatch({ type: 'SET_LAUNCHING_MODULE', payload: null });
                this.dispatch({
                    type: 'SET_ERROR',
                    payload: {
                        message: errText,
                        disappear: true
                    }
                });
                break;
            }

            case Events.CheckUpdate: {
                this.dispatch({
                    type: 'SET_UPDATE_INFO',
                    payload
                });
                break;
            }

            case Events.InstallUpdate: {
                const status = payload && payload.status;
                this.dispatch({
                    type: 'SET_UPDATE_STATUS',
                    payload
                });
                if (status === 'downloading') {
                    this.dispatch({ type: 'SET_STATE', payload: 'update.downloading' });
                } else if (status === 'uploading') {
                    this.dispatch({ type: 'SET_STATE', payload: 'update.uploading' });
                } else if (status === 'installing') {
                    markIntentionalExit();
                    this.dispatch({ type: 'SET_STATE', payload: 'update.installing' });
                } else if (status === 'completed') {
                    markHealthy();
                    this.dispatch({ type: 'SET_STATE', payload: 'update.completed' });
                } else if (status === 'error') {
                    this.dispatch({ type: 'SET_STATE', payload: 'service.connected' });
                    this.dispatch({
                        type: 'SET_ERROR',
                        payload: {
                            message: 'update.failed',
                            args: { error: (payload && payload.error) || 'Unknown error' },
                            disappear: false
                        }
                    });
                }
                break;
            }

            case Events.CanLaunchModules: {
                this.dispatch({
                    type: 'SET_STATE',
                    payload: 'service.connected'
                });

                if (!this.modulesLoaded) {
                    this.pendingEvents.push({ type, payload });
                } else {
                    this.handleCanLaunchModules(payload);
                }

                break;
            }

            case Events.LaunchModule: {
                const module = this.modules.find(mdl => mdl.fullName === payload || mdl.name === payload);

                if (module && module.appPath) {
                    registerModuleKeys(module.keys);
                    this.navigateToUrl(module.appPath);
                } else {
                    this.dispatch({ type: 'SET_LAUNCHING_MODULE', payload: null });
                }

                break;
            }
        }
    }

    handleCanLaunchModules(payload) {
        this.dispatch({
            type: 'MERGE_DEBUG_STATUS',
            payload: {
                tizenDebug: true,
                webDebug: true,
                appDebug: true
            }
        });

        if (payload) {
            if (payload.type === 'autolaunch' && !window.shouldDisableAutoLaunch) {
                const module = this.modules.find(mdl => mdl.fullName === payload.module);
                if (!module || !module.appPath) {
                    this.dispatch({
                        type: 'SET_ERROR',
                        payload: {
                            message: 'errors.moduleNotFound',
                            args: {
                                moduleName: payload.module
                            },
                            disappear: true
                        }
                    });
                    return;
                }

                registerModuleKeys(module.keys);
                this.dispatch({ type: 'SET_LAUNCHING_MODULE', payload: module });

                this.send({
                    type: Events.LaunchModule,
                    payload: module
                });

                if (!module.evaluateScriptOnDocumentStart) {
                    setTimeout(() => {
                        this.navigateToUrl(module.appPath);
                    }, 80);
                }
            } else if (payload.type === 'appControl') {
                const module = payload.module;
                if (!module || !module.appPath) return;

                registerModuleKeys(module.keys);
                this.dispatch({ type: 'SET_LAUNCHING_MODULE', payload: module });

                this.send({
                    type: Events.LaunchModule,
                    payload: module
                });

                if (!module.evaluateScriptOnDocumentStart) {
                    let targetUrl = module.appPath;
                    if (payload.args) {
                        targetUrl = targetUrl.indexOf('?') !== -1
                            ? `${targetUrl}&${payload.args}`
                            : `${targetUrl}?${payload.args}`;
                    }
                    setTimeout(() => {
                        this.navigateToUrl(targetUrl);
                    }, 80);
                }
            }
        }
    }

    processPendingEvents() {
        while (this.pendingEvents.length > 0) {
            const event = this.pendingEvents.shift();
            if (event.type === Events.CanLaunchModules) {
                this.handleCanLaunchModules(event.payload);
            }
        }
    }

    reloadModules() {
        this.isReloadingModules = true;
        this.dispatch({
            type: 'SET_STATE',
            payload: 'service.reloadingModules'
        });
        this.send({
            type: Events.GetModules,
            payload: true
        });
        this.checkForUpdate();
    }

    checkForUpdate() {
        let currentVersion = '';
        try {
            if (typeof tizen !== 'undefined') {
                currentVersion = tizen.application.getCurrentApplication().appInfo.version;
            }
        } catch (e) {}
        this.send({
            type: Events.CheckUpdate,
            payload: { currentVersion }
        });
    }

    send(data) {
        if (this.socket && this.socket.readyState === WebSocket.OPEN) {
            try {
                this.socket.send(JSON.stringify(data));
                return true;
            } catch (e) {
                return false;
            }
        }
        return false;
    }
}

export { Events };
export default Client;
