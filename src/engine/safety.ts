/**
 * Red-flag detection on the phone. When a user mentions any of these, the
 * coach stops coaching and points them to a doctor or 112, instantly and even
 * offline. The server runs the same check before every reply.
 */

const RED_FLAGS = [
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

export function containsRedFlag(text: string): boolean {
  const t = text.toLowerCase().replace(/’/g, "'");
  return RED_FLAGS.some((f) => t.includes(f));
}

export const RED_FLAG_MESSAGE =
  "This sounds like it may need medical attention. I'm a fitness coach, " +
  "not a doctor, so I'm pausing coaching here. Please stop exercising and " +
  'contact a doctor now. In an emergency, call 112.';

export const WELLNESS_DISCLAIMER =
  'Lucia gives general fitness and nutrition guidance only. It is not ' +
  'a medical device and does not diagnose, treat or prescribe. Talk to a ' +
  'doctor before starting if you have a medical condition.';
