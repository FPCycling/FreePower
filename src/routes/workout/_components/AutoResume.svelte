<script lang="ts">
    import { createPedalRestartDetector } from '../../../utils/pedalRestart';
    import { trainerMetrics } from '../_stores/trainer';

    // Mounted only while the ride is paused, so each pause starts with auto-resume on.
    let { onResume }: { onResume: () => void } = $props();

    let enabled = $state(true);

    $effect(() => {
        if (!enabled) return;
        const isRestart = createPedalRestartDetector();
        return trainerMetrics.subscribe(({ power }) => {
            if (isRestart(power, performance.now())) onResume();
        });
    });
</script>

<!-- A button, not a checkbox: Space must still resume the ride after a click here. -->
<button
    type="button"
    role="switch"
    aria-checked={enabled}
    title="Resume when you start to pedal again"
    onclick={() => (enabled = !enabled)}
    class="inline-flex items-center gap-2 rounded-sm px-3 py-2.5 text-sm font-medium hover:bg-neutral-300 active:bg-neutral-400 dark:hover:bg-neutral-800 dark:active:bg-neutral-700"
>
    <span
        class={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${enabled ? 'bg-pink-300' : 'bg-neutral-400 dark:bg-neutral-600'}`}
    >
        <span class={`h-4 w-4 rounded-full bg-white transition-transform ${enabled ? 'translate-x-4' : ''}`}></span>
    </span>
    Auto-resume
</button>
