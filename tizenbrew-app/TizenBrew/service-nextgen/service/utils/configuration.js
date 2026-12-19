"use strict";

const fs = require('fs');

const CONFIG_PATH = '/home/owner/share/tizenbrewConfig.json';
const MODULES_CACHE_PATH = '/home/owner/share/tizenbrewModulesCache.json';

function getDefaultConfig() {
    return {
        modules: ['npm/@foxreis/tizentube'],
        autoLaunchServiceList: [],
        autoLaunchModule: ''
    };
}

function normalizeConfig(raw) {
    const defaults = getDefaultConfig();
    if (!raw || typeof raw !== 'object') {
        return defaults;
    }
    return {
        modules: Array.isArray(raw.modules)
            ? raw.modules.filter(m => typeof m === 'string' && m.length > 0)
            : defaults.modules,
        autoLaunchServiceList: Array.isArray(raw.autoLaunchServiceList)
            ? raw.autoLaunchServiceList.filter(m => typeof m === 'string' && m.length > 0)
            : (typeof raw.autoLaunchServiceList === 'string' && raw.autoLaunchServiceList.length > 0
                ? [raw.autoLaunchServiceList]
                : []),
        autoLaunchModule: typeof raw.autoLaunchModule === 'string' ? raw.autoLaunchModule : ''
    };
}

function readConfig() {
    try {
        if (!fs.existsSync(CONFIG_PATH)) {
            return getDefaultConfig();
        }
        const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
        if (!raw || !raw.trim()) {
            return getDefaultConfig();
        }
        return normalizeConfig(JSON.parse(raw));
    } catch (e) {
        console.error('Failed to read config, using defaults:', e && e.message ? e.message : e);
        return getDefaultConfig();
    }
}

function writeJsonAtomic(filePath, data) {
    const json = JSON.stringify(data, null, 4);
    const tmpPath = `${filePath}.tmp`;
    try {
        fs.writeFileSync(tmpPath, json, 'utf8');
        fs.renameSync(tmpPath, filePath);
    } catch (e) {
        // Fallback to direct write if rename across mounts/permissions fails
        try {
            fs.writeFileSync(filePath, json, 'utf8');
        } catch (err) {
            console.error(`Failed to write ${filePath}:`, err && err.message ? err.message : err);
        }
        try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch (cleanupErr) {}
    }
}

function writeConfig(config) {
    writeJsonAtomic(CONFIG_PATH, normalizeConfig(config));
}

function readModulesDiskCache() {
    try {
        if (!fs.existsSync(MODULES_CACHE_PATH)) {
            return {};
        }
        const raw = fs.readFileSync(MODULES_CACHE_PATH, 'utf8');
        if (!raw || !raw.trim()) {
            return {};
        }
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
        return {};
    }
}

function writeModulesDiskCache(cacheMap) {
    if (!cacheMap || typeof cacheMap !== 'object') return;
    writeJsonAtomic(MODULES_CACHE_PATH, cacheMap);
}

module.exports = {
    readConfig,
    writeConfig,
    readModulesDiskCache,
    writeModulesDiskCache
};
