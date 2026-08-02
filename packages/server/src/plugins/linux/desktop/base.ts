export abstract class DesktopBackend {
  abstract launchApp(app: string): Promise<void>;
  abstract closeApp(app: string): Promise<void>;
  abstract listWindows(): Promise<any[]>;
  abstract focusWindow(title: string): Promise<void>;
  abstract switchWorkspace(n: number): Promise<void>;
  abstract moveToWorkspace(n: number): Promise<void>;
  abstract toggleFullscreen(): Promise<void>;
}
