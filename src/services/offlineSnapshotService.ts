import { Platform } from 'react-native';
import { File, Directory, Paths } from 'expo-file-system';
import * as Network from 'expo-network';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

// ─────────────────────────────────────────────────────────────────────────────
// RUTA FIJA E INMUTABLE EN EL SANDBOX PRIVADO DE LA APP (NO MODIFICABLE)
// ─────────────────────────────────────────────────────────────────────────────
const LOCKED_VAULT_FOLDER = 'patrol_vault';
const LOCKED_SNAPSHOT_FILENAME = 'patrol_data.json';
const LOCKED_TEMP_FILENAME = 'patrol_data.tmp';
const LOCKED_META_FILENAME = 'patrol_meta.json';

// Claves fijas para fallback exclusivo en Web
const WEB_LOCKED_SNAPSHOT_KEY = 'hoa_locked_patrol_snapshot_v1';
const WEB_LOCKED_META_KEY = 'hoa_locked_patrol_meta_v1';

const REQUEST_TIMEOUT_MS = 8000;

export interface PatrolSnapshotMeta {
  version: string;
  updatedAt: string;
  lastCheckedAt: string;
  vehicleCount: number;
  corbatinCount: number;
  activeSanctionCount: number;
  byteSize: number;
  etags?: {
    vehiculos?: string;
    corbatines?: string;
    sanciones?: string;
    bitacora?: string;
  };
}

/**
 * Formato compacto por tuplas posicionales para minimizar espacio en disco y memoria.
 */
interface CompactPatrolSnapshot {
  v: 1;
  tag: string;
  ts: string;
  /** [id_vehiculo, placas, marca, modelo, color, estatus_acceso, id_empresa] */
  veh: [number, string, string, string, string, string, number][];
  /** [id_corbatin, id_vehiculo, numero, estatus] */
  cor: [number, number, string, string][];
  /** [id_empresa, razon_social] */
  emp: [number, string][];
  /** [id_sancion, id_vehiculo, numero_reincidencia, fecha_fin, motivo] */
  san: [number, number, number, string | null, string][];
  /** [id_acceso, id_vehiculo, fecha, hora_entrada, estatus_acceso] (solo vehículos actualmente dentro) */
  acc?: [number, number, string, string, string][];
}

export interface SnapshotSyncResult {
  updated: boolean;
  upToDate: boolean;
  offline: boolean;
  meta: PatrolSnapshotMeta | null;
  error?: string;
}

// Índice en memoria RAM para búsquedas O(1) durante recorridos sin re-leer disco
interface IndexedVehicleEntry {
  vehiculo: {
    id_vehiculo: number;
    placas: string;
    marca: string;
    modelo: string;
    color: string;
    estatus_acceso: string;
    id_empresa: number;
  };
  corbatin: {
    id_corbatin: number;
    id_vehiculo: number;
    numero: string;
    estatus: string;
  } | null;
  empresaNombre: string;
  sancionesActivas: {
    id_sancion: number;
    id_vehiculo: number;
    numero_reincidencia: number;
    fecha_fin: string | null;
    estatus: string;
    motivo: string;
  }[];
  ultimoAcceso: {
    id_acceso: number;
    id_vehiculo: number;
    fecha: string;
    hora_entrada: string;
    hora_salida: null;
    estatus_acceso: string;
  } | null;
}

const byVehicleId = new Map<number, IndexedVehicleEntry>();
const byCorbatinNum = new Map<string, IndexedVehicleEntry>();
const byCleanPlate = new Map<string, IndexedVehicleEntry>();

let memoryIndexLoaded = false;
let isSnapshotSyncInProgress = false;

function resolveSnapshotApiBaseUrl(): string {
  const envUrl = (process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
    return envUrl;
  }
  if (Platform.OS === 'web') {
    return envUrl || 'http://localhost:5000/api';
  }
  const hostUri =
    Constants.expoConfig?.hostUri ||
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost ||
    (Constants as any).manifest?.debuggerHost;
  if (hostUri) {
    const hostIp = hostUri.split(':')[0];
    if (hostIp) return `http://${hostIp}:5000/api`;
  }
  if (Platform.OS === 'android') return 'http://10.0.2.2:5000/api';
  return envUrl || 'http://localhost:5000/api';
}

