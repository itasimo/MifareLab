const MARGIN = 16;
/** Lowest dialog in which the text can still be read by scrolling. */
const MIN_HEIGHT = 170;
const clamp = (value, max) => Math.max(MARGIN, Math.min(value, max - MARGIN));

/**
 * Where to put a dialog so that it does not cover its target: beside it, or below, or above. When the target leaves
 * no room it goes in the corner that covers the least of it.
 * @param {{left: number, top: number, right: number, bottom: number}|null} target Null for the center
 * @param {{width: number, height: number}} size Of the dialog
 * @param {{width: number, height: number}} view Of the window
 * @returns {{left: number, top: number}}
 */
export function place(target, { width, height }, view) {
    const middle = (from, to, length, max) => clamp((from + to - length) / 2, max - length);
    if (!target) return { left: middle(0, view.width, width, view.width), top: middle(0, view.height, height, view.height) };
    const top = middle(target.top, target.bottom, height, view.height);
    const left = middle(target.left, target.right, width, view.width);
    const sides = [
        { left: target.right + MARGIN, top },
        { left: target.left - MARGIN - width, top },
        { left, top: target.bottom + MARGIN },
        { left, top: target.top - MARGIN - height },
    ];
    const fits = (spot) => spot.left >= MARGIN && spot.top >= MARGIN && spot.left + width <= view.width - MARGIN && spot.top + height <= view.height - MARGIN;
    const side = sides.find(fits);
    if (side) return side;
    const [right, bottom] = [Math.max(MARGIN, view.width - MARGIN - width), Math.max(MARGIN, view.height - MARGIN - height)];
    const covered = (spot) => Math.max(0, Math.min(spot.left + width, target.right) - Math.max(spot.left, target.left)) * Math.max(0, Math.min(spot.top + height, target.bottom) - Math.max(spot.top, target.top));
    return [{ left: right, top: bottom }, { left: MARGIN, top: bottom }, { left: right, top: MARGIN }, { left: MARGIN, top: MARGIN }]
        .reduce((best, spot) => (covered(spot) < covered(best) ? spot : best));
}

/**
 * Highest a dialog may be. In a low window it shrinks to the free space above or below its target, if that is enough.
 * @returns {number}
 */
export function heightLimit(target, width, view) {
    const whole = view.height - 2 * MARGIN;
    if (!target || Math.max(target.left, view.width - target.right) >= width + 2 * MARGIN) return whole;
    const free = Math.max(target.top, view.height - target.bottom) - 2 * MARGIN;
    return free >= MIN_HEIGHT ? free : whole;
}
