"use strict";

const { readConfig, readModulesDiskCache, writeModulesDiskCache } = require('./configuration.js');
const fetch = require('node-fetch');
const { resolveModuleUrl, getFetchOptions } = require('./moduleUrl.js');

function parseModuleIdentifier(moduleFullName) {
    const slashIdx = moduleFullName.indexOf('/');
    if (slashIdx === -1) {
        return { type: 'npm', name: moduleFullName };
    }
    return {
        type: moduleFullName.substring(0, slashIdx),
        name: moduleFullName.substring(slashIdx + 1)
    };
}

function buildModuleData(moduleFullName, moduleJson) {
    const moduleMetadata = parseModuleIdentifier(moduleFullName);

    if (moduleJson && moduleJson.packageType === 'app') {
        return {
            fullName: moduleFullName,
            appName: moduleJson.appName || moduleMetadata.name,
            version: moduleJson.version || '',
            name: moduleMetadata.name,
            appPath: `http://127.0.0.1:8081/module/${encodeURIComponent(moduleFullName)}/${moduleJson.appPath}`,
            keys: Array.isArray(moduleJson.keys) ? moduleJson.keys : [],
            moduleType: moduleMetadata.type,
            packageType: moduleJson.packageType,
            description: moduleJson.description || '',
            serviceFile: moduleJson.serviceFile
        };
    }

    if (moduleJson && moduleJson.packageType === 'mods') {
        return {
            fullName: moduleFullName,
            appName: moduleJson.appName || moduleMetadata.name,
            version: moduleJson.version || '',
            name: moduleMetadata.name,
            appPath: moduleJson.websiteURL || '',
            keys: Array.isArray(moduleJson.keys) ? moduleJson.keys : [],
            moduleType: moduleMetadata.type,
            packageType: moduleJson.packageType,
            description: moduleJson.description || '',
            serviceFile: moduleJson.serviceFile,
            tizenAppId: moduleJson.tizenAppId,
            mainFile: moduleJson.main,
            evaluateScriptOnDocumentStart: Boolean(moduleJson.evaluateScriptOnDocumentStart)
        };
    }

    return {
        appName: 'Unknown Module',
        name: moduleMetadata.name,
        fullName: moduleFullName,
        appPath: '',
        keys: [],
        moduleType: moduleMetadata.type,
        packageType: 'app',
        description: `Unknown module ${moduleFullName}. Unsupported packageType.`,
        isBroken: true
    };
}

function fetchPackageJsonWithRetry(moduleFullName, retriesLeft) {
    return fetch(resolveModuleUrl(moduleFullName, 'package.json'), getFetchOptions(moduleFullName, 7000))
        .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
        })
        .catch(err => {
            if (retriesLeft > 0) {
                return new Promise(resolve => setTimeout(resolve, 600))
                    .then(() => fetchPackageJsonWithRetry(moduleFullName, retriesLeft - 1));
            }
            throw err;
        });
}

function getCachedModulesForConfig() {
    const config = readConfig();
    const modules = config.modules || [];
    const diskCache = readModulesDiskCache();

    if (modules.length === 0) {
        return [];
    }

    const result = [];
    for (let i = 0; i < modules.length; i++) {
        const fullName = modules[i];
        const cached = diskCache[fullName];
        if (cached && cached.fullName === fullName && !cached.isBroken && cached.appPath) {
            result.push(cached);
        } else {
            return null;
        }
    }
    return result;
}

function loadModules() {
    const config = readConfig();
    const modules = config.modules || [];
    const diskCache = readModulesDiskCache();
    let cacheUpdated = false;

    const modulePromises = modules.map(moduleFullName => {
        return fetchPackageJsonWithRetry(moduleFullName, 1)
            .then(moduleJson => {
                const moduleData = buildModuleData(moduleFullName, moduleJson);
                if (!moduleData.isBroken && moduleData.appPath) {
                    diskCache[moduleFullName] = moduleData;
                    cacheUpdated = true;
                }
                return moduleData;
            })
            .catch(e => {
                console.error(`Failed to load module ${moduleFullName}:`, e && e.message ? e.message : e);

                // Fall back to last-known-good cached metadata so slow TV Wi-Fi doesn't break modules
                const cached = diskCache[moduleFullName];
                if (cached && cached.fullName === moduleFullName && !cached.isBroken && cached.appPath) {
                    return cached;
                }

                const moduleMetadata = parseModuleIdentifier(moduleFullName);
                return {
                    appName: 'Unknown Module',
                    name: moduleMetadata.name,
                    fullName: moduleFullName,
                    appPath: '',
                    keys: [],
                    moduleType: moduleMetadata.type,
                    packageType: 'app',
                    description: `Unknown module ${moduleFullName}. (${e && e.message ? e.message : 'Network or parse error'})`,
                    isBroken: true
                };
            });
    });

    return Promise.all(modulePromises).then(loaded => {
        if (cacheUpdated) {
            writeModulesDiskCache(diskCache);
        }
        return loaded;
    });
}

loadModules.getCachedModulesForConfig = getCachedModulesForConfig;
module.exports = loadModules;
