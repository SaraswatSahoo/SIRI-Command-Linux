export type ConfirmationAnswer = 'yes' | 'no' | 'other';

const YES =
  /^(yes|yeah|yep|yup|ya|yah|sure|ok|okay|alright|all right|go ahead|go for it|do it|please do|confirm(ed)?|affirmative|absolutely|of course|definitely|correct|right|proceed|carry on|sounds good|fine|y)\b/;
const NO = /^(no|nope|nah|don'?t|do not|cancel|stop|abort|never ?mind|nevermind|negative|wait|hold on|not now|leave it|forget it|n)\b/;

/**
 * Interprets a spoken reply to "Should I…?". Anything that isn't clearly yes or no
 * is 'other' and treated as "no" for the risky action (the words still go to the model).
 */
export function classifyConfirmation(text: string): ConfirmationAnswer {
  const t = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
    .replace(/^(hey |ok |okay )?(jarvis|siri)\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return 'other';
  const no = NO.test(t);
  // "no, go ahead" / "nah it's fine, proceed": a no-word followed by a go-ahead is ambiguous.
  const yes = YES.test(t) || (no && /\b(go ahead|proceed|yes|yeah|sure|it'?s fine)\b/.test(t));
  // "no, go ahead" / "yes, but wait" are contradictory: let the model sort it out.
  if (yes && no) return 'other';
  if (no) return 'no';
  if (yes) {
    // "yes ... but don't" style reversals.
    if (/\b(but|except|instead|don'?t|not)\b/.test(t) && t.split(' ').length > 4) return 'other';
    return 'yes';
  }
  return 'other';
}

/** Removes markdown and other things that sound wrong when read aloud. */
export function toSpeakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1$2')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** "Hey Jarvis, open firefox" -> "open firefox". */
export function stripWakeWord(text: string, assistantName: string): string {
  const name = assistantName.toLowerCase().replace(/[^a-z0-9 ]/g, '');
  const re = new RegExp(`^\\s*(hey|hi|ok|okay|yo)?\\s*,?\\s*${name}\\s*[,.!:]?\\s*`, 'i');
  const stripped = text.replace(re, '').trim();
  return stripped || text.trim();
}

/**
 * The spoken approval question: short, without the raw command, file paths or details
 * (those stay in the dashboard's confirmation card).
 */
export function spokenConfirmation(descriptions: string[]): string {
  const short = descriptions.map((d) =>
    d
      .replace(/:\s[\s\S]*$/, '')
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/(?:~|\/)[^\s"]*\/([^\s/"]+)/g, '$1')
      .trim(),
  );
  const unique = [...new Set(short)];
  const list = unique.length <= 1 ? (unique[0] ?? 'do that') : `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`;
  return `Should I ${list}?`;
}
