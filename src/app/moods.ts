/**
 * The five moods. Each prompt keeps the camera still and asks only for motion a loop can
 * survive: breathing, a blink, a glance, cloth and hair. mischief reads the prompt as
 * motion, so it never describes what the art already shows.
 *
 * Lesson from mischief-atlas: at 3 s, very small facial motion often barely moves. Each
 * prompt names one clear action (a slow blink, a glance to the side, a sharp breath) on top
 * of the idle motion, so the mood reads even in a short clip.
 */

export interface Mood {
  /** Stable id, used in file names. */
  id: string;
  label: string;
  prompt: string;
}

const STILL = "Locked-off camera, no camera movement. The character stays in place, centred.";

export const MOODS: readonly Mood[] = [
  { id: "calm", label: "Calm", prompt: `${STILL} Slow, relaxed breathing that lifts the shoulders, one slow blink, hair and cloth drift gently in a light breeze.` },
  { id: "happy", label: "Happy", prompt: `${STILL} The character breaks into a warm smile, eyes crinkle, a small bounce in the shoulders, hair sways.` },
  { id: "angry", label: "Angry", prompt: `${STILL} The brow lowers into a frown, a sharp breath through the nose, shoulders tense and rise, a slight lean forward.` },
  { id: "scared", label: "Scared", prompt: `${STILL} Eyes widen and dart to one side, quick shallow breaths, the character flinches back slightly and trembles.` },
  { id: "thinking", label: "Thinking", prompt: `${STILL} The eyes glance up and to the side, the head tilts slowly, a thoughtful pause, one slow blink.` },
] as const;

export function findMood(id: string): Mood | undefined {
  return MOODS.find((m) => m.id === id);
}

/** The full prompt: the mood, then the optional character note ("long ears twitch, lantern sways"). */
export function promptFor(mood: Mood, note?: string): string {
  let n = note?.trim().replace(/\s+/g, " ");
  if (n) n = n[0]!.toUpperCase() + n.slice(1);
  return n ? `${mood.prompt} ${n.endsWith(".") ? n : `${n}.`}` : mood.prompt;
}
