"use strict";

let serviceStarted = false;

module.exports.onStart = function () {
    if (serviceStarted) {
        console.log('Service already started');
        return;
    }
    serviceStarted = true;
    console.log('Service started');

    // Never allow a single transient error to kill the Tizen background service
    process.on('uncaughtException', (err) => {
        console.error('Uncaught exception in TizenBrew service:', err && err.stack ? err.stack : err);
    });
    process.on('unhandledRejection', (reason) => {
        console.error('Unhandled promise rejection in TizenBrew service:', reason);
    });

    const express = require('express');
    const fetch = require('node-fetch');
    const path = require('path');
    const { readConfig, writeConfig } = require('./utils/configuration.js');
    const loadModules = require('./utils/moduleLoader.js');
    const startDebugging = require('./utils/debugger.js');
    const startService = require('./utils/serviceLauncher.js');
    const { resolveModuleUrl, getFetchOptions } = require('./utils/moduleUrl.js');
    const { checkForUpdate, installUpdate } = require('./utils/selfUpdater.js');
    const { SDB_HOST, SDB_PORT, SimpleSdbClient, delay } = require('./utils/sdbClient.js');
    const { Connection, Events } = require('./utils/wsCommunication.js');

    let WebSocket;
    if (process.version === 'v4.4.3') {
        WebSocket = require('ws-old');
    } else {
        WebSocket = require('ws-new');
    }

    const app = express();
    let deviceIP = '127.0.0.1';
    let isTizen3 = false;
    try {
        const platformVersion = tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version');
        isTizen3 = typeof platformVersion === 'string' && platformVersion.indexOf('3.0') === 0;
    } catch (e) {}

    // HTTP Proxy for modules
    app.all('*', (req, res) => {
        if (req.url && req.url.indexOf('/module/') === 0) {
            const splittedUrl = req.url.split('/');
            const encodedModuleName = splittedUrl[2];
            if (!encodedModuleName) {
                return res.status(400).send('Missing module name');
            }

            let moduleName;
            try {
                moduleName = decodeURIComponent(encodedModuleName);
            } catch (e) {
                return res.status(400).send('Invalid module name encoding');
            }

            const moduleFilePath = req.url.replace(`/module/${encodedModuleName}/`, '');
            fetch(resolveModuleUrl(moduleName, moduleFilePath), getFetchOptions(moduleName, 12000))
                .then(fetchRes => {
                    if (!fetchRes.ok) {
                        return res.status(fetchRes.status).send('Failed to fetch module asset');
                    }
                    res.setHeader('Access-Control-Allow-Origin', '*');
                    const ext = path.basename(moduleFilePath).split('.').slice(-1)[0].split('?')[0];
                    if (ext) {
                        try {
                            res.type(ext);
                        } catch (e) {}
                    }
                    return fetchRes.body.pipe(res);
                })
                .catch(() => {
                    if (!res.headersSent) {
                        res.status(502).send('Failed to fetch module asset');
                    }
                });
        } else {
            res.send(deviceIP || '127.0.0.1');
        }
    });

    const httpServer = app.listen(8081, '127.0.0.1');
    httpServer.on('error', (err) => {
        console.error('HTTP server error on 127.0.0.1:8081:', err && err.message ? err.message : err);
    });

    const wsServer = new WebSocket.Server({ server: httpServer });
    wsServer.on('error', (err) => {
        console.error('WebSocket server error:', err && err.message ? err.message : err);
    });

    let mainWsConn = null;
    let canLaunchInDebug = null;
    let activeDebugSdb = null;

    function getMainWsConn() {
        return mainWsConn && mainWsConn.isOpen() ? mainWsConn : null;
    }

    function setMainWsConn(wsConn) {
        mainWsConn = wsConn;
    }

    function refreshCanLaunchInDebugStatus() {
        return fetch('http://127.0.0.1:8001/api/v2/', { timeout: 4000 })
            .then(res => res.json())
            .then(json => {
                const dev = json && json.device;
                canLaunchInDebug = Boolean(
                    dev &&
                    (dev.developerIP === '127.0.0.1' || dev.developerIP === '1.0.0.127') &&
                    String(dev.developerMode) === '1'
                );
                return canLaunchInDebug;
            })
            .catch(() => {
                canLaunchInDebug = false;
                return canLaunchInDebug;
            });
    }

    refreshCanLaunchInDebugStatus();

    const inDebug = {
        tizenDebug: false,
        webDebug: false,
        appDebug: false,
        rwiDebug: false
    };

    const debugSession = {
        id: 0,
        state: 'idle', // 'idle' | 'relaunching' | 'attaching' | 'attached'
        startedAt: 0,
        relaunchTimer: null,
        watchdogTimer: null
    };

    const services = new Map();
    const queuedEvents = [];
    let modulesCache = loadModules.getCachedModulesForConfig();
    let modulesLoadPromise = null;
    let autoLaunchedServices = false;

    const currentModule = {
        fullName: '',
        name: '',
        version: '',
        launchId: 0,
        appPath: '',
        moduleType: '',
        packageType: '',
        serviceFile: '',
        mainFile: '',
        evaluateScriptOnDocumentStart: false
    };

    const appControlData = {
        module: null,
        args: null
    };

    function normalizeServiceAutoLaunchList(value) {
        if (Array.isArray(value)) {
            return value.filter(moduleName => typeof moduleName === 'string' && moduleName.length > 0);
        }

        if (typeof value === 'string' && value.length > 0) {
            return [value];
        }

        return [];
    }

    function launchAutoStartServices(modules) {
        if (autoLaunchedServices || !Array.isArray(modules)) return;
        autoLaunchedServices = true;

        const serviceModuleList = normalizeServiceAutoLaunchList(readConfig().autoLaunchServiceList);
        if (serviceModuleList.length > 0) {
            serviceModuleList.forEach(moduleId => {
                const service = modules.find(m => m.fullName === moduleId || m.name === moduleId);
                if (service && service.serviceFile) {
                    startService(service, services);
                }
            });
        }
    }

    function refreshModules(force) {
        if (force) {
            startDebugging.clearModulesCache();
        }
        if (modulesLoadPromise && !force) {
            return modulesLoadPromise;
        }
        const promise = loadModules()
            .then(modules => {
                modulesCache = modules;
                launchAutoStartServices(modules);
                return modules;
            })
            .catch(err => {
                console.error('loadModules failed:', err && err.message ? err.message : err);
                return modulesCache || [];
            });

        modulesLoadPromise = promise;
        promise.then(() => {
            if (modulesLoadPromise === promise) {
                modulesLoadPromise = null;
            }
        });
        return promise;
    }

    // Start loading modules immediately in background on service boot
    if (modulesCache) {
        launchAutoStartServices(modulesCache);
    }
    refreshModules(false);

    function closeActiveDebugSdb() {
        if (activeDebugSdb) {
            try {
                activeDebugSdb.close();
            } catch (e) {}
            activeDebugSdb = null;
        }
    }

    function launchDebugViaSdb(ip, mdl, sessionId) {
        if (sessionId !== debugSession.id) {
            return;
        }

        deviceIP = ip || deviceIP || '127.0.0.1';
        let appId = 'xvvl3S1bvH.TizenBrewStandalone';
        try {
            const tbPackageId = tizen.application.getAppInfo().packageId;
            if (tbPackageId) {
                appId = `${tbPackageId}.TizenBrewStandalone`;
            }
        } catch (e) {}

        const maxAttempts = 3;

        const attemptLaunch = (attempt) => {
            if (sessionId !== debugSession.id) {
                return Promise.resolve();
            }

            closeActiveDebugSdb();
            const sdb = new SimpleSdbClient(SDB_HOST, SDB_PORT);
            activeDebugSdb = sdb;

            return sdb.connect(2, 600)
                .then(() => {
                    if (sessionId !== debugSession.id) {
                        sdb.close();
                        return null;
                    }
                    return sdb.launchDebugApp(appId, isTizen3, 8000);
                })
                .then(result => {
                    if (!result || sessionId !== debugSession.id) {
                        return;
                    }

                    console.log(`SDB debug launched ${appId} on port ${result.port}`);
                    debugSession.state = 'attaching';
                    startDebugging({
                        port: result.port,
                        ip: deviceIP,
                        mdl: mdl,
                        inDebug: inDebug,
                        appControlData: appControlData,
                        debugSession: debugSession,
                        getMainWsConn: getMainWsConn,
                        isAnotherApp: false,
                        sessionId: sessionId
                    });
                })
                .catch(err => {
                    sdb.close();
                    if (activeDebugSdb === sdb) {
                        activeDebugSdb = null;
                    }
                    if (sessionId !== debugSession.id) {
                        return;
                    }
                    console.error(`SDB debug launch attempt ${attempt}/${maxAttempts} failed:`, err && err.message ? err.message : err);
                    if (attempt < maxAttempts) {
                        return delay(attempt * 900).then(() => attemptLaunch(attempt + 1));
                    }

                    // All attempts exhausted - reset state cleanly so next user launch can try again
                    debugSession.state = 'idle';
                    inDebug.tizenDebug = false;
                    inDebug.webDebug = false;
                    inDebug.appDebug = false;
                    inDebug.rwiDebug = false;
                    if (debugSession.watchdogTimer) {
                        clearTimeout(debugSession.watchdogTimer);
                        debugSession.watchdogTimer = null;
                    }
                    const conn = getMainWsConn();
                    if (conn) {
                        conn.send({ type: Events.Error, payload: 'Failed to relaunch app in debug mode via SDB' });
                    }
                });
        };

        attemptLaunch(1);
    }

    function scheduleDebugRelaunch(ws, tvIP) {
        const now = Date.now();
        // Coalesce duplicate ReLaunchInDebug requests within an active relaunch window
        if (
            (debugSession.state === 'relaunching' || debugSession.state === 'attaching') &&
            now - debugSession.startedAt < 12000
        ) {
            console.log('Debug relaunch already in progress, coalescing duplicate request');
            return;
        }

        if (debugSession.relaunchTimer) {
            clearTimeout(debugSession.relaunchTimer);
            debugSession.relaunchTimer = null;
        }
        if (debugSession.watchdogTimer) {
            clearTimeout(debugSession.watchdogTimer);
            debugSession.watchdogTimer = null;
        }

        // Tear down any previous CDP connection first so its disconnect cannot clobber the new session
        startDebugging.closeActiveClient();
        closeActiveDebugSdb();

        debugSession.id += 1;
        const sessionId = debugSession.id;
        debugSession.state = 'relaunching';
        debugSession.startedAt = now;

        // Pre-mark tizenDebug so the newly launched debug app won't race GetDebugStatus and loop
        inDebug.tizenDebug = true;
        inDebug.webDebug = false;
        inDebug.appDebug = false;
        inDebug.rwiDebug = false;

        // Safety watchdog: if debug attach never completes within 22s, reset to idle
        debugSession.watchdogTimer = setTimeout(() => {
            if (debugSession.id === sessionId && debugSession.state !== 'attached') {
                console.error('Debug relaunch watchdog expired, resetting session state');
                debugSession.state = 'idle';
                inDebug.tizenDebug = false;
                inDebug.webDebug = false;
                inDebug.appDebug = false;
                inDebug.rwiDebug = false;
                debugSession.watchdogTimer = null;
            }
        }, 22000);

        let triggered = false;
        const triggerLaunch = (delayMs) => {
            if (triggered || sessionId !== debugSession.id) return;
            triggered = true;
            if (debugSession.relaunchTimer) {
                clearTimeout(debugSession.relaunchTimer);
                debugSession.relaunchTimer = null;
            }
            debugSession.relaunchTimer = setTimeout(() => {
                debugSession.relaunchTimer = null;
                launchDebugViaSdb(tvIP, currentModule, sessionId);
            }, delayMs);
        };

        // Best signal: wait until the exiting UI closes its WebSocket, then wait 650ms for Tizen amd teardown
        if (ws && typeof ws.once === 'function') {
            ws.once('close', () => {
                triggerLaunch(650);
            });
        }

        // Fallback if WS close frame is delayed or missed
        debugSession.relaunchTimer = setTimeout(() => {
            triggerLaunch(350);
        }, 1400);
    }

    function drainQueuedEvents(wsConn) {
        while (queuedEvents.length > 0 && wsConn.isOpen()) {
            const event = queuedEvents.shift();
            wsConn.send(event);
        }
    }

    wsServer.on('connection', (ws) => {
        const wsConn = new Connection(ws);

        ws.on('error', (err) => {
            console.error('WebSocket client error:', err && err.message ? err.message : err);
        });

        ws.on('close', () => {
            if (mainWsConn === wsConn) {
                mainWsConn = null;
            }
        });

        ws.on('message', (message) => {
            let msg;
            try {
                msg = JSON.parse(message);
            } catch (e) {
                return wsConn.send(wsConn.Event(Events.Error, `Invalid JSON: ${message}`));
            }

            if (!msg || typeof msg !== 'object') {
                return wsConn.send(wsConn.Event(Events.Error, 'Invalid message format.'));
            }

            const { type, payload } = msg;

            switch (type) {
                case Events.AppControlData: {
                    setMainWsConn(wsConn);
                    drainQueuedEvents(wsConn);

                    const pkg = payload && typeof payload.package === 'string' ? payload.package : '';
                    const slashIdx = pkg.indexOf('/');
                    const targetName = slashIdx !== -1 ? pkg.substring(slashIdx + 1) : pkg;

                    const resolveAppControl = (modules) => {
                        const list = Array.isArray(modules) ? modules : [];
                        const found = list.find(m => m.fullName === pkg || m.name === targetName);
                        if (!found) {
                            wsConn.send(wsConn.Event(Events.Error, 'App Control module not found.'));
                            wsConn.send(wsConn.Event(Events.AppControlData, null));
                            return;
                        }
                        appControlData.module = found;
                        appControlData.args = payload ? payload.args : null;
                        wsConn.send(wsConn.Event(Events.AppControlData, null));
                    };

                    if (Array.isArray(modulesCache)) {
                        resolveAppControl(modulesCache);
                    } else {
                        refreshModules(false).then(resolveAppControl);
                    }
                    break;
                }
                case Events.GetDebugStatus: {
                    setMainWsConn(wsConn);
                    drainQueuedEvents(wsConn);
                    wsConn.send(wsConn.Event(Events.GetDebugStatus, inDebug));
                    break;
                }
                case Events.CanLaunchInDebug: {
                    setMainWsConn(wsConn);
                    refreshCanLaunchInDebugStatus().then((status) => {
                        wsConn.send(wsConn.Event(Events.CanLaunchInDebug, status));
                    });
                    break;
                }
                case Events.ReLaunchInDebug: {
                    setMainWsConn(wsConn);
                    const tvIP = payload && payload.tvIP ? payload.tvIP : '127.0.0.1';
                    scheduleDebugRelaunch(ws, tvIP);
                    // Send ACK so UI knows service received ReLaunchInDebug BEFORE calling exit()
                    wsConn.send(wsConn.Event(Events.ReLaunchInDebug, { ack: true }));
                    break;
                }
                case Events.GetModules: {
                    wsConn.isReady = true;
                    setMainWsConn(wsConn);
                    drainQueuedEvents(wsConn);

                    if (payload) {
                        refreshModules(true).then(modules => {
                            wsConn.send(wsConn.Event(Events.GetModules, modules));
                        });
                    } else if (Array.isArray(modulesCache)) {
                        wsConn.send(wsConn.Event(Events.GetModules, modulesCache));
                        // If a background refresh is still running, push fresh list once it lands
                        if (modulesLoadPromise) {
                            modulesLoadPromise.then(freshModules => {
                                if (wsConn.isOpen() && Array.isArray(freshModules)) {
                                    wsConn.send(wsConn.Event(Events.GetModules, freshModules));
                                }
                            });
                        }
                    } else {
                        refreshModules(false).then(modules => {
                            wsConn.send(wsConn.Event(Events.GetModules, modules));
                        });
                    }
                    break;
                }
                case Events.LaunchModule: {
                    setMainWsConn(wsConn);
                    const mdl = payload;
                    if (!mdl || typeof mdl !== 'object') {
                        return wsConn.send(wsConn.Event(Events.Error, 'Invalid module payload.'));
                    }

                    currentModule.fullName = mdl.fullName || '';
                    currentModule.name = mdl.name || '';
                    currentModule.version = mdl.version || '';
                    currentModule.launchId = Date.now();
                    currentModule.appPath = mdl.appPath || '';
                    currentModule.moduleType = mdl.moduleType || '';
                    currentModule.packageType = mdl.packageType || '';
                    currentModule.serviceFile = mdl.serviceFile || '';

                    if (mdl.packageType === 'app') {
                        currentModule.mainFile = '';
                        currentModule.evaluateScriptOnDocumentStart = false;
                        inDebug.webDebug = false;
                        inDebug.appDebug = false;
                        inDebug.tizenDebug = false;
                    } else {
                        currentModule.mainFile = mdl.mainFile || '';
                        currentModule.tizenAppId = mdl.tizenAppId || '';
                        currentModule.evaluateScriptOnDocumentStart = Boolean(mdl.evaluateScriptOnDocumentStart);
                    }

                    if (mdl.serviceFile) {
                        if (services.has(mdl.fullName)) {
                            if (services.get(mdl.fullName).hasCrashed) {
                                services.delete(mdl.fullName);
                                startService(mdl, services);
                            }
                        } else {
                            startService(mdl, services);
                        }
                    }

                    if (currentModule.evaluateScriptOnDocumentStart && currentModule.packageType === 'mods') {
                        startDebugging.prepareDocumentStartModule(currentModule, getMainWsConn, debugSession);
                    }
                    break;
                }
                case Events.StartService: {
                    const mdl = payload;
                    if (!mdl || !mdl.fullName || !mdl.serviceFile) {
                        break;
                    }
                    if (services.has(mdl.fullName)) {
                        if (services.get(mdl.fullName).hasCrashed) {
                            services.delete(mdl.fullName);
                            startService(mdl, services);
                        }
                    } else {
                        startService(mdl, services);
                    }
                    break;
                }
                case Events.GetServiceStatuses: {
                    const serviceList = [];
                    services.forEach((value, key) => {
                        if (key === 'wsConn') return;
                        serviceList.push({
                            name: key,
                            hasCrashed: Boolean(value && value.hasCrashed),
                            error: value ? value.error : null
                        });
                    });
                    wsConn.send(wsConn.Event(Events.GetServiceStatuses, serviceList));
                    break;
                }
                case Events.ModuleAction: {
                    const action = payload && payload.action;
                    const module = payload && payload.module;

                    const config = readConfig();
                    switch (action) {
                        case 'add': {
                            if (typeof module === 'string' && module.length > 0 && config.modules.indexOf(module) === -1) {
                                config.modules.push(module);
                                writeConfig(config);
                            }
                            break;
                        }
                        case 'remove': {
                            const index = config.modules.indexOf(module);
                            if (index !== -1) {
                                config.modules.splice(index, 1);
                                writeConfig(config);
                            }
                            break;
                        }
                        case 'autolaunch': {
                            config.autoLaunchModule = typeof module === 'string' ? module : '';
                            writeConfig(config);
                            break;
                        }
                        case 'autolaunchService': {
                            config.autoLaunchServiceList = normalizeServiceAutoLaunchList(module);
                            writeConfig(config);
                            break;
                        }
                    }
                    break;
                }
                case Events.Ready: {
                    wsConn.isReady = true;
                    setMainWsConn(wsConn);
                    drainQueuedEvents(wsConn);
                    break;
                }
                case Events.CheckUpdate: {
                    // Note: Does NOT steal mainWsConn so recovery.js can check updates safely
                    let currentVersion = payload && payload.currentVersion;
                    if (!currentVersion) {
                        try {
                            currentVersion = tizen.application.getAppInfo().version;
                        } catch (e) {
                            currentVersion = '0.0.0';
                        }
                    }
                    checkForUpdate(currentVersion)
                        .then(info => {
                            wsConn.send(wsConn.Event(Events.CheckUpdate, info));
                        })
                        .catch(err => {
                            wsConn.send(wsConn.Event(Events.CheckUpdate, {
                                hasUpdate: false,
                                currentVersion,
                                error: err && err.message ? err.message : String(err)
                            }));
                        });
                    break;
                }
                case Events.InstallUpdate: {
                    // Note: Does NOT steal mainWsConn so recovery.js can install updates safely
                    const downloadUrl = payload && payload.downloadUrl;
                    closeActiveDebugSdb();
                    installUpdate(downloadUrl, (stage, detail) => {
                        wsConn.send(wsConn.Event(Events.InstallUpdate, { status: stage, detail: detail || '' }));
                    })
                        .then(output => {
                            wsConn.send(wsConn.Event(Events.InstallUpdate, { status: 'completed', output }));
                        })
                        .catch(err => {
                            wsConn.send(wsConn.Event(Events.InstallUpdate, {
                                status: 'error',
                                error: err && err.message ? err.message : String(err)
                            }));
                        });
                    break;
                }
                default: {
                    wsConn.send(wsConn.Event(Events.Error, 'Invalid event type.'));
                    break;
                }
            }
        });
    });
};
