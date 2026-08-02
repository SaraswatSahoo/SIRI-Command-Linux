export interface WorkflowStep {
  action: string;
  params: Record<string, unknown>;
  delay?: number;
}

export interface Workflow {
  id: string;
  name: string;
  steps: WorkflowStep[];
}

export const PRESET_WORKFLOWS: Workflow[] = [
  {
    id: 'coding_mode',
    name: 'Coding Mode',
    steps: [
      { action: 'linux_launch_app', params: { app: 'code' }, delay: 2000 },
      { action: 'linux_launch_app', params: { app: 'gnome-terminal' }, delay: 1000 },
      { action: 'browser_navigate', params: { url: 'https://github.com' } }
    ]
  },
  {
    id: 'morning_routine',
    name: 'Morning Routine',
    steps: [
      { action: 'browser_navigate', params: { url: 'https://calendar.google.com' }, delay: 1000 },
      { action: 'media_play', params: {} }
    ]
  }
];
