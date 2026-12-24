const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 500;

/**
 * Sends ERG targets one at a time, because Web Bluetooth rejects a write that starts during another one.
 * Only the latest waiting target is kept, and a failed write is tried again.
 */
export function createErgWriter(characteristic: Pick<BluetoothRemoteGATTCharacteristic, 'writeValue'>) {
    let pending: number | undefined;
    let busy = false;

    return async function send(watts: number): Promise<void> {
        pending = watts;
        if (busy) return;
        busy = true;

        let failures = 0;
        while (pending !== undefined) {
            const target: number = pending;
            pending = undefined;
            try {
                await characteristic.writeValue(new Uint8Array([0x42, target & 255, target >> 8]));
                failures = 0;
            } catch (error) {
                failures += 1;
                if (failures >= MAX_ATTEMPTS) {
                    console.error('Could not send the target to the trainer', error);
                    continue;
                }
                await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
                pending ??= target;
            }
        }

        busy = false;
    };
}
