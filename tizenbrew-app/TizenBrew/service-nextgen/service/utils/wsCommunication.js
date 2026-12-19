"use strict";

class Connection {
    constructor(connection) {
        this.connection = connection;
        this.isReady = false;
    }

    isOpen() {
        return Boolean(this.connection && this.connection.readyState === 1);
    }

    send(data) {
        if (!this.isOpen()) {
            return false;
        }
        try {
            this.connection.send(JSON.stringify(data));
            return true;
        } catch (e) {
            console.error('WebSocket send failed:', e && e.message ? e.message : e);
            return false;
        }
    }

    Event(event, payload) {
        return {
            type: event,
            payload: payload
        };
    }
}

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

module.exports = {
    Connection,
    Events
};
