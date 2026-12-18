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
        for (let i = 0; i < keys.length; i++) {
            tizen.tvinputdevice.registerKey(keys[i]);
        }
    } catch (e) {}
}

class Client {
    constructor(context, existingSocket, earlyMessages) {
        this.context = context;
        this.pendingEvents = [];
        this.modulesLoaded = false;
        this.modules = [];
        this.isReloadingModules = false;
        this.checkedForUpdate = false;

        this.socket = existingSocket || new WebSocket('ws://localhost:8081');
        this.socket.onopen = this.onOpen.bind(this);
        this.socket.onmessage = this.onMessage.bind(this);
        this.socket.onclose = () => {
            this.context.dispatch({ type: 'SET_CONNECTED', payload: false });
        };
        this.socket.onerror = () => {
            this.context.dispatch({ type: 'SET_CONNECTED', payload: false });
            try {
                if (typeof tizen !== 'undefined') location.reload();
            } catch (e) {}
        };

        if (existingSocket && existingSocket.readyState === WebSocket.OPEN) {
            this.onOpen();
            if (Array.isArray(earlyMessages) && earlyMessages.length > 0) {
                for (let i = 0; i < earlyMessages.length; i++) {
                    this.onMessage(earlyMessages[i]);
                }
            }
        }
    }

    onOpen() {
        this.context.dispatch({ type: 'SET_CONNECTED', payload: true });

        let data = [];
        try {
            data = tizen.application.getCurrentApplication().getRequestedAppControl().appControl.data || [];
        } catch (e) {}

        if (data.length > 0 && data[0].value && data[0].value.length > 0) {
            // TizenBrew allows other apps to launch a specific module outside of the TizenBrew app.
            try {
                const parsedData = JSON.parse(data[0].value[0]);
                const moduleName = parsedData.moduleName;
                const moduleType = parsedData.moduleType;
                const args = parsedData.args;

                if (!moduleName || !moduleType) {
                    return this.send({
                        type: Events.GetDebugStatus
                    });
                }

                this.send({
                    type: Events.AppControlData,
                    payload: {
                        package: `${moduleType}/${moduleName}`,
                        args
                    }
                });
            } catch (e) {
                this.send({
                    type: Events.GetDebugStatus
                });
            }
        } else {
            this.send({
                type: Events.GetDebugStatus
            });
        }
    }

