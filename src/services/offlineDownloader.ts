import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { SubtitleTrack } from '../types/stream';

const { OfflineDownloadModule } = NativeModules;

export interface DownloadProgressEvent {
  id: string;
  status: 'downloading' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  bytesDownloaded: number;
  totalBytes: number;
  localPath?: string;
  localSubtitlesJson?: string;
  error?: string;
}

const emitter =
  Platform.OS === 'android' && OfflineDownloadModule
    ? new NativeEventEmitter(OfflineDownloadModule)
    : null;

export class OfflineDownloaderService {
  public static subscribe(cb: (ev: DownloadProgressEvent) => void): () => void {
    if (!emitter) return () => {};
    const sub = emitter.addListener('StreamXDownloadProgress', (ev: unknown) => {
      cb(ev as DownloadProgressEvent);
    });
    return () => sub.remove();
  }

  public static async startDownload(params: {
    id: string;
    url: string;
    isM3U8: boolean;
    headers?: Record<string, string>;
    subtitles?: SubtitleTrack[];
  }): Promise<{ id: string; localPath: string } | null> {
    if (Platform.OS !== 'android' || !OfflineDownloadModule?.startDownload) {
      return null;
    }
    return OfflineDownloadModule.startDownload(JSON.stringify(params));
  }

  public static async cancelDownload(id: string): Promise<void> {
    if (Platform.OS === 'android' && OfflineDownloadModule?.cancelDownload) {
      await OfflineDownloadModule.cancelDownload(id).catch(() => {});
    }
  }

  public static async deleteDownload(id: string): Promise<void> {
    if (Platform.OS === 'android' && OfflineDownloadModule?.deleteDownload) {
      await OfflineDownloadModule.deleteDownload(id).catch(() => {});
    }
  }

  public static async checkLocalExists(localPath: string): Promise<boolean> {
    if (Platform.OS !== 'android' || !OfflineDownloadModule?.checkLocalExists) {
      return false;
    }
    return OfflineDownloadModule.checkLocalExists(localPath).catch(() => false);
  }
}
