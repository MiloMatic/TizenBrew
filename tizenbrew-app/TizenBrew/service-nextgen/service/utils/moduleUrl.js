"use strict";

const http = require('http');
const https = require('https');

const httpAgent = new http.Agent({ keepAlive: true });
const httpsAgent = new https.Agent({
    keepAlive: true,
    rejectUnauthorized: false
});

function getAgent(parsedUrl) {
    if (parsedUrl && parsedUrl.protocol === 'http:') {
        return httpAgent;
    }
    return httpsAgent;
}

function isGitHubModule(moduleFullName) {
    return typeof moduleFullName === 'string' && moduleFullName.indexOf('gh/') === 0;
}

function normalizeFilePath(filePath) {
    if (!filePath) return '';
    let normalized = String(filePath);
    while (normalized.indexOf('./') === 0) {
        normalized = normalized.slice(2);
    }
    while (normalized.indexOf('/') === 0) {
        normalized = normalized.slice(1);
    }
    return normalized;
}

function appendCacheBuster(url) {
    const sep = url.indexOf('?') === -1 ? '?' : '&';
    return `${url}${sep}_tb=${Date.now()}`;
}

function resolveModuleUrl(moduleFullName, filePath, options) {
    const opts = options || {};
    const cleanPath = normalizeFilePath(filePath);

    if (isGitHubModule(moduleFullName)) {
        const rest = moduleFullName.slice(3);
        const parts = rest.split('/');
        const owner = parts[0];
        const repoAndRef = parts[1] || '';
        const extraPath = parts.slice(2).join('/');

        let repo = repoAndRef;
        let ref = 'HEAD';
        const atIndex = repoAndRef.indexOf('@');
        if (atIndex !== -1) {
            repo = repoAndRef.slice(0, atIndex);
            ref = repoAndRef.slice(atIndex + 1) || 'HEAD';
        }

        const fullPath = extraPath ? `${extraPath}/${cleanPath}` : cleanPath;
        const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${fullPath}`;
        return opts.cacheBust === false ? rawUrl : appendCacheBuster(rawUrl);
    }

    const cdnUrl = `https://cdn.jsdelivr.net/${moduleFullName}/${cleanPath}`;
    return opts.cacheBust ? appendCacheBuster(cdnUrl) : cdnUrl;
}

function getFetchOptions(moduleFullName, timeoutMs) {
    const timeout = typeof timeoutMs === 'number' ? timeoutMs : 8000;
    if (isGitHubModule(moduleFullName)) {
        return {
            agent: getAgent,
            timeout: timeout,
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache'
            }
        };
    }
    return {
        agent: getAgent,
        timeout: timeout
    };
}

module.exports = {
    isGitHubModule,
    resolveModuleUrl,
    getFetchOptions,
    getAgent
};
