/**
 * Red-flag detection, run on every user message BEFORE the model is called.
 *
 * The app runs the same check on the phone (app/src/engine/safety.ts) so the
 * safety reply also appears offline. When a message matches, Lucia stops
 * coaching and points the user to a doctor or 112. The model is never asked to
 * handle these; a fixed, reviewed message is returned instead.
 */

export const RED_FLAGS: readonly string[] = [
  // English
  'chest pain', 'chest tightness', 'faint', 'fainted', 'passed out',
  'blackout', "can't breathe", 'cannot breathe', 'short of breath',
  'shortness of breath', 'bleeding', 'severe headache', 'numbness',
  'heart attack', 'palpitation', 'hypo', 'sugar low', 'very low sugar',
  'suicid', 'kill myself',
  // Hinglish
  'seene mein dard', 'chhati mein dard', 'chakkar aa', 'behosh',
  'saans nahi', 'saans lene mein', 'khoon aa', 'sugar gir',
];

export const RED_FLAG_MESSAGE =
  "This sounds like it may need medical attention. I'm a fitness coach, " +
  "not a doctor, so I'm pausing coaching here. Please stop exercising and " +
  'contact a doctor now. In an emergency, call 112.';

export function containsRedFlag(text: string): boolean {
  const t = text.toLowerCase().replace(/’/g, "'");
  return RED_FLAGS.some((f) => t.includes(f));
}
