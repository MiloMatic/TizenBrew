"use strict";

const CDP = require('chrome-remote-interface');
const fetch = require('node-fetch');
const { Events } = require('./wsCommunication.js');
const { readConfig } = require('./configuration.js');
const { isGitHubModule, resolveModuleUrl, getFetchOptions } = require('./moduleUrl.js');
const WebSocket = require('ws');

const modulesCache = new Map();

function clearModulesCache(fullName) {
    if (fullName) {
        modulesCache.delete(fullName);
    } else {
        modulesCache.clear();
    }
}

function getModuleScript(mdl) {
    const cached = modulesCache.get(mdl.fullName);
    const hasFreshVersionCache = cached && cached.version === (mdl.version || '') && !isGitHubModule(mdl.fullName);
    if (hasFreshVersionCache) {
        return Promise.resolve(cached.code);
    }

    if (cached && cached.launchId && cached.launchId === mdl.launchId) {
        return Promise.resolve(cached.code);
    }

    return fetch(resolveModuleUrl(mdl.fullName, mdl.mainFile), getFetchOptions(mdl.fullName))
        .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.text();
        })
        .then(modFile => {
            modulesCache.set(mdl.fullName, {
                version: mdl.version || '',
                launchId: mdl.launchId || 0,
                code: modFile
            });
            return modFile;
        })
        .catch(err => {
            if (cached && cached.code) {
                return cached.code;
            }
            throw err;
        });
}

function startDebugging(port, queuedEvents, clientConn, ip, mdl, inDebug, appControlData, isAnotherApp, attempts) {
    if (!attempts) attempts = 1;
    if (!isAnotherApp) inDebug.tizenDebug = true;
    try {
        CDP({ port, host: ip, local: true }, (client) => {
            client.Runtime.enable();
            client.Debugger.enable();

            client.on('Runtime.executionContextCreated', (msg) => {
                if (!mdl.evaluateScriptOnDocumentStart && mdl.name !== '') {
                    getModuleScript(mdl).then(modFile => {
                        client.Runtime.evaluate({ expression: modFile, contextId: msg.context.id });
                    }).catch(() => {
                        client.Runtime.evaluate({ expression: `alert("Failed to load module: '${mdl.fullName}'. Please relaunch TizenBrew to try again.")`, contextId: msg.context.id });
                    });
                } else if (mdl.name !== '' && mdl.evaluateScriptOnDocumentStart) {
                    const clientConnection = clientConn.get('wsConn');
                    getModuleScript(mdl).then(modFile => {
                        sendClientInformation(clientConn, clientConnection.Event(Events.LaunchModule, mdl.name));
                        client.Page.addScriptToEvaluateOnNewDocument({ expression: modFile });
                    }).catch(() => {
                        sendClientInformation(clientConn, clientConnection.Event(Events.LaunchModule, mdl.name));
                        client.Page.addScriptToEvaluateOnNewDocument({ expression: `alert("Failed to load module: '${mdl.fullName}'. Please relaunch TizenBrew to try again.")` });
                    });
                }
            });

            client.on('disconnect', () => {
                if (isAnotherApp) return;

                inDebug.tizenDebug = false;
                inDebug.webDebug = false;
                inDebug.appDebug = false;
                inDebug.rwiDebug = false;

                mdl.fullName = '';
                mdl.name = '';
                mdl.version = '';
                mdl.launchId = 0;
                mdl.appPath = '';
                mdl.moduleType = '';
                mdl.packageType = '';
                mdl.serviceFile = '';
                mdl.mainFile = '';
            });

            if (!isAnotherApp) {
                const clientConnection = clientConn.get('wsConn');
                if (appControlData.module) {
                    const data = clientConnection.Event(Events.CanLaunchModules, {
                        type: 'appControl',
                        module: appControlData.module,
                        args: appControlData.args
                    });
                    sendClientInformation(clientConn, data);
                } else {
                    const config = readConfig();
                    if (config.autoLaunchModule) {
                        const data = clientConnection.Event(Events.CanLaunchModules, {
                            type: 'autolaunch',
                            module: config.autoLaunchModule
                        });

                        sendClientInformation(clientConn, data);

                    } else {
                        const data = clientConnection.Event(Events.CanLaunchModules, null);
                        sendClientInformation(clientConn, data);
                    }
                }
            }
            if (!isAnotherApp) {
                inDebug.webDebug = true;
                inDebug.appDebug = true;
            }
            appControlData = null;
        }).on('error', (err) => {
            if (attempts >= 15) {
                if (!isAnotherApp) {
                    clientConn.send(clientConn.Event(Events.Error, 'Failed to connect to the debugger'));
                    inDebug.tizenDebug = false;
                    return;
                } else return;
            }
            attempts++;
            setTimeout(() => startDebugging(port, queuedEvents, clientConn, ip, mdl, inDebug, appControlData, isAnotherApp, attempts), 750)
        });
    } catch (e) {
        if (attempts >= 15) {
            if (!isAnotherApp) {
                clientConn.send(clientConn.Event(Events.Error, 'Failed to connect to the debugger'));
                inDebug.tizenDebug = false;
                return;
            } else return;
        }
        attempts++;
        setTimeout(() => startDebugging(port, queuedEvents, clientConn, ip, mdl, inDebug, appControlData, isAnotherApp, attempts), 750)
        return;
    }
}

function sendClientInformation(clientConn, data) {
    const clientConnection = clientConn.get('wsConn');
    if ((clientConnection && clientConnection.connection && (clientConnection.connection.readyState !== WebSocket.OPEN && !clientConnection.isReady)) || !clientConnection) {
        return setTimeout(() => sendClientInformation(clientConn, data), 50);
    }
    setTimeout(() => {
        clientConnection.send(data);
    }, 500);
}

startDebugging.clearModulesCache = clearModulesCache;
module.exports = startDebugging;