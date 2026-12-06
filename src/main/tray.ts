import { app, BrowserWindow, Tray, Menu, nativeImage, NativeImage } from 'electron';
import path from 'path';
import fs from 'fs';
import type { AutoLaunchMode, AutoLaunchSettings, WindowCloseAction } from '../shared/types';

export type { AutoLaunchMode, AutoLaunchSettings, WindowCloseAction };

export const AUTOSTART_TRAY_ARG = '--autostart-tray';

let currentCloseAction: WindowCloseAction = 'tray';
let currentAutoLaunchSettings: AutoLaunchSettings = { enabled: false, mode: 'tray' };
let isQuitting = false;
let appTray: Tray | null = null;

function getSettingsFilePath(): string {
  try {
    return path.join(app.getPath('userData'), 'app-settings.json');
  } catch {
    return path.join(process.cwd(), 'app-settings.json');
  }
}

function readAppSettingsFile(): Record<string, any> {
  try {
    const filePath = getSettingsFilePath();
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (err) {
    console.warn('[Tray] Failed to read app-settings.json:', err);
  }
  return {};
}

function writeAppSettingsFile(patch: Record<string, any>): void {
  try {
    const filePath = getSettingsFilePath();
    const data = { ...readAppSettingsFile(), ...patch };
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Tray] Failed to save app-settings.json:', err);
  }
}

export function loadCloseAction(): WindowCloseAction {
  const data = readAppSettingsFile();
  if (data.windowCloseAction === 'quit' || data.windowCloseAction === 'tray') {
    currentCloseAction = data.windowCloseAction;
  }
  return currentCloseAction;
}

export function setCloseAction(action: WindowCloseAction): void {
  currentCloseAction = action;
  writeAppSettingsFile({ windowCloseAction: action });
}

export function getCloseAction(): WindowCloseAction {
  return currentCloseAction;
}

export function resolveAutoLaunchExePath(): string {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

export function shouldStartMinimizedToTray(argv: string[] = process.argv): boolean {
  return argv.includes(AUTOSTART_TRAY_ARG) || argv.includes('--hidden');
}

export function applyAutoLaunchLoginSettings(settings: AutoLaunchSettings): void {
  if (!app || typeof app.setLoginItemSettings !== 'function') return;
  // Не регистрируем dev-процесс electron.exe в автозагрузке Windows
  if (!app.isPackaged) return;

  try {
    const exePath = resolveAutoLaunchExePath();
    if (settings.enabled) {
      const args = settings.mode === 'tray' ? [AUTOSTART_TRAY_ARG] : [];
      app.setLoginItemSettings({
        openAtLogin: true,
        path: exePath,
        args,
      });
    } else {
      app.setLoginItemSettings({
        openAtLogin: false,
        path: exePath,
        args: [],
      });
      app.setLoginItemSettings({ openAtLogin: false });
    }
  } catch (err) {
    console.warn('[AutoLaunch] Failed to apply login item settings:', err);
  }
}

export function loadAutoLaunchSettings(): AutoLaunchSettings {
  const data = readAppSettingsFile();
  const mode: AutoLaunchMode = data.autoLaunchMode === 'window' ? 'window' : 'tray';
  const enabled = Boolean(data.autoLaunchEnabled);
  currentAutoLaunchSettings = { enabled, mode };
  return { ...currentAutoLaunchSettings };
}

export function getAutoLaunchSettings(): AutoLaunchSettings {
  return { ...currentAutoLaunchSettings };
}

export function setAutoLaunchSettings(settings: AutoLaunchSettings): AutoLaunchSettings {
  const normalized: AutoLaunchSettings = {
    enabled: Boolean(settings.enabled),
    mode: settings.mode === 'window' ? 'window' : 'tray',
  };
  currentAutoLaunchSettings = normalized;
  writeAppSettingsFile({
    autoLaunchEnabled: normalized.enabled,
    autoLaunchMode: normalized.mode,
  });
  applyAutoLaunchLoginSettings(normalized);
  return { ...currentAutoLaunchSettings };
}

export function isAppQuitting(): boolean {
  return isQuitting;
}

export function setAppQuitting(val: boolean): void {
  isQuitting = val;
}

function resolveTrayIcon(): NativeImage {
  const possiblePaths = [
    path.join(__dirname, 'icon.ico'),
    path.join(__dirname, 'icon.png'),
    path.join(__dirname, '../../build/icon.ico'),
    path.join(__dirname, '../../build/GTD.ico'),
    path.join(__dirname, '../../build/icon.png'),
    path.join(process.resourcesPath, 'build/icon.ico'),
    path.join(process.resourcesPath, 'icon.ico'),
    path.join(process.resourcesPath, 'build/icon.png'),
    path.join(process.resourcesPath, 'icon.png'),
    path.join(app.getAppPath(), 'build/icon.ico'),
    path.join(app.getAppPath(), 'build/icon.png'),
  ];

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) {
        return img;
      }
    }
  }

  // Fallback: empty image or default
  return nativeImage.createEmpty();
}

export function createAppTray(mainWindow: BrowserWindow): Tray {
  if (appTray) {
    return appTray;
  }

  const icon = resolveTrayIcon();
  appTray = new Tray(icon);
  appTray.setToolTip('Arspective GTD');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Открыть Arspective GTD',
      click: () => {
        if (!mainWindow.isVisible()) {
          mainWindow.show();
        }
        if (mainWindow.isMinimized()) {
          mainWindow.restore();
        }
        mainWindow.focus();
      },
    },
    { type: 'separator' },
    {
      label: 'Выход',
      click: () => {
        setAppQuitting(true);
        app.quit();
      },
    },
  ]);

  appTray.setContextMenu(contextMenu);

  appTray.on('click', () => {
    if (mainWindow.isVisible()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
        mainWindow.focus();
      } else if (mainWindow.isFocused()) {
        mainWindow.hide();
      } else {
        mainWindow.focus();
      }
    } else {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
  });

  appTray.on('double-click', () => {
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
  });

  return appTray;
}

export function destroyAppTray(): void {
  if (appTray) {
    appTray.destroy();
    appTray = null;
  }
}
