"use strict";

const net = require('net');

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

// Node.js v4.4.3 (Tizen 3.0) safe Buffer helpers
function allocBuf(size) {
    return new Buffer(size);
}

function bufFromString(str) {
    return new Buffer(str, 'utf8');
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function sumBytes(buf) {
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
        sum = (sum + buf[i]) >>> 0;
    }
    return sum;
}

function extractDebugPort(output) {
    if (!output || typeof output !== 'string') return null;

    const patterns = [
        /(?:debug[\s_-]*port|port)\s*:\s*(\d{2,5})/i,
        /debug[^\r\n:]*:\s*(\d{2,5})/i
    ];

    for (let i = 0; i < patterns.length; i++) {
        const match = output.match(patterns[i]);
        if (match && match[1]) {
            const port = parseInt(match[1], 10);
            if (port > 0 && port <= 65535) {
                return port;
            }
        }
    }

    if (/debug/i.test(output)) {
        const fallback = output.match(/:\s*(\d{2,5})\b/);
        if (fallback && fallback[1]) {
            const port = parseInt(fallback[1], 10);
            if (port > 0 && port <= 65535) {
                return port;
            }
        }
    }

    return null;
}

class SimpleSdbClient {
    constructor(host, port) {
        this.host = host || SDB_HOST;
        this.port = port || SDB_PORT;
        this.socket = null;
        this.buffer = allocBuf(0);
        this.nextLocalId = 1;
        this.waiters = [];
        this.closed = false;
        this.error = null;
        this.maxData = 4096;
    }

    connect(attempts, retryDelayMs) {
        const maxAttempts = attempts || 3;
        const backoff = retryDelayMs || 1000;
        const tryOnce = (attempt) => {
            return this._connectOnce().catch(err => {
                this.close();
                if (attempt >= maxAttempts) {
                    throw err;
                }
                return delay(backoff).then(() => tryOnce(attempt + 1));
            });
        };
        return tryOnce(1);
    }

    _connectOnce() {
        this.buffer = allocBuf(0);
        this.waiters = [];
        this.closed = false;
        this.error = null;

        return new Promise((resolve, reject) => {
            let settled = false;
            const fail = (err) => {
                if (settled) return;
                settled = true;
                clearTimeout(connectTimer);
                this.error = err;
                this.closed = true;
                this.close();
                reject(err);
            };

            const connectTimer = setTimeout(() => {
                fail(new Error(`SDB TCP connect timeout (${this.host}:${this.port})`));
            }, 8000);

            const socket = net.createConnection({ host: this.host, port: this.port });
            this.socket = socket;

            socket.once('error', fail);
            socket.once('connect', () => {
                try {
                    clearTimeout(connectTimer);
                    socket.removeListener('error', fail);
                    try {
                        socket.setNoDelay(true);
                    } catch (e) {}

                    socket.on('data', (chunk) => this._onData(chunk));
                    socket.on('error', (err) => {
                        this.error = err;
                        this._flushWaiters(err);
                    });
                    socket.on('close', () => {
                        this.closed = true;
                        this._flushWaiters(new Error('SDB connection closed by TV'));
                    });

                    this._sendFrame(CMD_CNXN, SDB_VERSION, SDB_MAX_DATA, bufFromString('host::tizenbrew\0'));
                    this._readFrame(8000).then(frame => {
                        if (frame.cmd === CMD_AUTH) {
                            throw new Error('SDB requested AUTH');
                        }
                        if (frame.cmd !== CMD_CNXN) {
                            throw new Error(`Unexpected SDB handshake reply: 0x${frame.cmd.toString(16)}`);
                        }
                        this.maxData = Math.min(SDB_MAX_DATA, frame.arg1 || 4096);
                        settled = true;
                        resolve();
                    }).catch(fail);
                } catch (err) {
                    fail(err);
                }
            });
        });
    }

    close() {
        this.closed = true;
        this._flushWaiters(this.error || new Error('SDB connection closed'));
        if (this.socket) {
            try {
                this.socket.removeAllListeners();
                this.socket.destroy();
            } catch (e) {}
            this.socket = null;
        }
    }

