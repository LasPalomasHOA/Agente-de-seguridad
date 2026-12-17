import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Modal,
  Animated,
  Platform,
  RefreshControl,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useMobile } from '../context/MobileContext';
import { ThemedText } from '@/components/themed-text';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ReporteInfraccion } from '../types/reporte';
import { Evidencia } from '../types/evidencia';
import { getLocalDateStr } from '../services/apiService';
import { SocialSyncPill } from '@/components/social-sync-pill';
import { useSocialRefresh } from '../hooks/use-social-refresh';
import {
  filterOfficerReports,
  getOfficerReportCounts,
  getReportStatusMeta,
  loadReportEvidenciaPhotos,
} from '../utils/reportHelpers';

const RESORT_SLIDES = [
  require('@/assets/images/resort-1.jpg'),
  require('@/assets/images/resort-2.jpg'),
  require('@/assets/images/resort-3.jpg'),
];

// Isolated memoized clock to prevent re-rendering the entire dashboard 60 times/min
const LiveClock = React.memo(function LiveClock({ compact }: { compact?: boolean }) {
  const [currentTime, setCurrentTime] = useState(() => {
    const now = new Date();
    return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
  });

  useEffect(() => {
    const clockTimer = setInterval(() => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }));
    }, 1000);
    return () => clearInterval(clockTimer);
  }, []);

  return (
    <View style={[styles.liveClockBadge, compact && styles.liveClockBadgeCompact]}>
      <View style={styles.liveGreenDot} />
      <ThemedText style={[styles.liveClockText, compact && { fontSize: 10.5 }]} numberOfLines={1}>
        {compact ? currentTime : `${currentTime} • En Servicio`}
      </ThemedText>
    </View>
  );
});

