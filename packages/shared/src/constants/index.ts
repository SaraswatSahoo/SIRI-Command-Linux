// ============================================
// Shared Constants
// ============================================

export const APP_NAME = 'SIRI Command';
export const APP_VERSION = '1.0.0';

export const DEFAULT_SERVER_PORT = 3000;
export const DEFAULT_DASHBOARD_PORT = 5173;
export const DEFAULT_BROWSER_DEBUG_PORT = 9222;

export const SUPPORTED_BROWSERS = ['google-chrome', 'google-chrome-stable', 'brave-browser', 'brave'] as const;

export const SUPPORTED_TERMINALS = [
  'kitty',
  'alacritty',
  'foot',
  'wezterm',
  'gnome-terminal',
  'konsole',
  'xfce4-terminal',
  'xterm',
] as const;

export const SUPPORTED_DESKTOP_ENVIRONMENTS = [
  'hyprland',
  'gnome',
  'kde',
  'sway',
  'i3',
  'xfce',
  'cinnamon',
] as const;

export const AUR_HELPERS = ['yay', 'paru'] as const;

export const POPULAR_SITES: Record<string, string> = {
  youtube: 'https://www.youtube.com',
  google: 'https://www.google.com',
  github: 'https://github.com',
  chatgpt: 'https://chat.openai.com',
  gmail: 'https://mail.google.com',
  linkedin: 'https://www.linkedin.com',
  reddit: 'https://www.reddit.com',
  stackoverflow: 'https://stackoverflow.com',
  leetcode: 'https://leetcode.com',
  geeksforgeeks: 'https://www.geeksforgeeks.org',
  hackerrank: 'https://www.hackerrank.com',
  codeforces: 'https://codeforces.com',
  codechef: 'https://www.codechef.com',
  vercel: 'https://vercel.com',
  railway: 'https://railway.app',
  netlify: 'https://app.netlify.com',
  render: 'https://dashboard.render.com',
  supabase: 'https://supabase.com',
  firebase: 'https://console.firebase.google.com',
  aws: 'https://console.aws.amazon.com',
  gcp: 'https://console.cloud.google.com',
  dockerhub: 'https://hub.docker.com',
  jira: 'https://www.atlassian.com/software/jira',
  notion: 'https://www.notion.so',
  linear: 'https://linear.app',
  spotify: 'https://open.spotify.com',
  twitter: 'https://x.com',
};

export const PROJECT_TEMPLATES: Record<string, { command: string; description: string }> = {
  react: { command: 'npx -y create-vite@latest . -- --template react-ts', description: 'React + TypeScript (Vite)' },
  nextjs: { command: 'npx -y create-next-app@latest . --typescript --tailwind --app --src-dir --use-pnpm', description: 'Next.js + TypeScript' },
  vite: { command: 'npx -y create-vite@latest . -- --template vanilla-ts', description: 'Vanilla TypeScript (Vite)' },
  express: { command: 'npx -y express-generator . --no-view', description: 'Express.js' },
  nestjs: { command: 'npx -y @nestjs/cli new . --strict --skip-git --package-manager pnpm', description: 'NestJS + TypeScript' },
  python: { command: 'python -m venv .venv && source .venv/bin/activate', description: 'Python virtual environment' },
  rust: { command: 'cargo init .', description: 'Rust project' },
  go: { command: 'go mod init', description: 'Go module' },
  flutter: { command: 'flutter create .', description: 'Flutter project' },
  'react-native': { command: 'npx -y react-native@latest init', description: 'React Native' },
  electron: { command: 'npx -y create-electron-app@latest .', description: 'Electron app' },
  tauri: { command: 'npx -y create-tauri-app@latest', description: 'Tauri app' },
};