    _sendFrame(cmd, arg0, arg1, payload) {
        if (!this.socket || this.closed) {
            throw new Error('SDB socket is not open');
        }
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
        try {
            this.buffer = this.buffer.length > 0 ? Buffer.concat([this.buffer, chunk]) : chunk;
            this._drainFrames();
        } catch (err) {
            this.error = err;
            this._flushWaiters(err);
            this.close();
        }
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
                waiter.reject(new Error(`Invalid SDB frame magic for cmd 0x${cmd.toString(16)}`));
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
                for (let i = 0; i < this.waiters.length; i++) {
                    if (this.waiters[i].resolve === resolve) {
                        this.waiters.splice(i, 1);
                        break;
                    }
                }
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
                        try {
                            this._sendFrame(CMD_CLSE, localId, frame.arg0);
                        } catch (e) {}
                    }
                    return Buffer.concat(chunks).toString('utf8');
                }
                return loop();
            });
        };

        return loop();
    }

    /**
     * Launch a Tizen web app in debug mode and resolve as soon as the debug port is printed.
     * Closes the SDB socket cleanly after launch settles.
     */
    launchDebugApp(appId, isTizen3, timeoutMs) {
        const localId = this.nextLocalId++;
        const cmd = `shell:0 debug ${appId}${isTizen3 ? ' 0' : ''}`;
        this._sendFrame(CMD_OPEN, localId, 0, bufFromString(`${cmd}\0`));

        const chunks = [];
        let remoteId = null;
        const deadline = Date.now() + (timeoutMs || 8000);

        const loop = () => {
            const remaining = deadline - Date.now();
            if (remaining <= 0) {
                const text = Buffer.concat(chunks).toString('utf8').trim();
                return Promise.reject(new Error(`Timed out waiting for debug port (${text || 'no SDB output'})`));
            }

            return this._readFrame(remaining).then(frame => {
                if (frame.arg1 !== localId) return loop();
                if (frame.cmd === CMD_OKAY) {
                    remoteId = frame.arg0;
                    return loop();
                }
                if (frame.cmd === CMD_WRTE) {
                    chunks.push(frame.payload);
                    try {
                        this._sendFrame(CMD_OKAY, localId, frame.arg0);
                    } catch (e) {}

                    const output = Buffer.concat(chunks).toString('utf8');
                    const port = extractDebugPort(output);
                    if (port) {
                        // Give sdbd a brief moment to finish spawning the debugged app before tearing down the stream
                        setTimeout(() => {
                            try {
                                if (remoteId !== null && !this.closed) {
                                    this._sendFrame(CMD_CLSE, localId, remoteId);
                                }
                            } catch (e) {}
                            this.close();
                        }, 1000);
                        return { port, output };
                    }
                    return loop();
                }
                if (frame.cmd === CMD_CLSE) {
                    const output = Buffer.concat(chunks).toString('utf8');
                    const port = extractDebugPort(output);
                    if (remoteId !== null) {
                        try {
                            this._sendFrame(CMD_CLSE, localId, frame.arg0);
                        } catch (e) {}
                    }
                    this.close();
                    if (port) {
                        return { port, output };
                    }
                    throw new Error(`Debug launch closed without port: ${output.trim() || 'empty output'}`);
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

    push(dataBuf, remotePath, onProgress) {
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

            // Keep every WRTE packet strictly below the TV's negotiated max_data (plus 8-byte sync header).
            const chunkSize = Math.min(32 * 1024, Math.max(1024, this.maxData - 64));
            const totalChunks = Math.ceil(dataBuf.length / chunkSize);

            const sendChunk = (index) => {
                const offset = index * chunkSize;
                if (offset >= dataBuf.length) return Promise.resolve();
                const slice = dataBuf.slice(offset, Math.min(offset + chunkSize, dataBuf.length));
                if (typeof onProgress === 'function' && (index === 0 || (index + 1) % 4 === 0 || index + 1 === totalChunks)) {
                    onProgress(index + 1, totalChunks);
                }
                return writeAck(remoteId, syncPacket('DATA', slice)).then(() => sendChunk(index + 1));
            };

            chain = chain.then(() => sendChunk(0));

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
                    try {
                        this._sendFrame(CMD_CLSE, localId, remoteId);
                    } catch (e) {}
                    const status = rep.slice(0, 4).toString('utf8');
                    if (status !== 'OKAY') {
                        throw new Error(`SDB push failed: ${rep.slice(8).toString('utf8') || status}`);
                    }
                });
            });
        });
    }
}

module.exports = {
    SDB_HOST,
    SDB_PORT,
    SimpleSdbClient,
    extractDebugPort,
    delay
};