export default function HomeDashboard() {
  const {
    agenteActual,
    reportes,
    refrescarReportesOptimizado,
    isOnline,
    snapshotMeta,
    isUpdatingSnapshot,
    descargarSnapshotOffline,
  } = useMobile();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isCompact = width < 390;
  const [snapshotStatusMsg, setSnapshotStatusMsg] = useState<string | null>(null);

  const { refreshing, syncState, syncMessage, handleRefresh } = useSocialRefresh({
    onRefreshAction: refrescarReportesOptimizado,
  });

  // Search corbatín
  const [manualCode, setManualCode] = useState('');
  const [showManualInput, setShowManualInput] = useState(false);

  // Background animated crossfade
  const [bgIndex, setBgIndex] = useState(0);
  const [fadeAnim] = useState(() => new Animated.Value(1));

  // Selected Report Modal
  const [selectedReport, setSelectedReport] = useState<ReporteInfraccion | null>(null);
  const [zoomPhoto, setZoomPhoto] = useState<string | null>(null);
  const [loadingPhotos, setLoadingPhotos] = useState(false);

  const handleOpenReportModal = async (rep: ReporteInfraccion) => {
    setSelectedReport(rep);
    if (rep.evidencias?.some((ev) => !ev.fotoUrl)) {
      setLoadingPhotos(true);
      try {
        const updated = await loadReportEvidenciaPhotos(rep);
        setSelectedReport((prev) => (prev ? { ...prev, evidencias: updated.evidencias } : null));
      } finally {
        setLoadingPhotos(false);
      }
    }
  };

  useEffect(() => {
    const timer = setInterval(() => {
      Animated.timing(fadeAnim, {
        toValue: 0.3,
        duration: 700,
        useNativeDriver: Platform.OS !== 'web',
      }).start(() => {
        setBgIndex((prev) => (prev + 1) % RESORT_SLIDES.length);
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 700,
          useNativeDriver: Platform.OS !== 'web',
        }).start();
      });
    }, 5500);

    return () => clearInterval(timer);
  }, []);

  const misReportes = useMemo(
    () => filterOfficerReports(reportes, agenteActual.id),
    [reportes, agenteActual.id]
  );

  const todayIso = useMemo(() => getLocalDateStr(new Date()), []);

  const reportesHoyCount = useMemo(
    () => misReportes.filter((r) => (r.fecha || (r as any).created_at || '').startsWith(todayIso)).length,
    [misReportes, todayIso]
  );

  const { pendientes: pendientesCount, aprobados: aprobadosCount } = useMemo(
    () => getOfficerReportCounts(misReportes),
    [misReportes]
  );

  // Compute officer first name cleanly
  const firstName = useMemo(() => {
    const rawName = agenteActual.nombre || 'Oficial';
    const cleanName = rawName.replace(/^(?:Ing\.?|Lic\.?|Oficial|Guardia)\s+/i, '').trim();
    return cleanName.split(' ')[0] || rawName;
  }, [agenteActual.nombre]);

  const handleManualSearch = (code?: string) => {
    const target = (code || manualCode).trim();
    if (!target) return;

    router.push({
      pathname: '/scanner',
      params: { corbatinNumero: target },
    });
  };

  const handleDownloadOfflineData = async () => {
    setSnapshotStatusMsg(null);
    const res = await descargarSnapshotOffline(true);
    if (res.offline) {
      setSnapshotStatusMsg('Sin conexión. Se conserva el respaldo local más reciente.');
    } else if (res.error) {
      setSnapshotStatusMsg('No se pudo actualizar. Se conserva la versión local.');
    } else if (res.updated) {
      const kb = res.meta ? Math.max(1, Math.round(res.meta.byteSize / 1024)) : 0;
      setSnapshotStatusMsg(`Respaldo actualizado (${res.meta?.vehicleCount ?? 0} vehículos, ${kb} KB).`);
    } else if (res.upToDate) {
      setSnapshotStatusMsg('Ya tienes el respaldo más reciente.');
    }
    setTimeout(() => setSnapshotStatusMsg(null), 4000);
  };

  const formattedSnapshotTime = useMemo(() => {
    if (!snapshotMeta?.updatedAt) return null;
    try {
      return new Date(snapshotMeta.updatedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [snapshotMeta]);

  return (
    <View style={{ flex: 1 }}>
      <SocialSyncPill state={syncState} message={syncMessage} />
      <ScrollView
        contentContainerStyle={[styles.scrollContainer, isCompact && { paddingHorizontal: 12, gap: 11 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="#0D6E5F"
            colors={['#0D6E5F', '#10B981']}
            progressBackgroundColor="#ffffff"
          />
        }
      >
        {/* ─── 1. ANIMATED RESORT HERO BANNER WITH REAL OFFICER PROFILE ─── */}
        <View style={styles.heroBannerContainer}>
          <Animated.Image
            source={RESORT_SLIDES[bgIndex]}
            style={[
              styles.heroBannerImg,
              { opacity: fadeAnim },
            ]}
            resizeMode="cover"
          />
          <LinearGradient
            colors={['rgba(13, 110, 95, 0.88)', 'rgba(15, 23, 42, 0.95)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
          />

          <View style={[styles.heroBannerContent, isCompact && { paddingHorizontal: 12, gap: 8 }]}>
            {/* Left: Dynamic Officer Photo Avatar + Info */}
            <View style={[styles.heroLeftCol, isCompact && { gap: 8 }]}>
              <View style={styles.heroAvatarWrap}>
                <Image
                  source={{ uri: agenteActual.avatarUrl || 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&q=80&w=200' }}
                  style={[styles.heroAvatarImg, isCompact && { width: 38, height: 38, borderRadius: 10 }]}
                  cachePolicy="memory-disk"
                />
                <View style={styles.heroLiveDot} />
              </View>

              <View style={styles.heroTextCol}>
                <ThemedText style={[styles.heroWelcomeTitle, isCompact && { fontSize: 15.5 }]} numberOfLines={1}>
                  Bienvenido, {firstName}
                </ThemedText>
                <ThemedText style={[styles.heroWelcomeSubtitle, isCompact && { fontSize: 10.5 }]} numberOfLines={1}>
                  {agenteActual.turno} &bull; {agenteActual.zona}
                </ThemedText>
              </View>
            </View>

            {/* Right: Real-time Live Clock Pill */}
            <LiveClock compact={isCompact} />
          </View>
        </View>

        {/* ─── 2. BALANCED 2 HERO ACTION CARDS ─── */}
        <View style={[styles.heroActionsRow, isCompact && { gap: 10 }]}>
          {/* Card 1: Emerald QR Scanner */}
          <Pressable
            onPress={() => router.push('/scanner')}
            style={({ pressed }) => [
              styles.heroActionCardGreen,
              isCompact && styles.heroActionCardCompact,
              pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] },
            ]}
          >
            <View style={[styles.heroActionIconBoxGreen, isCompact && styles.heroActionIconBoxCompact]}>
              <Ionicons name="qr-code" size={isCompact ? 22 : 28} color="#ffffff" />
            </View>
            <View style={styles.heroActionTextBox}>
              <ThemedText style={[styles.heroActionTitleGreen, isCompact && { fontSize: 12 }]}>
                INICIAR ESCANEO QR
              </ThemedText>
              <ThemedText style={[styles.heroActionSubtitleGreen, isCompact && { fontSize: 10 }]}>
                Detección de corbatines
              </ThemedText>
            </View>
          </Pressable>

          {/* Card 2: Slate Navy Manual Keypad */}
          <Pressable
            onPress={() => setShowManualInput(!showManualInput)}
            style={({ pressed }) => [
              styles.heroActionCardNavy,
              isCompact && styles.heroActionCardCompact,
              pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] },
            ]}
          >
            <View style={[styles.heroActionIconBoxNavy, isCompact && styles.heroActionIconBoxCompact]}>
              <Ionicons name="keypad" size={isCompact ? 21 : 26} color="#38BDF8" />
            </View>
            <View style={styles.heroActionTextBox}>
              <ThemedText style={[styles.heroActionTitleNavy, isCompact && { fontSize: 12 }]}>
                INGRESO MANUAL
              </ThemedText>
              <ThemedText style={[styles.heroActionSubtitleNavy, isCompact && { fontSize: 10 }]}>
                Número o placas
              </ThemedText>
            </View>
          </Pressable>
        </View>

        {/* Manual Search Expandable Card */}
        {showManualInput && (
          <View style={styles.manualSearchBox}>
            <ThemedText style={styles.manualSearchHeading}>Ingreso Rápido de Corbatín</ThemedText>
            <View style={styles.manualSearchInputRow}>
              <TextInput
                placeholder="Ej. C-102 o 70"
                placeholderTextColor="#94a3b8"
                value={manualCode}
                onChangeText={setManualCode}
                style={styles.manualSearchInput}
                autoCapitalize="characters"
                onSubmitEditing={() => handleManualSearch()}
              />
              <Pressable
                onPress={() => handleManualSearch()}
                style={({ pressed }) => [
                  styles.manualSearchSubmitBtn,
                  pressed && { opacity: 0.9 },
                ]}
              >
                <ThemedText style={styles.manualSearchSubmitBtnText}>Buscar</ThemedText>
              </Pressable>
            </View>
            {!isOnline && (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
                <Ionicons name="cloud-offline" size={13} color="#B45309" style={{ marginRight: 5 }} />
                <ThemedText style={{ fontSize: 11, color: '#B45309', fontWeight: '600' }}>
                  Modo sin conexión: Búsqueda disponible para vehículos consultados previamente
                </ThemedText>
              </View>
            )}
          </View>
        )}

      {/* ─── RESPALDO OFFLINE PARA RECORRIDOS ─── */}
      <View style={[styles.offlinePackCard, isCompact && { paddingHorizontal: 11, paddingVertical: 10, gap: 8 }]}>
        <View style={[styles.offlinePackLeft, isCompact && { gap: 8 }]}>
          <View style={[styles.offlinePackIconBox, isCompact && { width: 34, height: 34 }, !snapshotMeta && { backgroundColor: '#FEF3C7' }]}>
            <Ionicons
              name={snapshotMeta ? 'cloud-done' : 'cloud-download'}
              size={isCompact ? 18 : 20}
              color={snapshotMeta ? '#0D6E5F' : '#D97706'}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <ThemedText style={[styles.offlinePackTitle, isCompact && { fontSize: 12.5 }]} numberOfLines={1}>
              Respaldo para Recorridos
            </ThemedText>
            <ThemedText style={[styles.offlinePackSubtitle, isCompact && { fontSize: 10.5 }]} numberOfLines={2}>
              {snapshotStatusMsg
                ? snapshotStatusMsg
                : snapshotMeta
                  ? `${snapshotMeta.vehicleCount} vehículos · ${Math.max(1, Math.round(snapshotMeta.byteSize / 1024))} KB${formattedSnapshotTime ? ` · Act. ${formattedSnapshotTime}` : ''}`
                  : 'Descarga los datos esenciales para trabajar sin internet'}
            </ThemedText>
          </View>
        </View>

        <Pressable
          onPress={handleDownloadOfflineData}
          disabled={isUpdatingSnapshot}
          style={({ pressed }) => [
            styles.offlinePackBtn,
            isCompact && { minWidth: 86, paddingHorizontal: 10, paddingVertical: 8 },
            isUpdatingSnapshot && { opacity: 0.7 },
            pressed && { opacity: 0.88, transform: [{ scale: 0.97 }] },
          ]}
        >
          {isUpdatingSnapshot ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <>
              <Ionicons name={snapshotMeta ? 'refresh' : 'download-outline'} size={15} color="#ffffff" />
              <ThemedText style={styles.offlinePackBtnText}>
                {snapshotMeta ? 'Actualizar' : 'Descargar'}
              </ThemedText>
            </>
          )}
        </Pressable>
      </View>

      {/* ─── 3. STATS & RECENT REPORTS SECTION ─── */}
        <View style={styles.bottomSectionGrid}>
          {/* KPI Cards Column */}
          <View style={styles.summaryCol}>
            <ThemedText style={styles.sectionHeaderTitle}>Resumen Operativo</ThemedText>
            <View style={styles.summaryCardList}>
              {/* KPI 1: Royal Blue */}
              <View style={styles.kpiCard}>
                <View style={styles.kpiIconBoxBlue}>
                  <Ionicons name="documents" size={20} color="#2563EB" />
                </View>
                <View>
                  <ThemedText style={styles.kpiNumber}>{reportesHoyCount}</ThemedText>
                  <ThemedText style={styles.kpiLabel}>Reportes Hoy</ThemedText>
                </View>
              </View>

              {/* KPI 2: Amber Orange */}
              <View style={styles.kpiCard}>
                <View style={styles.kpiIconBoxOrange}>
                  <Ionicons name="time" size={20} color="#D97706" />
                </View>
                <View>
                  <ThemedText style={styles.kpiNumber}>{pendientesCount}</ThemedText>
                  <ThemedText style={styles.kpiLabel}>Pendientes de Envío</ThemedText>
                </View>
              </View>

              {/* KPI 3: Emerald Green */}
              <View style={styles.kpiCard}>
                <View style={styles.kpiIconBoxGreen}>
                  <Ionicons name="shield-checkmark" size={20} color="#059669" />
                </View>
                <View>
                  <ThemedText style={styles.kpiNumber}>{aprobadosCount}</ThemedText>
                  <ThemedText style={styles.kpiLabel}>Dictaminados HOA</ThemedText>
                </View>
              </View>
            </View>
          </View>

          {/* Recent Reports List Column */}
          <View style={styles.reportsCol}>
            <View style={styles.reportsColHeader}>
              <ThemedText style={styles.sectionHeaderTitle}>Reportes Recientes</ThemedText>
              <Pressable onPress={() => router.push('/reports')}>
                <ThemedText style={styles.seeAllLink}>Ver todos &rarr;</ThemedText>
              </Pressable>
            </View>

            <View style={styles.reportItemList}>
              {misReportes.slice(0, 3).map((rep) => {
                const statusMeta = getReportStatusMeta(rep.estado, rep.isOfflinePending);

                return (
                  <Pressable
                    key={rep.id}
                    onPress={() => handleOpenReportModal(rep)}
                    style={({ pressed }) => [
                      styles.reportCardRow,
                      pressed && { opacity: 0.9, backgroundColor: '#F8FAFC' },
                    ]}
                  >
                    <View style={styles.reportCardLeft}>
                      <View style={styles.reportDocIconBox}>
                        <Ionicons name="document-text-outline" size={18} color="#2563EB" />
                      </View>
                      <View style={{ gap: 2 }}>
                        <ThemedText style={styles.reportCardFolio}>
                          Folio: {rep.folio}
                        </ThemedText>
                        <ThemedText style={styles.reportCardDesc} numberOfLines={1}>
                          {rep.descripcion || rep.infraccionCodigo || 'Incidente en predio'}
                        </ThemedText>
                      </View>
                    </View>

                    <View style={[styles.statusBadgePill, { backgroundColor: statusMeta.bgColor }]}>
                      <ThemedText style={[styles.statusBadgeText, { color: statusMeta.color }]}>
                        {statusMeta.shortLabel}
                      </ThemedText>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        {/* ─── 4. INTERACTIVE REPORT INSPECTION MODAL ─── */}
        {selectedReport && (
          <Modal
            visible={!!selectedReport}
            transparent
            animationType="fade"
            onRequestClose={() => {
              if (zoomPhoto) {
                setZoomPhoto(null);
              } else {
                setSelectedReport(null);
              }
            }}
          >
            <View style={styles.modalOverlay}>
              {zoomPhoto ? (
                <View style={styles.modalContentCard}>
                  {/* Header del visor con la misma estética del expediente */}
                  <View style={styles.modalHeaderRow}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                      <View style={styles.lightboxIconBadge}>
                        <Ionicons name="camera" size={18} color="#0D6E5F" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <ThemedText style={styles.modalFolioTitle}>Evidencia Fotográfica</ThemedText>
                        <ThemedText style={styles.lightboxSubTitle} numberOfLines={1}>
                          Folio {selectedReport.folio} &bull; {selectedReport.infraccionCodigo}
                        </ThemedText>
                      </View>
                    </View>
                    <Pressable onPress={() => setZoomPhoto(null)} style={styles.lightboxCloseIconBtn}>
                      <Ionicons name="close" size={20} color="#475569" />
                    </Pressable>
                  </View>

                  {/* Marco de imagen con fondo oscuro contenido y bordes redondeados */}
                  <View style={styles.lightboxStageBox}>
                    <Image
                      source={{ uri: zoomPhoto }}
                      style={styles.lightboxStageImage}
                      contentFit="contain"
                      cachePolicy="memory-disk"
                    />
                    <View style={styles.lightboxStagePill}>
                      <Ionicons name="shield-checkmark" size={12} color="#10B981" />
                      <ThemedText style={styles.lightboxStagePillText}>Evidencia Oficial HOA</ThemedText>
                    </View>
                  </View>

                  {/* Franja informativa inferior */}
                  <View style={styles.lightboxMetaStrip}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Ionicons name="location-outline" size={14} color="#0D6E5F" />
                      <ThemedText style={styles.lightboxMetaText} numberOfLines={1}>
                        {selectedReport.lugar || 'Zona Residencial'}
                      </ThemedText>
                    </View>
                    <ThemedText style={styles.lightboxMetaDate}>
                      {selectedReport.fecha} &bull; {selectedReport.hora} hrs
                    </ThemedText>
                  </View>

                  <View style={styles.modalFooterActions}>
                    <Pressable
                      onPress={() => setZoomPhoto(null)}
                      style={[styles.modalClosePrimaryBtn, { flexDirection: 'row', gap: 6 }]}
                    >
                      <Ionicons name="arrow-back" size={16} color="#ffffff" />
                      <ThemedText style={styles.modalClosePrimaryBtnText}>Volver al Expediente</ThemedText>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View style={styles.modalContentCard}>
                  <View style={styles.modalHeaderRow}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Ionicons name="document-text" size={22} color="#0D6E5F" />
                      <ThemedText style={styles.modalFolioTitle}>
                        Detalle del Folio {selectedReport.folio}
                      </ThemedText>
                    </View>
                    <Pressable onPress={() => setSelectedReport(null)} style={styles.modalCloseBtn}>
                      <Ionicons name="close" size={20} color="#64748B" />
                    </Pressable>
                  </View>

                  <ScrollView style={{ maxHeight: 350 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                    <View style={styles.modalBody}>
                      <View style={styles.modalFieldBox}>
                        <ThemedText style={styles.modalFieldLabel}>INFRACCIÓN REGISTRADA</ThemedText>
                        <ThemedText style={styles.modalFieldValueBold}>
                          {selectedReport.infraccionCodigo}
                        </ThemedText>
                      </View>

                      <View style={styles.modalFieldBox}>
                        <ThemedText style={styles.modalFieldLabel}>UBICACIÓN DEL INCIDENTE</ThemedText>
                        <ThemedText style={styles.modalFieldValue}>
                          {selectedReport.lugar}
                        </ThemedText>
                      </View>

                      <View style={styles.modalFieldBox}>
                        <ThemedText style={styles.modalFieldLabel}>OBSERVACIONES DE CAMPO</ThemedText>
                        <ThemedText style={styles.modalFieldValue}>
                          {selectedReport.descripcion}
                        </ThemedText>
                      </View>

                      <View style={styles.modalFieldBox}>
                        <ThemedText style={styles.modalFieldLabel}>FECHA Y HORA</ThemedText>
                        <ThemedText style={styles.modalFieldValue}>
                          {selectedReport.fecha} &bull; {selectedReport.hora} hrs
                        </ThemedText>
                      </View>

                      {selectedReport.evidencias && selectedReport.evidencias.length > 0 && (
                        <View style={styles.modalFieldBox}>
                          <ThemedText style={styles.modalFieldLabel}>
                            EVIDENCIAS FOTOGRÁFICAS ({selectedReport.evidencias.length}) - TOCAR PARA AMPLIAR
                          </ThemedText>
                          <View style={styles.modalPhotosRow}>
                            {selectedReport.evidencias.map((ev: Evidencia) => (
                              ev.fotoUrl ? (
                                <Pressable
                                  key={ev.id}
                                  hitSlop={8}
                                  onPress={() => setZoomPhoto(ev.fotoUrl)}
                                  style={({ pressed }) => [
                                    styles.modalPhotoThumbWrap,
                                    pressed && { opacity: 0.85, transform: [{ scale: 0.96 }] },
                                  ]}
                                >
                                  <View pointerEvents="none">
                                    <Image source={{ uri: ev.fotoUrl }} style={styles.modalPhotoThumb} cachePolicy="memory-disk" />
                                    <View style={styles.zoomCornerBadge}>
                                      <Ionicons name="expand" size={11} color="#ffffff" />
                                    </View>
                                  </View>
                                </Pressable>
                              ) : (
                                <View
                                  key={ev.id}
                                  style={[
                                    styles.modalPhotoThumb,
                                    { backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
                                  ]}
                                >
                                  {loadingPhotos ? (
                                    <ActivityIndicator size="small" color="#0D6E5F" />
                                  ) : (
                                    <Ionicons name="image-outline" size={20} color="#94A3B8" />
                                  )}
                                </View>
                              )
                            ))}
                          </View>
                        </View>
                      )}
                    </View>
                  </ScrollView>

                  <View style={styles.modalFooterActions}>
                    <Pressable
                      onPress={() => setSelectedReport(null)}
                      style={styles.modalClosePrimaryBtn}
                    >
                      <ThemedText style={styles.modalClosePrimaryBtnText}>Cerrar Expediente</ThemedText>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          </Modal>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scrollContainer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 80,
    gap: 14,
  },
  heroBannerContainer: {
    position: 'relative',
    minHeight: 80,
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
    marginBottom: 2,
  },
  heroBannerImg: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },
  heroBannerContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  heroLeftCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    minWidth: 0,
  },
  heroAvatarWrap: {
    position: 'relative',
  },
  heroAvatarImg: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  heroLiveDot: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: '#10B981',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  heroTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  heroWelcomeTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: -0.3,
  },
  heroWelcomeSubtitle: {
    fontSize: 11.5,
    color: 'rgba(255, 255, 255, 0.88)',
    fontWeight: '500',
  },
  liveClockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    gap: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    flexShrink: 0,
  },
  liveClockBadgeCompact: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 5,
    borderRadius: 8,
  },
  liveGreenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  liveClockText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#ffffff',
  },
  heroActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  heroActionCardGreen: {
    flex: 1,
    minWidth: 145,
    backgroundColor: '#0D6E5F',
    borderRadius: 16,
    paddingVertical: 18,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    shadowColor: '#0D6E5F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 4,
  },
  heroActionCardCompact: {
    paddingVertical: 13,
    paddingHorizontal: 11,
    gap: 9,
    borderRadius: 14,
  },
  heroActionIconBoxGreen: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heroActionIconBoxCompact: {
    width: 36,
    height: 36,
    borderRadius: 10,
  },
  heroActionTextBox: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  heroActionTitleGreen: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  heroActionSubtitleGreen: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 11,
    fontWeight: '500',
  },
  heroActionCardNavy: {
    flex: 1,
    minWidth: 145,
    backgroundColor: '#1E293B',
    borderRadius: 16,
    paddingVertical: 18,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 4,
  },
  heroActionIconBoxNavy: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heroActionTitleNavy: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  heroActionSubtitleNavy: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '500',
  },
  manualSearchBox: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  manualSearchHeading: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
  },
  manualSearchInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  manualSearchInput: {
    flex: 1,
    height: 42,
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  manualSearchSubmitBtn: {
    backgroundColor: '#1E293B',
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  manualSearchSubmitBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '900',
  },
  bottomSectionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  summaryCol: {
    flex: 1,
    minWidth: 260,
    gap: 10,
  },
  reportsCol: {
    flex: 1.4,
    minWidth: 280,
    gap: 10,
  },
  sectionHeaderTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  summaryCardList: {
    gap: 10,
  },
  kpiCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  kpiIconBoxBlue: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiIconBoxOrange: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiIconBoxGreen: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiNumber: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0f172a',
  },
  kpiLabel: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  reportsColHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  seeAllLink: {
    fontSize: 12,
    fontWeight: '800',
    color: '#2563EB',
  },
  reportItemList: {
    gap: 10,
  },
  reportCardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  reportCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  reportDocIconBox: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportCardFolio: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
  },
  reportCardDesc: {
    fontSize: 11.5,
    color: '#64748B',
    maxWidth: 200,
  },
  statusBadgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  modalContentCard: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 20,
    gap: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingBottom: 10,
  },
  modalFolioTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0f172a',
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalBody: {
    gap: 10,
    paddingVertical: 6,
  },
  modalFieldBox: {
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 2,
  },
  modalFieldLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.5,
  },
  modalFieldValue: {
    fontSize: 12.5,
    color: '#334155',
    fontWeight: '600',
  },
  modalFieldValueBold: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#0D6E5F',
  },
  modalPhotosRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
    flexWrap: 'wrap',
  },
  modalPhotoThumbWrap: {
    position: 'relative',
    borderRadius: 10,
    overflow: 'hidden',
  },
  modalPhotoThumb: {
    width: 76,
    height: 76,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
  },
  zoomCornerBadge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    borderRadius: 6,
    padding: 3,
  },
  modalFooterActions: {
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 10,
  },
  modalClosePrimaryBtn: {
    backgroundColor: '#0D6E5F',
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalClosePrimaryBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '900',
  },
  lightboxIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxSubTitle: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '600',
    marginTop: 1,
  },
  lightboxCloseIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxStageBox: {
    width: '100%',
    height: 360,
    backgroundColor: '#0F172A',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  lightboxStageImage: {
    width: '100%',
    height: '100%',
  },
  lightboxStagePill: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  lightboxStagePillText: {
    color: '#F8FAFC',
    fontSize: 10.5,
    fontWeight: '700',
  },
  lightboxMetaStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  lightboxMetaText: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '600',
    flex: 1,
  },
  lightboxMetaDate: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '700',
  },
  offlinePackCard: {
    width: '100%',
    marginTop: 14,
    marginBottom: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  offlinePackLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  offlinePackIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlinePackTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  offlinePackSubtitle: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '600',
    marginTop: 1,
  },
  offlinePackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0D6E5F',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10,
    minWidth: 102,
  },
  offlinePackBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
});
