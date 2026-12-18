"use strict";

const net = require('net');
const fetch = require('node-fetch');
const { getAgent } = require('./moduleUrl.js');

const REPO = 'MiloMatic/TizenBrew';
const SDB_HOST = '127.0.0.1';
const SDB_PORT = 26101;
const SDB_VERSION = 0x01000000;
const SDB_MAX_DATA = 256 * 1024;

const CMD_CNXN = 0x4e584e43; // 'CNXN'
const CMD_AUTH = 0x48545541; // 'AUTH'
const CMD_OPEN = 0x4e45504f; // 'OPEN'
const CMD_OKAY = 0x59414b4f; // 'OKAY'
const CMD_WRTE = 0x45545257; // 'WRTE'
const CMD_CLSE = 0x45534c43; // 'CLSE'

function allocBuf(size) {
    return typeof Buffer.alloc === 'function' ? Buffer.alloc(size) : new Buffer(size);
}

function bufFromString(str) {
    return typeof Buffer.from === 'function' ? Buffer.from(str, 'utf8') : new Buffer(str, 'utf8');
}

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
            const wgtAsset = assets.find(a => a && typeof a.name === 'string' && a.name.toLowerCase().endsWith('.wgt'));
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

function sumBytes(buf) {
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
        sum = (sum + buf[i]) >>> 0;
    }
    return sum;
}

class SimpleSdbClient {
    constructor(host, port) {
        this.host = host;
        this.port = port;
        this.socket = null;
        this.buffer = allocBuf(0);
        this.nextLocalId = 1;
        this.waiters = [];
        this.closed = false;
        this.error = null;
    }

    connect() {
        return new Promise((resolve, reject) => {
            const socket = net.createConnection({ host: this.host, port: this.port });
            this.socket = socket;

            const onConnectError = (err) => {
                this.error = err;
                this.closed = true;
                reject(err);
            };

            socket.once('error', onConnectError);
            socket.once('connect', () => {
                socket.removeListener('error', onConnectError);
                socket.on('data', (chunk) => this._onData(chunk));
                socket.on('error', (err) => {
                    this.error = err;
                    this._flushWaiters(err);
                });
                socket.on('close', () => {
                    this.closed = true;
                    this._flushWaiters(new Error('SDB connection closed'));
                });

                this._sendFrame(CMD_CNXN, SDB_VERSION, SDB_MAX_DATA, bufFromString('host::tizenbrew\0'));
                this._readFrame(10000).then(frame => {
                    if (frame.cmd === CMD_AUTH) {
                        throw new Error('SDB requested AUTH');
                    }
                    if (frame.cmd !== CMD_CNXN) {
                        throw new Error('Unexpected SDB handshake reply');
                    }
                    resolve();
                }).catch(reject);
            });
        });
    }

    close() {
        if (this.socket) {
            try {
                this.socket.destroy();
            } catch (e) {}
            this.socket = null;
        }
        this.closed = true;
    }

    _sendFrame(cmd, arg0, arg1, payload) {
        const data = payload || allocBuf(0);
        const header = allocBuf(24);
        header.writeUInt32LE(cmd >>> 0, 0);
        header.writeUInt32LE(arg0 >>> 0, 4);
        header.writeUInt32LE(arg1 >>> 0, 8);
        header.writeUInt32LE(data.length >>> 0, 12);
        header.writeUInt32LE(sumBytes(data) >>> 0, 16);
        header.writeUInt32LE((cmd ^ 0xFFFFFFFF) >>> 0, 20);
        this.socket.write(data.length > 0 ? Buffer.concat([header, data]) : header);
    }

    _onData(chunk) {
        this.buffer = this.buffer.length > 0 ? Buffer.concat([this.buffer, chunk]) : chunk;
        this._drainFrames();
    }

    _drainFrames() {
        while (this.waiters.length > 0 && this.buffer.length >= 24) {
            const length = this.buffer.readUInt32LE(12);
            if (this.buffer.length < 24 + length) break;

            const cmd = this.buffer.readUInt32LE(0);
            const arg0 = this.buffer.readUInt32LE(4);
            const arg1 = this.buffer.readUInt32LE(8);
            const magic = this.buffer.readUInt32LE(20);
            const payload = length > 0 ? this.buffer.slice(24, 24 + length) : allocBuf(0);
            this.buffer = this.buffer.slice(24 + length);

            const waiter = this.waiters.shift();
            clearTimeout(waiter.timer);
            if (magic !== ((cmd ^ 0xFFFFFFFF) >>> 0)) {
                waiter.reject(new Error('Invalid SDB frame magic'));
            } else {
                waiter.resolve({ cmd, arg0, arg1, payload });
            }
        }
    }

    _flushWaiters(err) {
        while (this.waiters.length > 0) {
            const waiter = this.waiters.shift();
            clearTimeout(waiter.timer);
            waiter.reject(err);
        }
    }

    _readFrame(timeoutMs) {
        return new Promise((resolve, reject) => {
            if (this.closed) {
                return reject(this.error || new Error('SDB connection closed'));
            }
            const timer = setTimeout(() => {
                const idx = this.waiters.findIndex(w => w.resolve === resolve);
                if (idx !== -1) this.waiters.splice(idx, 1);
                reject(new Error('SDB read timeout'));
            }, timeoutMs || 30000);
            this.waiters.push({ resolve, reject, timer });
            this._drainFrames();
        });
    }

