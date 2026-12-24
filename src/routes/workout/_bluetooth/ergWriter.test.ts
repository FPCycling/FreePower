import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createErgWriter } from './ergWriter';

const erg = (watts: number) => new Uint8Array([0x42, watts & 255, watts >> 8]);

describe('createErgWriter', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('sends the same target again when asked', async () => {
        const writeValue = vi.fn(async () => {});
        const send = createErgWriter({ writeValue });

        await send(300);
        await send(300);

        expect(writeValue.mock.calls).toEqual([[erg(300)], [erg(300)]]);
    });

    it('waits for the current write, then sends only the latest target', async () => {
        let finishFirst = () => {};
        const writeValue = vi
            .fn(async () => {})
            .mockImplementationOnce(() => new Promise<void>((resolve) => (finishFirst = resolve)));
        const send = createErgWriter({ writeValue });

        const done = send(100);
        send(101);
        send(102);
        expect(writeValue).toHaveBeenCalledTimes(1);

        finishFirst();
        await done;
        expect(writeValue.mock.calls).toEqual([[erg(100)], [erg(102)]]);
    });

    it('tries a failed write again', async () => {
        const writeValue = vi.fn(async () => {}).mockRejectedValueOnce(new Error('GATT busy'));
        const send = createErgWriter({ writeValue });

        const done = send(200);
        await vi.runAllTimersAsync();
        await done;

        expect(writeValue.mock.calls).toEqual([[erg(200)], [erg(200)]]);
    });

    it('stops after 3 failures and still accepts the next target', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const writeValue = vi.fn(async () => {
            throw new Error('disconnected');
        });
        const send = createErgWriter({ writeValue });

        const done = send(200);
        await vi.runAllTimersAsync();
        await done;
        expect(writeValue).toHaveBeenCalledTimes(3);

        writeValue.mockImplementation(async () => undefined as never);
        await send(210);
        expect(writeValue).toHaveBeenLastCalledWith(erg(210));
    });
});
