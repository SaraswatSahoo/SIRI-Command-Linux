/**
 * Keyword rules for common commands. Used when Claude is unreachable (no internet,
 * no API credit) so the basics keep working. Only safe actions live here.
 */
export interface QuickMatch {
  tool: string;
  input: Record<string, unknown>;
}

export type QuickResult = { kind: 'tool'; calls: QuickMatch[] } | { kind: 'reply'; text: string } | null;

const NUM_WORDS: Record<string, number> = {
  zero: 0, ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, max: 100, maximum: 100, full: 100, half: 50,
};

function num(s: string | undefined): number | undefined {
  if (!s) return undefined;
  if (/^\d+$/.test(s)) return Number(s);
  return NUM_WORDS[s];
}

const NUM = '(\\d{1,3}|zero|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|max|maximum|full|half)';

export function matchQuick(raw: string, now = new Date()): QuickResult {
  const t = raw
    .toLowerCase()
    .replace(/[?!,]+/g, ' ')
    .replace(/\.(\s|$)/g, ' ')
    .replace(/\b(please|can you|could you|would you|hey|jarvis|for me|now|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return null;
  const tool = (name: string, input: Record<string, unknown> = {}): QuickResult => ({ kind: 'tool', calls: [{ tool: name, input }] });
  let m: RegExpMatchArray | null;

  // Volume
  if ((m = t.match(new RegExp(`\\b(?:set )?(?:volume|sound)(?: level)? (?:to |at )?${NUM}\\s*(?:%|percent)?\\b`)))) {
    const level = num(m[1]);
    if (level !== undefined && level <= 100) return tool('set_volume', { level });
  }
  if (/\b(unmute)\b/.test(t)) return tool('set_mute', { device: 'speakers', state: 'unmute' });
  if (/\bmute\b/.test(t) && !/\bmic(rophone)?\b/.test(t)) return tool('set_mute', { device: 'speakers', state: 'mute' });
  if (/\b(volume up|louder|turn (it )?up|increase (the )?volume|raise (the )?volume)\b/.test(t)) return tool('set_volume', { change: 10 });
  if (/\b(volume down|quieter|softer|turn (it )?down|decrease (the )?volume|lower (the )?volume)\b/.test(t)) return tool('set_volume', { change: -10 });

  // Brightness
  if ((m = t.match(new RegExp(`\\bbrightness (?:to |at )?${NUM}\\s*(?:%|percent)?\\b`)))) {
    const level = num(m[1]);
    if (level !== undefined && level >= 1 && level <= 100) return tool('set_brightness', { level });
  }
  if (/\b(brighter|brightness up|increase (the )?brightness)\b/.test(t)) return tool('set_brightness', { change: 15 });
  if (/\b(dimmer|dim (the )?screen|brightness down|decrease (the )?brightness|too bright)\b/.test(t)) return tool('set_brightness', { change: -15 });

  // Media
  if (/^(next|skip)( song| track| this)?$/.test(t) || /\b(next|skip) (song|track)\b/.test(t)) return tool('media_control', { action: 'next' });
  if (/\b(previous|last) (song|track)\b/.test(t) || /^previous$/.test(t)) return tool('media_control', { action: 'previous' });
  if (/^(pause|stop)( music| song| playback| video| it)?$/.test(t) || /\bpause (music|song|playback|video)\b/.test(t)) return tool('media_control', { action: 'pause' });
  if (/^(resume|play|continue)( music| playback| song)?$/.test(t)) return tool('media_control', { action: 'play' });
  if ((m = t.match(/^play (.+?)(?: on youtube)?$/))) return tool('play_on_youtube', { query: m[1]!.trim() });

  // Screen / power (lock only; everything else needs Claude + confirmation)
  if (/\block (my |this )?(screen|computer|laptop|pc)\b/.test(t) || t === 'lock') return tool('power_action', { action: 'lock' });
  if (/\b(take a |take )?screenshot\b/.test(t)) return tool('take_screenshot', { target: 'screen' });
  if ((m = t.match(/\b(?:go to |switch to )?workspace (\d{1,2})\b/))) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 10) return tool('switch_workspace', { workspace: n });
  }
  if (/\b(do not disturb|dnd|focus mode) (on|enable)/.test(t) || /\bturn on (do not disturb|dnd)\b/.test(t)) return tool('do_not_disturb', { enabled: true });
  if (/\b(do not disturb|dnd) (off|disable)/.test(t) || /\bturn off (do not disturb|dnd)\b/.test(t)) return tool('do_not_disturb', { enabled: false });
  if (/\bnight (light|mode) (on|enable)\b|\bturn on night (light|mode)\b/.test(t)) return tool('night_light', { enabled: true });
  if (/\bnight (light|mode) (off|disable)\b|\bturn off night (light|mode)\b/.test(t)) return tool('night_light', { enabled: false });

  // Info
  if (/\b(battery|system status|how much charge)\b/.test(t)) return tool('get_system_status');
  if (/\bwhat('?s| is)? (time|the time)\b|^time$/.test(t)) {
    return { kind: 'reply', text: `It's ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` };
  }
  if (/\bwhat('?s| is)? (today'?s )?date\b|\bwhat day is it\b/.test(t)) {
    return { kind: 'reply', text: `It's ${now.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' })}.` };
  }

  // Search / open
  if ((m = t.match(/^(?:google|search(?: google)?(?: for)?) (.+)$/))) return tool('search_in_browser', { query: m[1]!.trim(), site: 'google' });
  if ((m = t.match(/^(?:open|launch|start) (.+)$/))) {
    const target = m[1]!.replace(/\b(app|application|my|on (the )?(laptop|computer|pc))\b/g, '').trim();
    if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(target)) return tool('open_url', { url: target });
    if (target) return tool('launch_app', { name: target });
  }
  return null;
}