    service(name, timeoutMs) {
        const localId = this.nextLocalId++;
        this._sendFrame(CMD_OPEN, localId, 0, bufFromString(`${name}\0`));
        const chunks = [];
        let remoteId = null;

        const loop = () => {
            return this._readFrame(timeoutMs || 60000).then(frame => {
                if (frame.arg1 !== localId) return loop();
                if (frame.cmd === CMD_OKAY) {
                    remoteId = frame.arg0;
                    return loop();
                }
                if (frame.cmd === CMD_WRTE) {
                    chunks.push(frame.payload);
                    this._sendFrame(CMD_OKAY, localId, frame.arg0);
                    return loop();
                }
                if (frame.cmd === CMD_CLSE) {
                    if (remoteId !== null) {
                        this._sendFrame(CMD_CLSE, localId, frame.arg0);
                    }
                    return Buffer.concat(chunks).toString('utf8');
                }
                return loop();
            });
        };

        return loop();
    }

    capability() {
        return this.service('capability:', 10000).then(text => {
            const caps = {};
            text.split(/\r?\n/).forEach(line => {
                const idx = line.indexOf(':');
                if (idx !== -1) {
                    const key = line.slice(0, idx).replace(/[\s\0]/g, '');
                    const value = line.slice(idx + 1).trim();
                    caps[key] = value;
                }
            });
            return caps;
        });
    }

    push(dataBuf, remotePath) {
        const localId = this.nextLocalId++;
        this._sendFrame(CMD_OPEN, localId, 0, bufFromString('sync:\0'));

        const waitOpen = () => {
            return this._readFrame(15000).then(frame => {
                if (frame.arg1 !== localId) return waitOpen();
                if (frame.cmd === CMD_CLSE) throw new Error('TV refused SDB sync transfer');
                if (frame.cmd === CMD_OKAY) return frame.arg0;
                return waitOpen();
            });
        };

        const syncPacket = (tag, payloadBuf) => {
            const hdr = allocBuf(8);
            bufFromString(tag).copy(hdr, 0, 0, 4);
            hdr.writeUInt32LE(payloadBuf.length >>> 0, 4);
            return Buffer.concat([hdr, payloadBuf]);
        };

        const writeAck = (remoteId, chunk) => {
            this._sendFrame(CMD_WRTE, localId, remoteId, chunk);
            const waitAck = () => {
                return this._readFrame(30000).then(frame => {
                    if (frame.arg1 !== localId) return waitAck();
                    if (frame.cmd === CMD_OKAY) return;
                    if (frame.cmd === CMD_CLSE) throw new Error('TV closed SDB sync transfer');
                    return waitAck();
                });
            };
            return waitAck();
        };

        return waitOpen().then(remoteId => {
            const pathBuf = bufFromString(remotePath);
            let chain = writeAck(remoteId, syncPacket('SEND', pathBuf));
            const chunkSize = 64 * 1024;
            for (let offset = 0; offset < dataBuf.length; offset += chunkSize) {
                const slice = dataBuf.slice(offset, Math.min(offset + chunkSize, dataBuf.length));
                chain = chain.then(() => writeAck(remoteId, syncPacket('DATA', slice)));
            }
            const donePayload = allocBuf(4);
            donePayload.writeUInt32LE(Math.floor(Date.now() / 1000) >>> 0, 0);
            chain = chain.then(() => writeAck(remoteId, syncPacket('DONE', donePayload)));

            return chain.then(() => {
                let reply = allocBuf(0);
                const waitReply = () => {
                    if (reply.length >= 8) return Promise.resolve(reply);
                    return this._readFrame(30000).then(frame => {
                        if (frame.arg1 !== localId) return waitReply();
                        if (frame.cmd === CMD_WRTE) {
                            reply = Buffer.concat([reply, frame.payload]);
                            this._sendFrame(CMD_OKAY, localId, frame.arg0);
                            return waitReply();
                        }
                        if (frame.cmd === CMD_CLSE) {
                            return reply;
                        }
                        return waitReply();
                    });
                };

                return waitReply().then(rep => {
                    this._sendFrame(CMD_CLSE, localId, remoteId);
                    const status = rep.slice(0, 4).toString('utf8');
                    if (status !== 'OKAY') {
                        throw new Error(`SDB push failed: ${rep.slice(8).toString('utf8') || status}`);
                    }
                });
            });
        });
    }
}

function installUpdate(downloadUrl, onStatus) {
    const report = typeof onStatus === 'function' ? onStatus : () => {};
    if (!downloadUrl || typeof downloadUrl !== 'string') {
        return Promise.reject(new Error('Missing download URL'));
    }

    report('downloading');
    return fetch(downloadUrl, {
        agent: getAgent,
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

            report('uploading');
            const sdb = new SimpleSdbClient(SDB_HOST, SDB_PORT);
            const appInfo = tizen.application.getAppInfo();
            const pkgId = appInfo.packageId;
            const appId = `${pkgId}.TizenBrewStandalone`;

            return sdb.connect()
                .then(() => sdb.capability())
                .then(caps => {
                    const toolPath = (caps.sdk_toolpath || '/home/owner/share/tmp/sdk_tools').replace(/\/+$/, '');
                    const remotePath = `${toolPath}/${pkgId}.wgt`;
                    return sdb.push(wgtBuf, remotePath).then(() => remotePath);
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
    compareVersions,
    checkForUpdate,
    installUpdate
};