async function checkNetworkConnected(): Promise<boolean> {
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
      return Boolean(navigator.onLine);
    }
    const netState = await Network.getNetworkStateAsync();
    return Boolean(netState.isConnected && (netState.isInternetReachable ?? true));
  } catch {
    return typeof navigator !== 'undefined' ? Boolean(navigator.onLine) : true;
  }
}

function getLockedPaths() {
  const vaultDir = new Directory(Paths.document, LOCKED_VAULT_FOLDER);
  return {
    vaultDir,
    snapshotFile: new File(vaultDir, LOCKED_SNAPSHOT_FILENAME),
    tempFile: new File(vaultDir, LOCKED_TEMP_FILENAME),
    metaFile: new File(vaultDir, LOCKED_META_FILENAME),
  };
}

function ensureLockedVaultDir(): void {
  if (Platform.OS === 'web') return;
  const { vaultDir } = getLockedPaths();
  if (!vaultDir.exists) {
    vaultDir.create();
  }
}

async function readLocalMeta(): Promise<PatrolSnapshotMeta | null> {
  try {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      const raw = window.localStorage.getItem(WEB_LOCKED_META_KEY);
      return raw ? (JSON.parse(raw) as PatrolSnapshotMeta) : null;
    }
    const { metaFile } = getLockedPaths();
    if (!metaFile.exists) return null;
    const raw = await metaFile.text();
    return raw ? (JSON.parse(raw) as PatrolSnapshotMeta) : null;
  } catch {
    return null;
  }
}

async function writeLocalMeta(meta: PatrolSnapshotMeta): Promise<void> {
  try {
    const serialized = JSON.stringify(meta);
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(WEB_LOCKED_META_KEY, serialized);
      }
      return;
    }
    ensureLockedVaultDir();
    const { metaFile } = getLockedPaths();
    if (!metaFile.exists) {
      metaFile.create();
    }
    await metaFile.write(serialized);
  } catch (err) {
    console.warn('[OfflineSnapshot] Error guardando metadatos locales:', err);
  }
}

async function hasLocalSnapshotFile(): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      return typeof window !== 'undefined' && !!window.localStorage?.getItem(WEB_LOCKED_SNAPSHOT_KEY);
    }
    const { vaultDir } = getLockedPaths();
    if (!vaultDir.exists) return false;
    const entries = vaultDir.list();
    return entries.some(
      (entry) => entry instanceof File && entry.name.endsWith('.json') && entry.name !== LOCKED_META_FILENAME
    );
  } catch {
    return false;
  }
}

/**
 * Busca únicamente entre los archivos locales de la ruta fija del dispositivo.
 * Si existen 2 o más archivos de snapshot, compara su fecha/timestamp y devuelve el más reciente.
 */
async function readLatestLocalSnapshot(): Promise<{ snapshot: CompactPatrolSnapshot; byteSize: number } | null> {
  try {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      const raw = window.localStorage.getItem(WEB_LOCKED_SNAPSHOT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as CompactPatrolSnapshot;
      return parsed && parsed.v === 1 && Array.isArray(parsed.veh)
        ? { snapshot: parsed, byteSize: raw.length }
        : null;
    }

    const { vaultDir } = getLockedPaths();
    if (!vaultDir.exists) return null;

    const candidates = vaultDir
      .list()
      .filter(
        (entry): entry is File =>
          entry instanceof File && entry.name.endsWith('.json') && entry.name !== LOCKED_META_FILENAME
      );

    if (candidates.length === 0) return null;

    let latestSnapshot: CompactPatrolSnapshot | null = null;
    let latestTime = -1;
    let latestSize = 0;

    for (const file of candidates) {
      try {
        const raw = await file.text();
        if (!raw) continue;
        const parsed = JSON.parse(raw) as CompactPatrolSnapshot;
        if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.veh)) continue;

        const parsedTs = parsed.ts ? Date.parse(parsed.ts) : NaN;
        const modTime = !isNaN(parsedTs) ? parsedTs : (file.info()?.modificationTime ?? 0);

        if (!latestSnapshot || modTime >= latestTime) {
          latestSnapshot = parsed;
          latestTime = modTime;
          latestSize = raw.length;
        }
      } catch {
        // Ignorar archivos corruptos o incompletos y evaluar el siguiente
      }
    }

    return latestSnapshot ? { snapshot: latestSnapshot, byteSize: latestSize } : null;
  } catch {
    return null;
  }
}

