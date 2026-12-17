import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { MobileProvider, useMobile } from '../context/MobileContext';
import { LoginScreen } from '../components/login-screen';
import { AnimatedSplashScreen } from '../components/animated-splash';
import { Slot, useRouter, usePathname } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { Ionicons } from '@expo/vector-icons';

SplashScreen.preventAutoHideAsync();

function DashboardShell() {
  const { isAuthenticated, logout, agenteActual, isOnline } = useMobile();
  const router = useRouter();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  // Breakpoint: Desktop / horizontal tablet >= 768px; Compact phones (e.g. Galaxy S10 360dp) < 390px
  const isDesktop = width >= 768;
  const isCompact = width < 390;

  const NAV_ITEMS = [
    { id: '/', label: 'Inicio', icon: 'home-outline', activeIcon: 'home' },
    { id: '/scanner', label: 'Escanear', icon: 'qr-code-outline', activeIcon: 'qr-code' },
    { id: '/reports', label: 'Reportes', icon: 'document-text-outline', activeIcon: 'document-text' },
    { id: '/reglamento', label: 'Reglamento', icon: 'scale-outline', activeIcon: 'scale' },
    { id: '/ayuda', label: 'Ayuda', icon: 'help-circle-outline', activeIcon: 'help-circle' },
  ];

  const currentPath = pathname || '/';

  const getShortName = (fullName?: string) => {
    if (!fullName) return 'Oficial';
    const clean = fullName.replace(/^(?:Ing\.?|Lic\.?|Oficial|Guardia)\s+/i, '').trim();
    const parts = clean.split(' ').filter(Boolean);
    if (parts.length === 0) return 'Oficial';
    if (parts.length === 1) return parts[0];
    return `${parts[0][0]}. ${parts[parts.length - 1]}`;
  };

  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  return (
    <View style={styles.shellRoot}>
      <StatusBar style="dark" />
      {/* ─── 1. UNIFIED LEFT SIDEBAR (Desktop >= 768px) ─── */}
      {isDesktop && (
        <View style={[styles.sidebar, { paddingTop: Math.max(insets.top, 20), paddingBottom: Math.max(insets.bottom, 16) }]}>
          {/* Official Brand Logo & Subtitle */}
          <View style={styles.sidebarBrandSection}>
            <Image
              source={require('@/assets/images/logo-hoa.jpeg')}
              style={styles.sidebarLogoImg}
              contentFit="contain"
            />
            <ThemedText style={styles.sidebarBrandSubtitle}>
              CONTROL OPERATIVO &bull; SEGURIDAD
            </ThemedText>
          </View>

          {/* Dynamic Logged-in Officer Profile Card */}
          <View style={styles.officerRow}>
            <View style={styles.avatarWrap}>
              <Image
                source={{
                  uri:
                    agenteActual?.avatarUrl ||
                    'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&q=80&w=200',
                }}
                style={styles.officerPhotoAvatar}
                cachePolicy="memory-disk"
              />
              <View style={[styles.onlineBadgeDot, !isOnline && { backgroundColor: '#F59E0B' }]} />
            </View>
            <View style={styles.officerTextCol}>
              <ThemedText style={styles.officerNameText} numberOfLines={1}>
                {agenteActual?.nombre || 'Oficial en Servicio'}
              </ThemedText>
              <ThemedText style={styles.officerRoleText} numberOfLines={1}>
                {agenteActual?.rol || 'Agente de Seguridad'}
              </ThemedText>
              <ThemedText style={styles.officerShiftText} numberOfLines={1}>
                {agenteActual?.numEmpleado || 'AG-2026-001'}
              </ThemedText>
            </View>
          </View>

          <View style={styles.sidebarDivider} />

          {/* Section Heading */}
          <View style={styles.navSectionHeader}>
            <ThemedText style={styles.navSectionHeaderText}>MÓDULOS DEL SISTEMA</ThemedText>
          </View>

          {/* Nav Items List */}
          <View style={styles.navMenuCol}>
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.id === '/'
                  ? currentPath === '/' || currentPath === '' || currentPath === '/index'
                  : currentPath.startsWith(item.id);

              return (
                <Pressable
                  key={item.id}
                  onPress={() => router.replace(item.id as any)}
                  style={({ pressed }) => [
                    styles.navItemButton,
                    isActive && styles.navItemButtonActive,
                    pressed && !isActive && { backgroundColor: '#F1F5F9' },
                  ]}
                >
                  <View style={[styles.navIconBox, isActive && styles.navIconBoxActive]}>
                    <Ionicons
                      name={(isActive ? item.activeIcon : item.icon) as any}
                      size={18}
                      color={isActive ? '#ffffff' : '#64748B'}
                    />
                  </View>
                  <ThemedText
                    style={[
                      styles.navItemLabel,
                      isActive && styles.navItemLabelActive,
                    ]}
                  >
                    {item.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          {/* Bottom Sidebar Box */}
          <View style={styles.sidebarBottomBox}>
            <View style={styles.systemStatusLine}>
              <View style={[styles.systemStatusDot, !isOnline && { backgroundColor: '#F59E0B' }]} />
              <ThemedText style={styles.systemStatusText}>
                {isOnline ? 'En Línea • v2.4.1' : 'Modo Offline (Local)'}
              </ThemedText>
            </View>
            <Pressable
              onPress={logout}
              style={({ pressed }) => [
                styles.logoutButton,
                pressed && { backgroundColor: '#FEE2E2' },
              ]}
            >
              <Ionicons name="log-out-outline" size={17} color="#DC2626" style={{ marginRight: 8 }} />
              <ThemedText style={styles.logoutButtonText}>Cerrar Sesión</ThemedText>
            </Pressable>
          </View>
        </View>
      )}

      {/* ─── 2. MAIN CONTENT COLUMN ─── */}
      <View style={[styles.contentColumn, isDesktop && { paddingTop: insets.top }]}>
        {/* Mobile Header (< 768px) - Extendido detrás de la StatusBar con padding seguro */}
        {!isDesktop && (
          <View
            style={[
              styles.mobileTopBar,
              isCompact && styles.mobileTopBarCompact,
              { paddingTop: Math.max(insets.top, 10), paddingBottom: isCompact ? 8 : 10 },
            ]}
          >
            <View style={styles.mobileTopLeft}>
              <Image
                source={require('@/assets/images/lp-logo.png')}
                style={[styles.mobileTopLogoImg, isCompact && styles.mobileTopLogoImgCompact]}
                contentFit="contain"
              />
            </View>

            <View style={[styles.mobileTopRight, isCompact && { gap: 5 }]}>
              {/* Online / Offline Status Pill */}
              <View
                style={[
                  styles.networkStatusPill,
                  isCompact && styles.networkStatusPillCompact,
                  !isOnline && styles.networkStatusPillOffline,
                ]}
              >
                <Ionicons
                  name={isOnline ? 'cellular' : 'cloud-offline'}
                  size={isCompact ? 11 : 12}
                  color={isOnline ? '#0D6E5F' : '#D97706'}
                />
                <ThemedText
                  style={[
                    styles.networkStatusText,
                    isCompact && { fontSize: 10 },
                    !isOnline && styles.networkStatusTextOffline,
                  ]}
                  numberOfLines={1}
                >
                  {isOnline ? 'En línea' : 'Sin red'}
                </ThemedText>
              </View>

              <View style={[styles.officerDutyPill, isCompact && styles.officerDutyPillCompact]}>
                <View style={[styles.liveDot, !isOnline && styles.liveDotOffline]} />
                <ThemedText
                  style={[styles.officerDutyText, isCompact && { fontSize: 10.5 }]}
                  numberOfLines={1}
                >
                  {getShortName(agenteActual?.nombre)}
                </ThemedText>
              </View>
              <Pressable
                onPress={logout}
                style={({ pressed }) => [
                  styles.mobileLogoutBtn,
                  isCompact && { width: 30, height: 30, borderRadius: 8 },
                  pressed && { opacity: 0.7 },
                ]}
              >
                <Ionicons name="log-out-outline" size={isCompact ? 16 : 18} color="#DC2626" />
              </Pressable>
            </View>
          </View>
        )}

        {/* Global Offline Bar (< 768px) */}
        {!isDesktop && !isOnline && (
          <View style={styles.globalOfflineBanner}>
            <Ionicons name="cloud-offline" size={13} color="#92400E" style={{ marginRight: 6 }} />
            <ThemedText style={styles.globalOfflineBannerText} numberOfLines={1}>
              Modo sin red activo &bull; Consultas y reportes en memoria local
            </ThemedText>
          </View>
        )}

        {/* Global Offline Bar (Desktop >= 768px) */}
        {isDesktop && !isOnline && (
          <View style={styles.globalOfflineBanner}>
            <Ionicons name="cloud-offline" size={14} color="#92400E" style={{ marginRight: 8 }} />
            <ThemedText style={styles.globalOfflineBannerText}>
              Modo sin conexión a internet &bull; Guardando infracciones y consultando en memoria local
            </ThemedText>
          </View>
        )}

        {/* Page Content Slot */}
        <View style={styles.slotWrapper}>
          <Slot />
        </View>

        {/* Desktop Footer (>= 768px) */}
        {isDesktop && (
          <View style={[styles.desktopFooter, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <ThemedText style={styles.desktopFooterText}>
              Las Palomas v2.4.1 - Conectado &bull; Sistema Operativo Integral
            </ThemedText>
            <View style={styles.desktopFooterLinks}>
              <ThemedText style={styles.desktopFooterLink}>Soporte</ThemedText>
              <ThemedText style={styles.desktopFooterDot}>&bull;</ThemedText>
              <ThemedText style={styles.desktopFooterLink}>Privacidad</ThemedText>
            </View>
          </View>
        )}

        {/* Mobile Bottom Navigation (< 768px) - Extendido detrás de la barra de navegación del sistema */}
        {!isDesktop && (
          <View style={[styles.mobileBottomNav, { paddingBottom: Math.max(insets.bottom, 10), paddingTop: 8 }]}>
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.id === '/'
                  ? currentPath === '/' || currentPath === '' || currentPath === '/index'
                  : currentPath.startsWith(item.id);

              return (
                <Pressable
                  key={item.id}
                  onPress={() => router.replace(item.id as any)}
                  style={[
                    styles.mobileNavItem,
                    isActive && styles.mobileNavItemActive,
                  ]}
                >
                  <Ionicons
                    name={(isActive ? item.activeIcon : item.icon) as any}
                    size={19}
                    color={isActive ? '#0D6E5F' : '#64748B'}
                  />
                  <ThemedText
                    style={[
                      styles.mobileNavText,
                      isActive && styles.mobileNavTextActive,
                    ]}
                  >
                    {item.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

export default function RootLayout() {
  const [showSplash, setShowSplash] = useState(true);

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <MobileProvider>
        <View style={{ flex: 1, backgroundColor: '#042F2E' }}>
          <DashboardShell />
          {showSplash && (
            <AnimatedSplashScreen
              onFinish={() => setShowSplash(false)}
              minDurationMs={1400}
            />
          )}
        </View>
      </MobileProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  shellRoot: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    height: '100%',
    maxHeight: '100%',
    overflow: 'hidden',
  },
  sidebar: {
    width: 240,
    backgroundColor: '#ffffff',
    borderRightWidth: 1,
    borderRightColor: '#E2E8F0',
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 16,
    justifyContent: 'space-between',
    flexShrink: 0,
    height: '100%',
  },
  sidebarBrandSection: {
    marginBottom: 20,
    gap: 4,
  },
  sidebarLogoImg: {
    width: '100%',
    maxWidth: 200,
    height: 54,
    alignSelf: 'flex-start',
  },
  sidebarBrandSubtitle: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#0D6E5F',
    letterSpacing: 0.8,
    marginTop: 3,
  },
  sidebarDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 12,
  },
  officerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatarWrap: {
    position: 'relative',
  },
  officerPhotoAvatar: {
    width: 42,
    height: 42,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#0D6E5F',
  },
  onlineBadgeDot: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  officerTextCol: {
    flex: 1,
    gap: 1,
  },
  officerNameText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#0f172a',
  },
  officerRoleText: {
    fontSize: 10.5,
    color: '#0D6E5F',
    fontWeight: '800',
  },
  officerShiftText: {
    fontSize: 9.5,
    color: '#64748B',
    fontWeight: '600',
  },
  navSectionHeader: {
    paddingHorizontal: 6,
    marginBottom: 6,
  },
  navSectionHeaderText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#94a3b8',
    letterSpacing: 0.8,
  },
  navMenuCol: {
    flex: 1,
    gap: 3,
  },
  navItemButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    gap: 10,
  },
  navItemButtonActive: {
    backgroundColor: '#0D6E5F',
    shadowColor: '#0D6E5F',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  navIconBox: {
    width: 26,
    height: 26,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navIconBoxActive: {
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  navItemLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  navItemLabelActive: {
    color: '#ffffff',
    fontWeight: '900',
  },
  sidebarBottomBox: {
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  systemStatusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    gap: 6,
  },
  systemStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  systemStatusText: {
    fontSize: 10.5,
    color: '#64748B',
    fontWeight: '600',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
  },
  logoutButtonText: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '800',
  },
  contentColumn: {
    flex: 1,
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    minWidth: 0,
    backgroundColor: '#F8FAFC',
    overflow: 'hidden',
  },
  slotWrapper: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
  },
  desktopFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#ffffff',
    flexShrink: 0,
  },
  desktopFooterText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '600',
  },
  desktopFooterLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  desktopFooterLink: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  desktopFooterDot: {
    color: '#cbd5e1',
    marginHorizontal: 4,
  },
  mobileTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    flexShrink: 0,
    zIndex: 10,
    gap: 6,
  },
  mobileTopBarCompact: {
    paddingHorizontal: 10,
  },
  mobileTopLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minWidth: 0,
  },
  mobileTopLogoImg: {
    width: 140,
    height: 36,
  },
  mobileTopLogoImgCompact: {
    width: 102,
    height: 28,
  },
  mobileTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  officerDutyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E6F4F1',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    gap: 6,
    borderWidth: 1,
    borderColor: '#0D6E5F',
    maxWidth: 112,
  },
  officerDutyPillCompact: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 4,
    maxWidth: 90,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  liveDotOffline: {
    backgroundColor: '#F59E0B',
  },
  networkStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4.5,
    borderRadius: 8,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  networkStatusPillCompact: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 3,
  },
  networkStatusPillOffline: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
  },
  networkStatusText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0D6E5F',
  },
  networkStatusTextOffline: {
    color: '#B45309',
  },
  globalOfflineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF3C7',
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  globalOfflineBannerText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#92400E',
  },
  officerDutyText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0D6E5F',
  },
  mobileLogoutBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileBottomNav: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingVertical: 6,
    paddingBottom: Platform.OS === 'ios' ? 20 : 8,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 8,
    flexShrink: 0,
    zIndex: 10,
  },
  mobileNavItem: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    paddingVertical: 5,
    borderRadius: 10,
    gap: 2,
  },
  mobileNavItemActive: {
    backgroundColor: '#E6F4F1',
  },
  mobileNavText: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '700',
    color: '#64748B',
    textAlign: 'center',
  },
  mobileNavTextActive: {
    color: '#0D6E5F',
    fontWeight: '900',
  },
});
