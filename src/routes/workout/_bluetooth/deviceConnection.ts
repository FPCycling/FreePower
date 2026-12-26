/// <reference types="../../node_modules/@types/web-bluetooth" />

import { get, writable, type Readable } from 'svelte/store';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface DeviceConnection {
    state: Readable<ConnectionState>;
    /** Opens the browser chooser. Needs a user gesture. If it fails or is cancelled, looks for the last paired device again. */
    pair: () => Promise<void>;
    /** Looks for the last paired device for a few minutes, without the chooser. Returns false when it does not connect. */
    reconnect: () => Promise<boolean>;
}

const ADVERTISEMENT_WAIT_MS = 5000;
const CONNECT_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 3000;
const SEARCH_DURATION_MS = 5 * 60_000;

/**
 * Pairs a Bluetooth device and remembers it so later visits can reconnect without the chooser.
 * Reconnecting needs `navigator.bluetooth.getDevices()`, which Chrome still ships behind
 * chrome://flags/#enable-web-bluetooth-new-permissions-backend.
 */
export function createDeviceConnection(
    kind: string,
    service: BluetoothServiceUUID,
    setup: (service: BluetoothRemoteGATTService) => Promise<void>,
): DeviceConnection {
    const state = writable<ConnectionState>('disconnected');
    const storageKey = `bluetoothDevice:${kind}`;

    let search: AbortController | undefined;

    async function start(device: BluetoothDevice, server: BluetoothRemoteGATTServer) {
        device.ongattserverdisconnected = () => state.set('disconnected');
        await setup(await server.getPrimaryService(service));
        localStorage.setItem(storageKey, device.id);
        state.set('connected');
    }

    async function pair() {
        search?.abort();
        try {
            const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [service] }] });
            state.set('connecting');
            try {
                await start(device, await device.gatt!.connect());
            } catch (error) {
                state.set('disconnected');
                throw error;
            }
        } catch (error) {
            console.error(error);
            void reconnect();
        }
    }

    async function reconnect() {
        const id = localStorage.getItem(storageKey);
        if (!id || get(state) !== 'disconnected' || typeof navigator.bluetooth?.getDevices !== 'function') {
            return false;
        }

        search?.abort();
        search = new AbortController();
        const { signal } = search;
        signal.addEventListener('abort', () => {
            if (get(state) === 'connecting') state.set('disconnected');
        });

        const device = (await navigator.bluetooth.getDevices()).find((d) => d.id === id);
        if (!device) return false;

        // A heart rate strap only advertises while it is worn, so it often appears long after the page loads.
        const deadline = Date.now() + SEARCH_DURATION_MS;
        while (!signal.aborted) {
            state.set('connecting');
            try {
                await waitForAdvertisement(device, signal);
                if (signal.aborted) break;
                const server = await connectWithTimeout(device, signal);
                if (signal.aborted) break;
                await start(device, server);
                return true;
            } catch (error) {
                if (signal.aborted) break;
                if (Date.now() >= deadline) {
                    console.warn(`Could not reconnect ${kind}`, error);
                    state.set('disconnected');
                    break;
                }
                state.set('connecting');
                await sleep(RETRY_DELAY_MS, signal);
            }
        }
        return false;
    }

    return { state: { subscribe: state.subscribe }, pair, reconnect };
}

// Chrome may not connect to a remembered device until it has seen it advertise.
// Connect anyway after a short wait, since some platforms never fire the event.
async function waitForAdvertisement(device: BluetoothDevice, signal: AbortSignal) {
    if (typeof device.watchAdvertisements !== 'function') return;

    const done = new AbortController();
    const watching = AbortSignal.any([signal, done.signal]);
    const seen = new Promise<void>((resolve) => {
        (device as EventTarget).addEventListener('advertisementreceived', () => resolve(), { signal: watching });
    });
    try {
        await Promise.race([
            seen,
            sleep(ADVERTISEMENT_WAIT_MS, watching),
            device.watchAdvertisements({ signal: watching }).then(() => seen),
        ]);
    } catch {
        // Watching failed: try to connect directly.
    } finally {
        done.abort();
    }
}

// connect() can stay pending when the device goes out of range.
function connectWithTimeout(device: BluetoothDevice, signal: AbortSignal) {
    return Promise.race([
        device.gatt!.connect(),
        sleep(CONNECT_TIMEOUT_MS, signal).then(() => {
            throw new Error('Connection timed out');
        }),
    ]);
}

/** Resolves early when the signal aborts. */
function sleep(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve) => {
        if (signal.aborted) return resolve();
        const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', finish);
            resolve();
        };
        const timer = setTimeout(finish, ms);
        signal.addEventListener('abort', finish);
    });
}