async function writeLocalSnapshotAtomic(serializedJson: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(WEB_LOCKED_SNAPSHOT_KEY, serializedJson);
    }
    return;
  }

  ensureLockedVaultDir();
  const { snapshotFile, tempFile } = getLockedPaths();

  if (tempFile.exists) {
    tempFile.delete();
  }
  tempFile.create();
  await tempFile.write(serializedJson);

  const writtenText = await tempFile.text();
  if (!writtenText || writtenText.length !== serializedJson.length) {
    if (tempFile.exists) tempFile.delete();
    throw new Error('Validación de integridad fallida al escribir snapshot local');
  }

  if (snapshotFile.exists) {
    snapshotFile.delete();
  }
  tempFile.move(snapshotFile);
}

function hydrateMemoryIndex(snapshot: CompactPatrolSnapshot): void {
  byVehicleId.clear();
  byCorbatinNum.clear();
  byCleanPlate.clear();

  const empresaMap = new Map<number, string>();
  for (const [idEmp, razon] of snapshot.emp || []) {
    empresaMap.set(idEmp, razon || 'Empresa Registrada HOA');
  }

  const sancionesByVeh = new Map<number, IndexedVehicleEntry['sancionesActivas']>();
  for (const [idSanc, idVeh, numReinc, fechaFin, motivo] of snapshot.san || []) {
    const list = sancionesByVeh.get(idVeh) || [];
    list.push({
      id_sancion: idSanc,
      id_vehiculo: idVeh,
      numero_reincidencia: numReinc,
      fecha_fin: fechaFin,
      estatus: 'activa',
      motivo: motivo || '',
    });
    sancionesByVeh.set(idVeh, list);
  }

  const accesoByVeh = new Map<number, IndexedVehicleEntry['ultimoAcceso']>();
  for (const [idAcc, idVeh, fecha, horaEntrada, estatusAcc] of snapshot.acc || []) {
    accesoByVeh.set(idVeh, {
      id_acceso: idAcc,
      id_vehiculo: idVeh,
      fecha: fecha || '',
      hora_entrada: horaEntrada || '',
      hora_salida: null,
      estatus_acceso: estatusAcc || 'permitido',
    });
  }

  for (const [idVeh, placas, marca, modelo, color, estatusAcceso, idEmp] of snapshot.veh || []) {
    const entry: IndexedVehicleEntry = {
      vehiculo: {
        id_vehiculo: idVeh,
        placas: (placas || '').toUpperCase().trim(),
        marca: marca || '',
        modelo: modelo || '',
        color: color || '',
        estatus_acceso: estatusAcceso || 'permitido',
        id_empresa: idEmp || 1,
      },
      corbatin: null,
      empresaNombre: empresaMap.get(idEmp) || 'Empresa Registrada HOA',
      sancionesActivas: sancionesByVeh.get(idVeh) || [],
      ultimoAcceso: accesoByVeh.get(idVeh) || null,
    };
    byVehicleId.set(idVeh, entry);
    if (entry.vehiculo.placas && entry.vehiculo.placas !== 'S/P') {
      const cleanP = entry.vehiculo.placas.replace(/[-_ ]/g, '');
      if (cleanP) byCleanPlate.set(cleanP, entry);
    }
  }

  for (const [idCor, idVeh, numero, estatus] of snapshot.cor || []) {
    const numStr = String(numero || '').trim();
    const existing = byVehicleId.get(idVeh);
    if (existing) {
      existing.corbatin = {
        id_corbatin: idCor,
        id_vehiculo: idVeh,
        numero: numStr,
        estatus: estatus || 'activo',
      };
      if (numStr) {
        const numericOnly = numStr.replace(/\D/g, '');
        byCorbatinNum.set(numStr.toUpperCase(), existing);
        if (numericOnly) byCorbatinNum.set(String(parseInt(numericOnly, 10)), existing);
      }
    } else if (numStr) {
      const orphanEntry: IndexedVehicleEntry = {
        vehiculo: {
          id_vehiculo: idVeh || 0,
          placas: '',
          marca: `Corbatín Nº ${numStr}`,
          modelo: '',
          color: '',
          estatus_acceso: 'permitido',
          id_empresa: 1,
        },
        corbatin: {
          id_corbatin: idCor,
          id_vehiculo: idVeh || 0,
          numero: numStr,
          estatus: estatus || 'activo',
        },
        empresaNombre: 'Empresa Registrada HOA',
        sancionesActivas: [],
        ultimoAcceso: accesoByVeh.get(idVeh || 0) || null,
      };
      const numericOnly = numStr.replace(/\D/g, '');
      byCorbatinNum.set(numStr.toUpperCase(), orphanEntry);
      if (numericOnly) byCorbatinNum.set(String(parseInt(numericOnly, 10)), orphanEntry);
    }
  }

  memoryIndexLoaded = true;
}

