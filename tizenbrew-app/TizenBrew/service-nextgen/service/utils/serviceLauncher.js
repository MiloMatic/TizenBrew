"use strict";

const vm = require('vm');
const fetch = require('node-fetch');
const { resolveModuleUrl, getFetchOptions } = require('./moduleUrl.js');

function startService(mdl, services) {
    if (!mdl || !mdl.fullName || !mdl.serviceFile) {
        return;
    }

    // Prevent launching duplicate concurrent fetches for the same service
    const existing = services.get(mdl.fullName);
    if (existing && (existing.isLoading || !existing.hasCrashed)) {
        return;
    }

    services.set(mdl.fullName, {
        context: null,
        isLoading: true,
        hasCrashed: false,
        error: null
    });

    const sandbox = {};
    const disAllowed = ['services', 'module', 'global', 'inDebug', 'currentClient', 'currentModule'];

    Object.getOwnPropertyNames(global).forEach(prop => {
        // Node.js v4.4.3 does not have Array.prototype.includes
        if (disAllowed.indexOf(prop) >= 0) return;
        sandbox[prop] = global[prop];
    });

    sandbox['require'] = require;
    sandbox['tizen'] = global.tizen;
    sandbox['module'] = { exports: {} };

    fetch(resolveModuleUrl(mdl.fullName, mdl.serviceFile), getFetchOptions(mdl.fullName, 10000))
        .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.text();
        })
        .then(script => {
            const ctx = vm.createContext(sandbox);
            services.set(mdl.fullName, {
                context: ctx,
                isLoading: false,
                hasCrashed: false,
                error: null
            });

            try {
                vm.runInContext(script, ctx);
            } catch (e) {
                console.error(`Service ${mdl.fullName} crashed:`, e && e.message ? e.message : e);
                services.set(mdl.fullName, {
                    context: ctx,
                    isLoading: false,
                    hasCrashed: true,
                    error: e && e.message ? e.message : String(e)
                });
            }
        })
        .catch(e => {
            console.error(`Failed to fetch service ${mdl.fullName}:`, e && e.message ? e.message : e);
            services.set(mdl.fullName, {
                context: null,
                isLoading: false,
                hasCrashed: true,
                error: e && e.message ? e.message : String(e)
            });
        });
}

module.exports = startService;
