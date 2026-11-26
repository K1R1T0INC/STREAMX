import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, R, S } from '../theme/tokens';
import { Glass, NeuIcon, T } from '../theme/ui';
import { useAppStore } from '../state/store';
import {
  cancelAppUpdateDownload,
  checkForGitHubUpdate,
  downloadAndInstallUpdate,
  formatBytes,
  GITHUB_REPO_URL,
  openInstallPermissionPrompt,
  useAppUpdater,
} from '../services/appUpdater';

interface SettingsScreenProps {
  onBack: () => void;
}

export function SettingsScreen({ onBack }: SettingsScreenProps) {
  const insets = useSafeAreaInsets();
  const { preferredAnimeAudio, setPreferredAnimeAudio } = useAppStore();
  const updater = useAppUpdater(false);

  useEffect(() => {
    if (!updater.updateInfo && !updater.checking) {
      checkForGitHubUpdate().catch(() => {});
    }
  }, [updater.updateInfo, updater.checking]);

  const installedVersion = updater.appInfo?.versionName || '1.0.1';
  const abi = updater.appInfo?.deviceAbi || updater.updateInfo?.deviceAbi || 'arm64-v8a';
  const latestTag = updater.updateInfo?.tagName || `v${installedVersion}`;
  const hasUpdate = Boolean(updater.updateInfo?.hasUpdate);
  const hasDownloadAsset = Boolean(updater.updateInfo?.downloadUrl);
  const hasCachedApk = Boolean(updater.downloadedFilePath);
  const pct = Math.min(100, Math.max(0, Math.round((updater.progress || 0) * 100)));

  const statusHeadline = updater.checking
    ? 'Checking GitHub releases…'
    : hasUpdate
    ? `Update available · ${latestTag}`
    : updater.updateInfo
    ? `Up to date · v${installedVersion}`
    : `Installed · v${installedVersion}`;

  const primaryActionLabel = updater.downloading
    ? `Downloading ${pct}%`
    : hasCachedApk
    ? hasUpdate
      ? `Install ${latestTag}`
      : `Reinstall ${latestTag}`
    : hasUpdate
    ? `Download & Install ${latestTag}`
    : `Download Latest APK (${latestTag})`;

  return (
    <View style={[styles.container, { paddingTop: insets.top + S.s }]}>
      {/* Top Header */}
      <View style={styles.header}>
        <Pressable onPress={onBack} style={styles.backButton}>
          <View style={styles.backGlass}>
            <NeuIcon name="chevron-back" size={22} color={C.accent} />
          </View>
        </Pressable>
        <T size={20} w="bold">
          Settings
        </T>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Brand Banner */}
        <View style={styles.brandBanner}>
          <Image
            source={require('../../assets/logo.png')}
            style={styles.brandLogo}
            resizeMode="contain"
          />
          <T size={12} color={C.textMuted} style={{ marginTop: 6 }}>
            StreamX • v{installedVersion} ({abi})
          </T>
        </View>

        {/* App Updates via GitHub Releases */}
        <View style={styles.section}>
          <T size={16} w="bold" style={styles.sectionTitle}>
            App Updates
          </T>
          <Glass radius={R.m} style={styles.card}>
            <View style={styles.updateHeaderRow}>
              <View style={styles.updateIconWrap}>
                <NeuIcon
                  name={hasUpdate ? 'arrow-up-circle-outline' : 'cloud-download-outline'}
                  size={20}
                  color={C.accent}
                  accentGlow={hasUpdate}
                />
              </View>
              <View style={{ flex: 1 }}>
                <T size={14} w="bold">
                  {statusHeadline}
                </T>
                <T size={12} color={C.textMuted} numberOfLines={1}>
                  GitHub Releases • {updater.updateInfo?.assetName || 'K1R1T0INC/STREAMX'}
                  {updater.updateInfo?.assetSizeBytes
                    ? ` • ${formatBytes(updater.updateInfo.assetSizeBytes)}`
                    : ''}
                </T>
              </View>
              {updater.checking && <ActivityIndicator size="small" color={C.accent} />}
            </View>

            {Boolean(updater.updateInfo?.releaseNotes?.trim()) && (
              <View style={styles.notesBox}>
                <T size={12} color={C.textSecondary} numberOfLines={4}>
                  {updater.updateInfo?.releaseNotes?.trim()}
                </T>
              </View>
            )}

            {updater.downloading && (
              <View style={styles.progressSection}>
                <View style={styles.progressHeaderRow}>
                  <T size={12} color={C.textSecondary}>
                    {updater.totalBytes > 0
                      ? `${formatBytes(updater.bytesRead)} / ${formatBytes(updater.totalBytes)}`
                      : `${formatBytes(updater.bytesRead)} downloaded`}
                  </T>
                  <T size={12} w="bold" color={C.accent}>
                    {pct}%
                  </T>
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${Math.max(4, pct)}%` }]} />
                </View>
              </View>
            )}

            {!updater.canInstall && (
              <Pressable onPress={openInstallPermissionPrompt} style={styles.permissionBanner}>
                <NeuIcon name="shield-checkmark-outline" size={16} color={C.accent} />
                <T size={12} color={C.textSecondary} style={{ flex: 1 }}>
                  Allow &apos;Install unknown apps&apos; for StreamX to install APKs directly
                </T>
                <T size={12} w="bold" color={C.accent}>
                  Allow
                </T>
              </Pressable>
            )}

            {Boolean(updater.error) && (
              <T size={12} color={C.textSecondary} style={styles.errorText}>
                {updater.error}
              </T>
            )}

            <View style={styles.updateActionsRow}>
              <Pressable
                onPress={() => {
                  if (updater.downloading) {
                    cancelAppUpdateDownload().catch(() => {});
                  } else {
                    downloadAndInstallUpdate().catch(() => {});
                  }
                }}
                disabled={!updater.downloading && !hasDownloadAsset && Boolean(updater.updateInfo)}
                style={[
                  styles.choiceChip,
                  (hasUpdate || hasCachedApk || updater.downloading) && styles.activeChoiceChip,
                  !updater.downloading && !hasDownloadAsset && Boolean(updater.updateInfo) && { opacity: 0.5 },
                ]}
              >
                <View style={styles.actionInner}>
                  <NeuIcon
                    name={
                      updater.downloading
                        ? 'close-circle-outline'
                        : hasCachedApk
                        ? 'checkmark-circle-outline'
                        : 'download-outline'
                    }
                    size={16}
                    color={C.accent}
                  />
                  <T size={12} w="bold" numberOfLines={1}>
                    {updater.downloading ? 'Cancel Download' : primaryActionLabel}
                  </T>
                </View>
              </Pressable>

              <Pressable
                onPress={() => checkForGitHubUpdate().catch(() => {})}
                disabled={updater.checking || updater.downloading}
                style={[styles.secondaryBtn, (updater.checking || updater.downloading) && { opacity: 0.55 }]}
              >
                <NeuIcon name="refresh-outline" size={16} color={C.accent} />
              </Pressable>
            </View>

            <Pressable
              onPress={() =>
                Linking.openURL(updater.updateInfo?.htmlUrl || `${GITHUB_REPO_URL}/releases`).catch(
                  () => {}
                )
              }
              style={styles.repoLinkRow}
            >
              <NeuIcon name="logo-github" size={14} color={C.textMuted} />
              <T size={11} color={C.textMuted}>
                View release files on github.com/K1R1T0INC/STREAMX
              </T>
              <NeuIcon name="open-outline" size={12} color={C.textMuted} />
            </Pressable>
          </Glass>
        </View>

        {/* Playback Preferences */}
        <View style={styles.section}>
          <T size={16} w="bold" style={styles.sectionTitle}>
            Playback Preferences
          </T>
          <Glass radius={R.m} style={styles.card}>
            <T size={14} w="bold" style={{ marginBottom: 4 }}>
              Default Anime Audio Track
            </T>
            <T size={12} color={C.textMuted} style={{ marginBottom: 12 }}>
              Choose your preferred default audio track when starting anime episodes.
            </T>
            <View style={styles.audioChoiceRow}>
              <Pressable
                onPress={() => setPreferredAnimeAudio('sub')}
                style={[
                  styles.choiceChip,
                  preferredAnimeAudio === 'sub' && styles.activeChoiceChip,
                ]}
              >
                <T
                  size={13}
                  w="bold"
                  color={preferredAnimeAudio === 'sub' ? C.text : C.textSecondary}
                >
                  Sub (Japanese)
                </T>
              </Pressable>
              <Pressable
                onPress={() => setPreferredAnimeAudio('dub')}
                style={[
                  styles.choiceChip,
                  preferredAnimeAudio === 'dub' && styles.activeChoiceChip,
                ]}
              >
                <T
                  size={13}
                  w="bold"
                  color={preferredAnimeAudio === 'dub' ? C.text : C.textSecondary}
                >
                  Dub (English)
                </T>
              </Pressable>
            </View>
          </Glass>
        </View>

        {/* Player Controls & Gestures Guide */}
        <View style={styles.section}>
          <T size={16} w="bold" style={styles.sectionTitle}>
            Player Gesture Controls
          </T>
          <Glass radius={R.m} style={styles.card}>
            <View style={styles.gestureRow}>
              <NeuIcon name="sunny-outline" size={19} color={C.accent} />
              <T size={13} color={C.textSecondary} style={{ flex: 1 }}>
                Swipe vertically on left side for screen brightness
              </T>
            </View>
            <View style={styles.divider} />
            <View style={styles.gestureRow}>
              <NeuIcon name="volume-high-outline" size={19} color={C.accent} />
              <T size={13} color={C.textSecondary} style={{ flex: 1 }}>
                Swipe vertically on right side for volume (0–200% boost)
              </T>
            </View>
            <View style={styles.divider} />
            <View style={styles.gestureRow}>
              <NeuIcon name="swap-horizontal-outline" size={19} color={C.accent} />
              <T size={13} color={C.textSecondary} style={{ flex: 1 }}>
                Swipe horizontally or double-tap edges to seek forward/back
              </T>
            </View>
            <View style={styles.divider} />
            <View style={styles.gestureRow}>
              <NeuIcon name="expand-outline" size={19} color={C.accent} />
              <T size={13} color={C.textSecondary} style={{ flex: 1 }}>
                Pinch to zoom/pan or long-press anywhere for 2.0x speed play
              </T>
            </View>
          </Glass>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.l,
    marginBottom: S.m,
  },
  backButton: {
    width: 38,
    height: 38,
  },
  backGlass: {
    width: 38,
    height: 38,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: S.l,
    paddingBottom: 60,
  },
  brandBanner: {
    alignItems: 'center',
    marginVertical: 14,
    paddingVertical: 10,
  },
  brandLogo: {
    width: 140,
    height: 120,
  },
  section: {
    marginBottom: S.l,
  },
  sectionTitle: {
    marginBottom: 8,
  },
  card: {
    padding: 16,
    borderRadius: R.m,
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginVertical: 12,
  },
  updateHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  updateIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(18, 20, 28, 0.90)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.24)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.85)',
  },
  notesBox: {
    padding: 10,
    borderRadius: R.s,
    marginBottom: 12,
    backgroundColor: 'rgba(10, 12, 18, 0.85)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.14)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.82)',
  },
  progressSection: {
    marginBottom: 12,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: 'rgba(244, 247, 255, 0.92)',
  },
  permissionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: R.s,
    marginBottom: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  errorText: {
    marginBottom: 10,
  },
  updateActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actionInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
  },
  secondaryBtn: {
    width: 42,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: R.pill,
    backgroundColor: 'rgba(12, 14, 20, 0.88)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.24)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.82)',
  },
  repoLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  audioChoiceRow: {
    flexDirection: 'row',
    gap: 10,
  },
  choiceChip: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: R.pill,
    backgroundColor: 'rgba(12, 14, 20, 0.88)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.24)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.82)',
  },
  activeChoiceChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderTopColor: 'rgba(255, 255, 255, 0.48)',
  },
  gestureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
