"use strict";

const fetch = require('node-fetch');
const { getAgent } = require('./moduleUrl.js');
const { SDB_HOST, SDB_PORT, SimpleSdbClient } = require('./sdbClient.js');

const REPO = 'MiloMatic/TizenBrew';

function compareVersions(a, b) {
    const clean = (v) => String(v || '').replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
    const pa = clean(a);
    const pb = clean(b);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const na = pa[i] || 0;
        const nb = pb[i] || 0;
        if (na > nb) return 1;
        if (na < nb) return -1;
    }
    return 0;
}

function checkForUpdate(currentVersion) {
    const url = `https://api.github.com/repos/${REPO}/releases/latest?_tb=${Date.now()}`;
    return fetch(url, {
        agent: getAgent,
        timeout: 10000,
        headers: {
            'User-Agent': 'TizenBrew-SelfUpdater',
            'Accept': 'application/vnd.github+json',
            'Cache-Control': 'no-cache'
        }
    })
        .then(res => {
            if (!res.ok) {
                if (res.status === 404) {
                    return null;
                }
                throw new Error(`GitHub API HTTP ${res.status}`);
            }
            return res.json();
        })
        .then(release => {
            if (!release || !release.tag_name) {
                return {
                    hasUpdate: false,
                    currentVersion: currentVersion || '0.0.0',
                    latestVersion: currentVersion || '0.0.0'
                };
            }

            const latestVersion = String(release.tag_name).replace(/^v/i, '');
            const assets = Array.isArray(release.assets) ? release.assets : [];
            const wgtAsset = assets.find(a => a && typeof a.name === 'string' && a.name.toLowerCase().slice(-4) === '.wgt');
            const hasUpdate = Boolean(wgtAsset && compareVersions(latestVersion, currentVersion) > 0);

            return {
                hasUpdate,
                currentVersion: currentVersion || '0.0.0',
                latestVersion,
                downloadUrl: wgtAsset ? wgtAsset.browser_download_url : null,
                assetName: wgtAsset ? wgtAsset.name : null,
                htmlUrl: release.html_url || null
            };
        });
}

function installUpdate(downloadUrl, onStatus) {
    const report = typeof onStatus === 'function' ? onStatus : () => {};
    if (!downloadUrl || typeof downloadUrl !== 'string') {
        return Promise.reject(new Error('Missing download URL'));
    }

    report('downloading');
    return fetch(downloadUrl, {
        agent: getAgent,
        timeout: 60000,
        headers: {
            'User-Agent': 'TizenBrew-SelfUpdater',
            'Cache-Control': 'no-cache'
        }
    })
        .then(res => {
            if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
            return res.buffer();
        })
        .then(wgtBuf => {
            if (!wgtBuf || wgtBuf.length < 4 || wgtBuf[0] !== 0x50 || wgtBuf[1] !== 0x4b) {
                throw new Error('Downloaded file is not a valid .wgt package');
            }

            report('uploading', 'Connecting SDB...');
            const sdb = new SimpleSdbClient(SDB_HOST, SDB_PORT);
            const appInfo = tizen.application.getAppInfo();
            const pkgId = appInfo.packageId;
            const appId = `${pkgId}.TizenBrewStandalone`;

            return sdb.connect(3, 1200)
                .then(() => {
                    report('uploading', `Connected (max=${sdb.maxData})`);
                    return sdb.capability();
                })
                .then(caps => {
                    const toolPath = (caps.sdk_toolpath || '/home/owner/share/tmp/sdk_tools').replace(/\/+$/, '');
                    const remotePath = `${toolPath}/${pkgId}.wgt`;
                    return sdb.push(wgtBuf, remotePath, (done, total) => {
                        report('uploading', `${done}/${total}`);
                    }).then(() => remotePath);
                })
                .then(remotePath => {
                    report('installing');
                    return sdb.service(`shell:0 vd_appinstall ${appId} ${remotePath}`, 120000);
                })
                .then(output => {
                    sdb.close();
                    if (/fail(?:ed|ure)?|error|denied|cannot/i.test(output) && !/install completed/i.test(output)) {
                        throw new Error(`TV install error: ${output.trim()}`);
                    }
                    return output;
                })
                .catch(err => {
                    sdb.close();
                    throw err;
                });
        });
}

module.exports = {
    REPO,
    SimpleSdbClient,
    compareVersions,
    checkForUpdate,
    installUpdate
};