/**
 * Carga en RAM el archivo local más reciente encontrado en la ruta fija del dispositivo (sin red).
 */
export async function ensurePatrolSnapshotLoaded(): Promise<PatrolSnapshotMeta | null> {
  const meta = await readLocalMeta();
  const latest = await readLatestLocalSnapshot();
  if (!latest) return meta;

  hydrateMemoryIndex(latest.snapshot);

  if (meta && meta.version === latest.snapshot.tag) {
    return meta;
  }

  return {
    version: latest.snapshot.tag || 'local',
    updatedAt: latest.snapshot.ts || meta?.updatedAt || new Date().toISOString(),
    lastCheckedAt: meta?.lastCheckedAt || new Date().toISOString(),
    vehicleCount: latest.snapshot.veh.length,
    corbatinCount: latest.snapshot.cor.length,
    activeSanctionCount: latest.snapshot.san.length,
    byteSize: latest.byteSize,
    etags: meta?.etags,
  };
}

async function fetchWithEtag(
  baseUrl: string,
  endpoint: string,
  token: string | null,
  previousEtag?: string
): Promise<{ status: number; etag?: string; data?: any[] }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (previousEtag) {
      headers['If-None-Match'] = previousEtag;
    }

    const res = await fetch(`${baseUrl}${endpoint}`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    const etag = res.headers.get('etag') || undefined;
    if (res.status === 304) {
      return { status: 304, etag: etag || previousEtag };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} en ${endpoint}`);
    }
    const json = await res.json();
    const list = Array.isArray(json)
      ? json
      : Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json?.accesos)
          ? json.accesos
          : Array.isArray(json?.vehiculos)
            ? json.vehiculos
            : Array.isArray(json?.corbatines)
              ? json.corbatines
              : Array.isArray(json?.sanciones)
                ? json.sanciones
                : Array.isArray(json?.rows)
                  ? json.rows
                  : [];
    return { status: res.status, etag, data: list };
  } finally {
    clearTimeout(timeout);
  }
}

function buildCompactSnapshot(
  vehList: any[],
  corList: any[],
  sanList: any[],
  bitacoraList: any[],
  versionTag: string
): CompactPatrolSnapshot {
  const empMap = new Map<number, string>();
  const vehMap = new Map<number, CompactPatrolSnapshot['veh'][number]>();

  for (const v of vehList) {
    const idVeh = Number(v.id_vehiculo);
    if (!idVeh) continue;
    const idEmp = Number(v.id_empresa || v.empresa?.id_empresa || 1);
    const empName = v.empresa?.razon_social || v.empresa?.nombre || v.empresa_nombre || v.empresaNombre;
    if (empName) empMap.set(idEmp, String(empName));

    vehMap.set(idVeh, [
      idVeh,
      String(v.placas || '').toUpperCase().trim(),
      String(v.marca || ''),
      String(v.modelo || ''),
      String(v.color || ''),
      String(v.estatus_acceso || 'permitido').toLowerCase(),
      idEmp,
    ]);
  }

  const cor: CompactPatrolSnapshot['cor'] = [];
  const corToVehMap = new Map<number, number>();
  for (const c of corList) {
    const idCor = Number(c.id_corbatin);
    const v = c.vehiculo || {};
    const idVeh = Number(c.id_vehiculo || v.id_vehiculo || 0);
    if (idCor && idVeh) corToVehMap.set(idCor, idVeh);
    const numStr = c.numero !== undefined && c.numero !== null ? String(c.numero) : '';
    const empName = c.empresa_nombre || c.empresaNombre || v.empresa?.razon_social || v.empresa?.nombre;
    const idEmp = Number(v.id_empresa || c.id_empresa || 1);
    if (empName && !empMap.has(idEmp)) empMap.set(idEmp, String(empName));

    if (idVeh > 0 && !vehMap.has(idVeh) && (v.placas || c.placasAsignadas || v.marca)) {
      vehMap.set(idVeh, [
        idVeh,
        String(v.placas || c.placasAsignadas || '').toUpperCase().trim(),
        String(v.marca || ''),
        String(v.modelo || ''),
        String(v.color || ''),
        String(v.estatus_acceso || 'permitido').toLowerCase(),
        idEmp,
      ]);
    }

    if (idCor || numStr) {
      cor.push([idCor || 0, idVeh, numStr, String(c.estatus || 'activo').toLowerCase()]);
    }
  }

  const san: CompactPatrolSnapshot['san'] = [];
  for (const s of sanList) {
    const est = String(s.estatus || 'activa').toLowerCase();
    if (est !== 'activa') continue;
    const idSanc = Number(s.id_sancion);
    const idVeh = Number(s.id_vehiculo);
    if (!idVeh) continue;
    san.push([
      idSanc || 0,
      idVeh,
      Number(s.numero_reincidencia || 1),
      s.fecha_fin ? String(s.fecha_fin) : null,
      String(s.motivo || ''),
    ]);
  }

  // Conservar únicamente el último registro activo por vehículo que siga dentro del complejo
  const latestByVeh = new Map<number, any>();
  for (const b of bitacoraList) {
    const idCor = Number(b.id_corbatin || b.corbatin?.id_corbatin || 0);
    const idVeh = Number(b.id_vehiculo || b.vehiculo?.id_vehiculo || (idCor ? corToVehMap.get(idCor) : 0) || 0);
    if (!idVeh) continue;
    const prev = latestByVeh.get(idVeh);
    if (!prev || Number(b.id_acceso || 0) >= Number(prev.id_acceso || 0)) {
      latestByVeh.set(idVeh, { ...b, _resolvedVehId: idVeh });
    }
  }

  const acc: NonNullable<CompactPatrolSnapshot['acc']> = [];
  for (const [idVeh, b] of latestByVeh.entries()) {
    const estatusLower = String(b.estatus_acceso || '').toLowerCase();
    const horaEntradaRaw = String(b.hora_entrada || b.raw_hora_entrada || b.created_at || '').trim();
    const horaSalidaRaw = b.hora_salida && String(b.hora_salida).trim() !== 'null' ? String(b.hora_salida).trim() : '';
    const hasEntered = Boolean(horaEntradaRaw) && estatusLower !== 'denegado';
    const hasNotExited = !horaSalidaRaw && estatusLower !== 'salida';
    if (hasEntered && hasNotExited) {
      acc.push([
        Number(b.id_acceso || 0),
        idVeh,
        String(b.fecha || '').split('T')[0],
        horaEntradaRaw,
        estatusLower || 'permitido',
      ]);
    }
  }

  return {
    v: 1,
    tag: versionTag,
    ts: new Date().toISOString(),
    veh: Array.from(vehMap.values()),
    cor,
    emp: Array.from(empMap.entries()),
    san,
    acc,
  };
}

/**
 * Descarga manualmente los datos de recorridos al presionar el botón (ETag / 304 para mínimo egress).
 * La ruta de almacenamiento es fija e inmutable dentro del sandbox de la app.
 */
export async function syncLatestPatrolSnapshot(_options?: { force?: boolean }): Promise<SnapshotSyncResult> {
  if (isSnapshotSyncInProgress) {
    const meta = await readLocalMeta();
    return { updated: false, upToDate: false, offline: false, meta };
  }

  const online = await checkNetworkConnected();
  if (!online) {
    // En modo offline, busca únicamente entre los archivos del dispositivo y carga el más reciente
    const meta = await ensurePatrolSnapshotLoaded();
    return { updated: false, upToDate: false, offline: true, meta };
  }

  isSnapshotSyncInProgress = true;

  try {
    const [localMeta, fileExists, token] = await Promise.all([
      readLocalMeta(),
      hasLocalSnapshotFile(),
      AsyncStorage.getItem('hoa_mobile_token').catch(() => null),
    ]);

    const baseUrl = resolveSnapshotApiBaseUrl();
    const prevEtags = fileExists ? localMeta?.etags : undefined;

    const [vehRes, corRes, sanRes, bitRes] = await Promise.all([
      fetchWithEtag(baseUrl, '/vehiculos?limit=2000', token, prevEtags?.vehiculos),
      fetchWithEtag(baseUrl, '/corbatines?limit=2000', token, prevEtags?.corbatines),
      fetchWithEtag(baseUrl, '/sanciones?estatus=activa&limit=1000', token, prevEtags?.sanciones).catch(() => ({
        status: 200,
        etag: prevEtags?.sanciones,
        data: [] as any[],
      })),
      fetchWithEtag(baseUrl, '/bitacora?limit=500', token, prevEtags?.bitacora).catch(() => ({
        status: 200,
        etag: prevEtags?.bitacora,
        data: [] as any[],
      })),
    ]);

    const allNotModified =
      fileExists &&
      vehRes.status === 304 &&
      corRes.status === 304 &&
      sanRes.status === 304 &&
      bitRes.status === 304;

    if (allNotModified && localMeta) {
      const refreshedMeta: PatrolSnapshotMeta = {
        ...localMeta,
        lastCheckedAt: new Date().toISOString(),
      };
      await writeLocalMeta(refreshedMeta);
      await ensurePatrolSnapshotLoaded();
      return { updated: false, upToDate: true, offline: false, meta: refreshedMeta };
    }

    // Si algún endpoint devolvió 304 y otro 200, re-pedir el que dio 304 sin ETag para ensamblar completo
    const [vehData, corData, sanData, bitData] = await Promise.all([
      vehRes.data !== undefined
        ? Promise.resolve(vehRes.data)
        : fetchWithEtag(baseUrl, '/vehiculos?limit=2000', token).then((r) => r.data || []),
      corRes.data !== undefined
        ? Promise.resolve(corRes.data)
        : fetchWithEtag(baseUrl, '/corbatines?limit=2000', token).then((r) => r.data || []),
      sanRes.data !== undefined
        ? Promise.resolve(sanRes.data)
        : fetchWithEtag(baseUrl, '/sanciones?estatus=activa&limit=1000', token)
            .then((r) => r.data || [])
            .catch(() => []),
      bitRes.data !== undefined
        ? Promise.resolve(bitRes.data)
        : fetchWithEtag(baseUrl, '/bitacora?limit=500', token)
            .then((r) => r.data || [])
            .catch(() => []),
    ]);

    const versionTag = `api_${vehRes.etag || vehData.length}_${corRes.etag || corData.length}_${sanRes.etag || sanData.length}_${bitRes.etag || bitData.length}`;
    const snapshot = buildCompactSnapshot(vehData, corData, sanData, bitData, versionTag);
    const serialized = JSON.stringify(snapshot);

    await writeLocalSnapshotAtomic(serialized);
    hydrateMemoryIndex(snapshot);

    const nowIso = new Date().toISOString();
    const newMeta: PatrolSnapshotMeta = {
      version: versionTag,
      updatedAt: nowIso,
      lastCheckedAt: nowIso,
      vehicleCount: snapshot.veh.length,
      corbatinCount: snapshot.cor.length,
      activeSanctionCount: snapshot.san.length,
      byteSize: serialized.length,
      etags: {
        vehiculos: vehRes.etag,
        corbatines: corRes.etag,
        sanciones: sanRes.etag,
        bitacora: bitRes.etag,
      },
    };
    await writeLocalMeta(newMeta);

    return { updated: true, upToDate: true, offline: false, meta: newMeta };
  } catch (err: any) {
    console.warn('[OfflineSnapshot] Error sincronizando paquete offline:', err?.message || err);
    const fallbackMeta = await ensurePatrolSnapshotLoaded();
    return {
      updated: false,
      upToDate: false,
      offline: false,
      meta: fallbackMeta,
      error: err?.message || 'Error al descargar datos offline',
    };
  } finally {
    isSnapshotSyncInProgress = false;
  }
}

/**
 * Busca un vehículo o corbatín en el índice en memoria del snapshot local.
 * Devuelve el formato esperado por ScannerScreen o null si no existe en el snapshot.
 */
export async function searchPatrolSnapshot(query: string): Promise<any | null> {
  const clean = (query || '').trim();
  if (!clean) return null;

  if (!memoryIndexLoaded) {
    await ensurePatrolSnapshotLoaded();
  }
  if (byVehicleId.size === 0 && byCorbatinNum.size === 0 && byCleanPlate.size === 0) {
    return null;
  }

  const numMatch = clean.match(/\d+/);
  const targetNum = numMatch ? String(parseInt(numMatch[0], 10)) : null;
  const cleanPlate = clean.toUpperCase().replace(/[-_ ]/g, '');

  let found: IndexedVehicleEntry | undefined;

  if (targetNum && byCorbatinNum.has(targetNum)) {
    found = byCorbatinNum.get(targetNum);
  } else if (byCorbatinNum.has(clean.toUpperCase())) {
    found = byCorbatinNum.get(clean.toUpperCase());
  } else if (cleanPlate && byCleanPlate.has(cleanPlate)) {
    found = byCleanPlate.get(cleanPlate);
  } else if (cleanPlate) {
    for (const [plateKey, entry] of byCleanPlate.entries()) {
      if (plateKey.includes(cleanPlate) || cleanPlate.includes(plateKey)) {
        found = entry;
        break;
      }
    }
  }

  if (!found) return null;

  return {
    corbatin: found.corbatin
      ? {
          id_corbatin: found.corbatin.id_corbatin,
          numero: Number(found.corbatin.numero) || found.corbatin.numero,
          estatus: found.corbatin.estatus,
          id_empresa: found.vehiculo.id_empresa,
          id_vehiculo: found.vehiculo.id_vehiculo,
        }
      : null,
    vehiculo: {
      id_vehiculo: found.vehiculo.id_vehiculo,
      placas: found.vehiculo.placas,
      marca: found.vehiculo.marca,
      modelo: found.vehiculo.modelo,
      color: found.vehiculo.color,
      foto_url: null,
      id_empresa: found.vehiculo.id_empresa,
      estatus_acceso: found.vehiculo.estatus_acceso,
    },
    empresa: {
      id_empresa: found.vehiculo.id_empresa,
      razon_social: found.empresaNombre,
      nombre: found.empresaNombre,
    },
    sancionesActivas: found.sancionesActivas,
    totalInfracciones: found.sancionesActivas.length,
    ultimoAcceso: found.ultimoAcceso,
    isOfflineData: true,
  };
}
