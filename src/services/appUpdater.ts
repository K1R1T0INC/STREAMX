import { useEffect, useState } from 'react';
import { AppState, DeviceEventEmitter, NativeModules, Platform } from 'react-native';

export const GITHUB_REPO_SLUG = 'K1R1T0INC/STREAMX';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO_SLUG}`;

export interface InstalledAppInfo {
  packageName: string;
  versionName: string;
  versionCode: number;
  deviceAbi: string;
  canInstallPackages: boolean;
  repoUrl: string;
}

export interface GitHubUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  releaseName: string;
  releaseNotes: string;
  publishedAt: string;
  htmlUrl: string;
  prerelease: boolean;
  hasUpdate: boolean;
  assetName: string;
  assetSizeBytes: number;
  downloadUrl: string;
  deviceAbi: string;
  downloadedFilePath: string;
}

export interface AppUpdateProgressEvent {
  status: 'downloading' | 'ready' | 'cancelled' | 'error';
  bytesRead: number;
  totalBytes: number;
  progress: number;
  fileName: string;
  filePath: string;
  error: string;
}

interface NativeAppUpdateModule {
  getInstalledAppInfo(): Promise<InstalledAppInfo>;
  checkGitHubUpdate(ownerRepo?: string | null): Promise<GitHubUpdateInfo>;
  downloadApkUpdate(
    downloadUrl: string,
    fileName: string,
    expectedSizeBytes: number
  ): Promise<{ filePath: string; fileName: string; sizeBytes: number }>;
  cancelApkDownload(): Promise<boolean>;
  canInstallPackages(): Promise<boolean>;
  openInstallPermissionSettings(): Promise<boolean>;
  installApk(filePath: string): Promise<boolean>;
  clearCachedUpdates(): Promise<boolean>;
}

const nativeUpdater = (NativeModules as Record<string, NativeAppUpdateModule | undefined>)
  .AppUpdateModule;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export async function getInstalledAppInfo(): Promise<InstalledAppInfo> {
  if (Platform.OS === 'android' && nativeUpdater?.getInstalledAppInfo) {
    return nativeUpdater.getInstalledAppInfo();
  }
  return {
    packageName: 'com.k1r1t0.streamx',
    versionName: '1.0.1',
    versionCode: 2,
    deviceAbi: 'arm64-v8a',
    canInstallPackages: true,
    repoUrl: GITHUB_REPO_URL,
  };
}

export interface AppUpdaterState {
  appInfo: InstalledAppInfo | null;
  updateInfo: GitHubUpdateInfo | null;
  checking: boolean;
  downloading: boolean;
  progress: number;
  bytesRead: number;
  totalBytes: number;
  downloadedFilePath: string;
  canInstall: boolean;
  waitingPermissionForPath: string;
  error: string;
  lastCheckedAt: number;
}

let state: AppUpdaterState = {
  appInfo: null,
  updateInfo: null,
  checking: false,
  downloading: false,
  progress: 0,
  bytesRead: 0,
  totalBytes: 0,
  downloadedFilePath: '',
  canInstall: true,
  waitingPermissionForPath: '',
  error: '',
  lastCheckedAt: 0,
};

let initialized = false;
let startupChecked = false;
const listeners = new Set<(next: AppUpdaterState) => void>();

function setUpdaterState(patch: Partial<AppUpdaterState>) {
  state = { ...state, ...patch };
  listeners.forEach((cb) => cb(state));
}

function ensureUpdaterListeners() {
  if (initialized) return;
  initialized = true;

  if (Platform.OS === 'android') {
    DeviceEventEmitter.addListener(
      'StreamXAppUpdateProgress',
      (ev: AppUpdateProgressEvent) => {
        if (ev.status === 'downloading') {
          setUpdaterState({
            downloading: true,
            progress: ev.progress,
            bytesRead: ev.bytesRead,
            totalBytes: ev.totalBytes,
            error: '',
          });
        } else if (ev.status === 'ready') {
          setUpdaterState({
            downloading: false,
            progress: 1,
            bytesRead: ev.bytesRead,
            totalBytes: ev.totalBytes,
            downloadedFilePath: ev.filePath,
            error: '',
          });
        } else if (ev.status === 'cancelled') {
          setUpdaterState({
            downloading: false,
            progress: 0,
            bytesRead: 0,
            error: '',
          });
        } else if (ev.status === 'error') {
          setUpdaterState({
            downloading: false,
            error: ev.error || 'Update download failed',
          });
        }
      }
    );

    AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active' && nativeUpdater?.canInstallPackages) {
        nativeUpdater
          .canInstallPackages()
          .then((allowed) => {
            const pendingPath = state.waitingPermissionForPath;
            setUpdaterState({
              canInstall: allowed,
              waitingPermissionForPath: allowed ? '' : pendingPath,
            });
            if (allowed && pendingPath && nativeUpdater?.installApk) {
              nativeUpdater.installApk(pendingPath).catch((err) => {
                setUpdaterState({
                  error: err instanceof Error ? err.message : 'Unable to start installer',
                });
              });
            }
          })
          .catch(() => {});
      }
    });
  }
}

export async function refreshInstalledAppInfo(): Promise<InstalledAppInfo> {
  ensureUpdaterListeners();
  const info = await getInstalledAppInfo();
  setUpdaterState({
    appInfo: info,
    canInstall: info.canInstallPackages,
  });
  return info;
}

export async function checkForGitHubUpdate(
  repoSlug: string = GITHUB_REPO_SLUG
): Promise<GitHubUpdateInfo | null> {
  ensureUpdaterListeners();
  if (Platform.OS !== 'android' || !nativeUpdater?.checkGitHubUpdate) {
    setUpdaterState({ error: 'In-app updater is only available on Android' });
    return null;
  }
  setUpdaterState({ checking: true, error: '' });
  try {
    const [appInfo, updateInfo] = await Promise.all([
      getInstalledAppInfo(),
      nativeUpdater.checkGitHubUpdate(repoSlug),
    ]);
    setUpdaterState({
      appInfo,
      updateInfo,
      canInstall: appInfo.canInstallPackages,
      downloadedFilePath: updateInfo.downloadedFilePath || '',
      checking: false,
      lastCheckedAt: Date.now(),
      error: '',
    });
    return updateInfo;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to check GitHub releases';
    setUpdaterState({ checking: false, error: msg });
    return null;
  }
}

export async function installApkWithPermissionCheck(filePath: string): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeUpdater?.installApk) return false;
  const allowed = nativeUpdater.canInstallPackages
    ? await nativeUpdater.canInstallPackages()
    : true;
  setUpdaterState({ canInstall: allowed });
  if (!allowed) {
    setUpdaterState({
      waitingPermissionForPath: filePath,
      error: "Enable 'Install unknown apps' for StreamX to complete installation.",
    });
    if (nativeUpdater.openInstallPermissionSettings) {
      await nativeUpdater.openInstallPermissionSettings();
    }
    return false;
  }
  try {
    setUpdaterState({ waitingPermissionForPath: '', error: '' });
    return await nativeUpdater.installApk(filePath);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to launch APK installer';
    setUpdaterState({ error: msg });
    return false;
  }
}

export async function downloadAndInstallUpdate(): Promise<void> {
  ensureUpdaterListeners();
  if (state.downloading) return;

  let info = state.updateInfo;
  if (!info) {
    info = await checkForGitHubUpdate();
  }
  if (!info || !info.downloadUrl) {
    setUpdaterState({
      error: 'No release APK asset found on GitHub yet. Try checking again shortly.',
    });
    return;
  }

  if (state.downloadedFilePath) {
    await installApkWithPermissionCheck(state.downloadedFilePath);
    return;
  }

  if (Platform.OS !== 'android' || !nativeUpdater?.downloadApkUpdate) {
    setUpdaterState({ error: 'APK downloader requires Android' });
    return;
  }

  setUpdaterState({
    downloading: true,
    progress: 0,
    bytesRead: 0,
    totalBytes: info.assetSizeBytes || 0,
    error: '',
  });

  try {
    const res = await nativeUpdater.downloadApkUpdate(
      info.downloadUrl,
      info.assetName || `StreamX-${info.tagName}.apk`,
      info.assetSizeBytes || 0
    );
    setUpdaterState({
      downloading: false,
      progress: 1,
      bytesRead: res.sizeBytes,
      totalBytes: res.sizeBytes,
      downloadedFilePath: res.filePath,
      error: '',
    });
    await installApkWithPermissionCheck(res.filePath);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Update download failed';
    if (!/cancelled/i.test(msg)) {
      setUpdaterState({ downloading: false, error: msg });
    } else {
      setUpdaterState({ downloading: false, error: '' });
    }
  }
}

export async function cancelAppUpdateDownload(): Promise<void> {
  if (Platform.OS === 'android' && nativeUpdater?.cancelApkDownload) {
    await nativeUpdater.cancelApkDownload();
  }
  setUpdaterState({ downloading: false, progress: 0, bytesRead: 0 });
}

export async function openInstallPermissionPrompt(): Promise<void> {
  if (Platform.OS === 'android' && nativeUpdater?.openInstallPermissionSettings) {
    await nativeUpdater.openInstallPermissionSettings();
  }
}

export function useAppUpdater(autoCheckOnMount: boolean = false): AppUpdaterState {
  const [snap, setSnap] = useState<AppUpdaterState>(() => state);

  useEffect(() => {
    ensureUpdaterListeners();
    listeners.add(setSnap);
    setSnap(state);

    if (!state.appInfo) {
      refreshInstalledAppInfo().catch(() => {});
    }
    if (autoCheckOnMount && !startupChecked) {
      startupChecked = true;
      checkForGitHubUpdate().catch(() => {});
    }

    return () => {
      listeners.delete(setSnap);
    };
  }, [autoCheckOnMount]);

  return snap;
}
