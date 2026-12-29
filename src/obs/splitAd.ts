/**
 * «Anunci + càmera»: the ad plays in a big box and the live camera goes on in a small one at the bottom right.
 * The overlay draws the frame with a see-through window; the overlay running inside OBS (executor) puts the whole
 * live scene, scaled down, exactly behind that window. Both use these boxes (stage px, 1920×1080).
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const SPLIT_AD: Box = { x: 48, y: 48, w: 1360, h: 765 };
export const SPLIT_CAM: Box = { x: 1432, y: 776, w: 440, h: 247.5 };
export const SPLIT_CAM_RADIUS = 18;
/** The live scene OBS puts behind the window is this much wider on each side, so no edge shows round it. */
export const SPLIT_CAM_BLEED = 6;
/** The camera goes back to full screen this long before the frame goes away (end of the break, or a full-screen video next). */
export const SPLIT_LEAVE_S = 1.5;