    onMessage(event) {
        let data;
        try {
            data = JSON.parse(event.data);
        } catch (e) {
            return;
        }
        const { type, payload } = data;

        switch (type) {
            case Events.AppControlData: {
                this.send({
                    type: Events.GetDebugStatus
                });
                break;
            }

            case Events.GetDebugStatus: {
                const normalizedPayload = {
                    rwiDebug: Boolean(payload && payload.rwiDebug),
                    webDebug: Boolean(payload && (payload.webDebug || payload.appDebug)),
                    appDebug: Boolean(payload && (payload.webDebug || payload.appDebug)),
                    tizenDebug: Boolean(payload && payload.tizenDebug)
                };

                this.context.dispatch({
                    type: 'SET_DEBUG_STATUS',
                    payload: normalizedPayload
                });

                if (!normalizedPayload.rwiDebug && !normalizedPayload.webDebug && !normalizedPayload.tizenDebug) {
                    this.send({
                        type: Events.CanLaunchInDebug
                    });
                } else {
                    this.send({
                        type: Events.GetModules
                    });
                }

                break;
            }

            case Events.CanLaunchInDebug: {
                if (payload) {
                    let tvIP = '127.0.0.1';
                    try {
                        tvIP = webapis.network.getIp();
                    } catch (e) {}
                    this.send({
                        type: Events.ReLaunchInDebug,
                        payload: {
                            tvIP
                        }
                    });

                    try {
                        tizen.application.getCurrentApplication().exit();
                    } catch (e) {}
                } else if (payload === null) {
                    this.send({
                        type: Events.CanLaunchInDebug
                    });
                } else {
                    this.context.dispatch({
                        type: 'SET_ERROR',
                        payload: {
                            message: 'errors.debuggingNotEnabled',
                            disappear: false
                        }
                    });
                }

                break;
            }

            case Events.GetModules: {
                if (payload === null) {
                    return setTimeout(() => this.send({ type: Events.GetModules }), 500);
                }

                this.context.dispatch({
                    type: 'SET_MODULES',
                    payload
                });

                if (this.isReloadingModules) {
                    this.isReloadingModules = false;
                    this.context.dispatch({
                        type: 'SET_STATE',
                        payload: 'service.modulesReloaded'
                    });
                }

                this.modules = payload;
                this.modulesLoaded = true;
                if (typeof window.__TM_MARK_HEALTHY__ === 'function') {
                    window.__TM_MARK_HEALTHY__();
                }

                this.send({
                    type: Events.Ready
                });

                if (!this.checkedForUpdate) {
                    this.checkedForUpdate = true;
                    this.checkForUpdate();
                }

                this.processPendingEvents();

                break;
            }

            case Events.CheckUpdate: {
                this.context.dispatch({
                    type: 'SET_UPDATE_INFO',
                    payload
                });
                break;
            }

            case Events.InstallUpdate: {
                const status = payload && payload.status;
                this.context.dispatch({
                    type: 'SET_UPDATE_STATUS',
                    payload
                });
                if (status === 'downloading') {
                    this.context.dispatch({ type: 'SET_STATE', payload: 'update.downloading' });
                } else if (status === 'uploading') {
                    this.context.dispatch({ type: 'SET_STATE', payload: 'update.uploading' });
                } else if (status === 'installing') {
                    this.context.dispatch({ type: 'SET_STATE', payload: 'update.installing' });
                } else if (status === 'completed') {
                    this.context.dispatch({ type: 'SET_STATE', payload: 'update.completed' });
                } else if (status === 'error') {
                    this.context.dispatch({ type: 'SET_STATE', payload: 'service.connected' });
                    this.context.dispatch({
                        type: 'SET_ERROR',
                        payload: {
                            message: 'update.failed',
                            args: { error: payload.error || 'Unknown error' },
                            disappear: false
                        }
                    });
                }
                break;
            }

            case Events.CanLaunchModules: {
                this.context.dispatch({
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
                const module = this.modules.find(mdl => mdl.fullName === payload);

                if (module) {
                    registerModuleKeys(module.keys);
                    location.href = module.appPath;
                }

                break;
            }
        }
    }

    handleCanLaunchModules(payload) {
        const currentDebug = (this.context.state && this.context.state.sharedData && this.context.state.sharedData.debugStatus) || {};
        this.context.dispatch({
            type: 'SET_DEBUG_STATUS',
            payload: {
                ...currentDebug,
                webDebug: true,
                appDebug: true
            }
        });

        if (payload) {
            if (payload.type === 'autolaunch' && !window.shouldDisableAutoLaunch) {
                const module = this.modules.find(mdl => mdl.fullName === payload.module);
                if (!module) {
                    this.context.dispatch({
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

                this.send({
                    type: Events.LaunchModule,
                    payload: module
                });

                if (!module.evaluateScriptOnDocumentStart) {
                    location.href = module.appPath;
                }
            } else if (payload.type === 'appControl') {
                const module = payload.module;
                registerModuleKeys(module.keys);

                this.send({
                    type: Events.LaunchModule,
                    payload: module
                });

                module.appPath.includes('?') ? location.href = `${module.appPath}&${payload.args}` : location.href = `${module.appPath}?${payload.args}`;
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
        this.context.dispatch({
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
            currentVersion = tizen.application.getCurrentApplication().appInfo.version;
        } catch (e) {}
        this.send({
            type: Events.CheckUpdate,
            payload: { currentVersion }
        });
    }

    send(data) {
        if (this.socket && this.socket.readyState === WebSocket.OPEN) {
            this.socket.send(JSON.stringify(data));
        }
    }
}

export { Events };
export default Client;
