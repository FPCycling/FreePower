const PEDALING_WATTS = 10;
// Long enough to ignore one push on a pedal while the rider gets on the bike.
const SUSTAINED_MS = 2000;
// Some trainers send nothing while the rider does not pedal.
const SILENCE_MS = 5000;

/**
 * Returns a function that takes each power sample and returns true when the rider pedals again after a stop.
 * A rider who still pedals from before does not count.
 */
export function createPedalRestartDetector(): (watts: number, nowMs: number) => boolean {
    let hasStopped = false;
    let pedalingSince: number | undefined;
    let lastSampleAt: number | undefined;

    return (watts, nowMs) => {
        const isSilenceOver = lastSampleAt !== undefined && nowMs - lastSampleAt >= SILENCE_MS;
        lastSampleAt = nowMs;

        if (isSilenceOver) {
            hasStopped = true;
            pedalingSince = undefined;
        }

        if (watts < PEDALING_WATTS) {
            hasStopped = true;
            pedalingSince = undefined;
            return false;
        }

        pedalingSince ??= nowMs;
        return hasStopped && nowMs - pedalingSince >= SUSTAINED_MS;
    };
}
