import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { createDeviceConnection } from './deviceConnection';

function fakeDevice(id: string) {
    const service = {} as BluetoothRemoteGATTService;
    return {
        id,
        ongattserverdisconnected: null as null | (() => void),
        gatt: { connect: vi.fn(async () => ({ getPrimaryService: vi.fn(async () => service) })) },
    };
}

function stubBrowser(bluetooth: Partial<Bluetooth>) {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
    });
    vi.stubGlobal('navigator', { bluetooth });
    return storage;
}

describe('createDeviceConnection', () => {
    const setup = vi.fn(async () => {});

    beforeEach(() => setup.mockClear());
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('remembers the paired device', async () => {
        const device = fakeDevice('trainer-1');
        const storage = stubBrowser({ requestDevice: vi.fn(async () => device) as any });
        const connection = createDeviceConnection('trainer', 'cycling_power', setup);

        await connection.pair();

        expect(storage.get('bluetoothDevice:trainer')).toBe('trainer-1');
        expect(get(connection.state)).toBe('connected');
        expect(setup).toHaveBeenCalledOnce();
    });

    it('reconnects to the remembered device without the chooser', async () => {
        const other = fakeDevice('hr-1');
        const device = fakeDevice('trainer-1');
        const requestDevice = vi.fn();
        const storage = stubBrowser({ requestDevice, getDevices: vi.fn(async () => [other, device]) as any });
        storage.set('bluetoothDevice:trainer', 'trainer-1');
        const connection = createDeviceConnection('trainer', 'cycling_power', setup);

        expect(await connection.reconnect()).toBe(true);

        expect(device.gatt.connect).toHaveBeenCalledOnce();
        expect(other.gatt.connect).not.toHaveBeenCalled();
        expect(requestDevice).not.toHaveBeenCalled();
        expect(get(connection.state)).toBe('connected');
    });

    it('does nothing when the browser has no getDevices()', async () => {
        const storage = stubBrowser({ requestDevice: vi.fn() });
        storage.set('bluetoothDevice:trainer', 'trainer-1');
        const connection = createDeviceConnection('trainer', 'cycling_power', setup);

        expect(await connection.reconnect()).toBe(false);
        expect(get(connection.state)).toBe('disconnected');
    });

    function rememberedDevice(requestDevice: any = vi.fn()) {
        vi.useFakeTimers();
        const device = fakeDevice('hr-1');
        const storage = stubBrowser({ requestDevice, getDevices: vi.fn(async () => [device]) as any });
        storage.set('bluetoothDevice:heartRate', 'hr-1');
        return { device, connection: createDeviceConnection('heartRate', 'heart_rate', setup) };
    }

    it('keeps trying until the device is in range', async () => {
        const { device, connection } = rememberedDevice();
        device.gatt.connect.mockRejectedValueOnce(new Error('NetworkError'));
        device.gatt.connect.mockRejectedValueOnce(new Error('NetworkError'));

        const result = connection.reconnect();
        await vi.advanceTimersByTimeAsync(1000);
        expect(get(connection.state)).toBe('connecting');
        await vi.advanceTimersByTimeAsync(10_000);

        expect(await result).toBe(true);
        expect(device.gatt.connect).toHaveBeenCalledTimes(3);
        expect(get(connection.state)).toBe('connected');
    });

    it('tries again when a connection attempt hangs', async () => {
        const { device, connection } = rememberedDevice();
        device.gatt.connect.mockReturnValueOnce(new Promise(() => {}));

        const result = connection.reconnect();
        await vi.advanceTimersByTimeAsync(20_000);

        expect(await result).toBe(true);
        expect(device.gatt.connect).toHaveBeenCalledTimes(2);
    });

    it('gives up after a few minutes', async () => {
        const { device, connection } = rememberedDevice();
        device.gatt.connect.mockRejectedValue(new Error('NetworkError'));
        vi.spyOn(console, 'warn').mockImplementation(() => {});

        const result = connection.reconnect();
        await vi.advanceTimersByTimeAsync(6 * 60_000);

        expect(await result).toBe(false);
        expect(get(connection.state)).toBe('disconnected');
    });

    it('stops looking while the chooser is open, and looks again when it is cancelled', async () => {
        let cancelChooser!: (error: Error) => void;
        const { device, connection } = rememberedDevice(
            vi.fn(() => new Promise((_, reject) => (cancelChooser = reject))),
        );
        device.gatt.connect.mockRejectedValueOnce(new Error('NetworkError'));
        vi.spyOn(console, 'error').mockImplementation(() => {});

        const search = connection.reconnect();
        await vi.advanceTimersByTimeAsync(1000);
        const pairing = connection.pair();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(await search).toBe(false);
        expect(device.gatt.connect).toHaveBeenCalledOnce();
        expect(get(connection.state)).toBe('disconnected');

        cancelChooser(new Error('NotFoundError'));
        await pairing;
        await vi.advanceTimersByTimeAsync(1000);
        expect(get(connection.state)).toBe('connected');
    });

    it('connects as soon as the device advertises, and stops watching', async () => {
        const { device, connection } = rememberedDevice();
        let watchSignal: AbortSignal | undefined;
        const target = Object.assign(new EventTarget(), device, {
            watchAdvertisements: vi.fn(async ({ signal }: { signal: AbortSignal }) => void (watchSignal = signal)),
        });
        (navigator.bluetooth.getDevices as any).mockResolvedValue([target]);

        const result = connection.reconnect();
        await vi.advanceTimersByTimeAsync(1000);
        expect(device.gatt.connect).not.toHaveBeenCalled();
        target.dispatchEvent(new Event('advertisementreceived'));

        expect(await result).toBe(true);
        expect(watchSignal?.aborted).toBe(true);
    });

    it('marks the device disconnected when the connection drops', async () => {
        const device = fakeDevice('trainer-1');
        stubBrowser({ requestDevice: vi.fn(async () => device) as any });
        const connection = createDeviceConnection('trainer', 'cycling_power', setup);
        await connection.pair();

        device.ongattserverdisconnected?.();

        expect(get(connection.state)).toBe('disconnected');
    });
});
