import { describe, expect, it } from 'vitest';
import { createPedalRestartDetector } from './pedalRestart';

/** Sends one sample per second and returns the second of the restart, or -1. */
function restartSecond(watts: number[]) {
    const isRestart = createPedalRestartDetector();
    return watts.findIndex((w, second) => isRestart(w, second * 1000));
}

describe('createPedalRestartDetector', () => {
    it('detects 2 seconds of pedaling after a stop', () => {
        expect(restartSecond([150, 80, 0, 0, 120, 130, 140])).toBe(6);
    });

    it('detects a restart when the rider stopped before the pause', () => {
        expect(restartSecond([0, 120, 130, 140])).toBe(3);
    });

    it('detects a restart when no trainer data came before the pause', () => {
        expect(restartSecond([-1, 120, 130, 140])).toBe(3);
    });

    it('ignores a rider who never stopped', () => {
        expect(restartSecond([150, 150, 150, 150, 150, 150])).toBe(-1);
    });

    it('ignores short pushes on the pedals', () => {
        expect(restartSecond([0, 60, 0, 60, 70, 0])).toBe(-1);
    });

    it('treats a trainer that goes silent as a stop', () => {
        const isRestart = createPedalRestartDetector();
        expect(isRestart(150, 0)).toBe(false);
        expect(isRestart(120, 60_000)).toBe(false);
        expect(isRestart(120, 61_000)).toBe(false);
        expect(isRestart(120, 62_000)).toBe(true);
    });
});
