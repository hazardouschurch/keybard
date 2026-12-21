// Which switch closes the matrix tester when held (MatrixTester.tsx).
//
// While the tester is open the board's typing is paused, so no key from the
// Svalboard reaches the page; Keybard watches the switches instead.

export const EXIT_HOLD_MS = 2000;

export interface MatrixPos {
    row: number;
    col: number;
}

export interface TesterExitKey {
    /** Holding any one of these switches for EXIT_HOLD_MS closes the tester. */
    keys: MatrixPos[];
    /** How the note names them. */
    name: string;
}

/**
 * The ring finger's outward key on each half (left row 3 col 4, right row 8 col 1 on a
 * Svalboard). Either one, held alone, closes the tester, whatever the keymap and whichever
 * halves are plugged in: one half connected must be enough to leave.
 */
export const RING_OUT_EXIT: TesterExitKey = {
    keys: [{ row: 3, col: 4 }, { row: 8, col: 1 }],
    name: "either ring finger's outward key",
};

/** The tester's exit keys: the same on every board and keymap. */
export const findTesterExitKey = (): TesterExitKey => RING_OUT_EXIT;

export const isExitHeld = (exit: TesterExitKey, pressed: (row: number, col: number) => boolean) =>
    exit.keys.some((k) => pressed(k.row, k.col));

/**
 * The exit hold, one call per drawn frame. A hold counts only while the tester
 * is live (reading while Keybard is in front of you) and only for a press that
 * started after the fresh reading taken on opening or on coming back: an Esc
 * already down in that reading (held when focus left, or pressed while away)
 * has to go up and down again. Going away (live false) ends any hold.
 */
export class ExitHold {
    private armed = false;
    private start: number | null = null;
    private sync = 0;

    reset(): void {
        this.armed = false;
        this.start = null;
    }

    /**
     * `held`: every exit switch is down; `anyDown`: at least one is. `sync`
     * numbers the fresh reading (TesterEngine.syncs) and `downAtSync` says
     * whether any exit switch was down in it. Returns the ms left in the hold
     * (0 = close now), or null when there is no hold.
     */
    update(live: boolean, held: boolean, anyDown: boolean, now: number, sync = 0, downAtSync = true): number | null {
        if (sync !== this.sync) {
            this.sync = sync;
            this.armed = !downAtSync;
            this.start = null;
        }
        if (!live) {
            // Only the hold ends. Armed stays as the baseline set it: the first
            // live read may land a frame after the baseline, and a press in
            // between is fresh. Going away calls reset(), and each return brings
            // a new sync before live turns true.
            this.start = null;
            return null;
        }
        if (!anyDown) {
            this.armed = true;
            this.start = null;
            return null;
        }
        if (!held || !this.armed) {
            this.start = null;
            return null;
        }
        if (this.start === null) this.start = now;
        return Math.max(0, EXIT_HOLD_MS - (now - this.start));
    }
}
