import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  MeasurementRow,
  MeasurementTableRecord,
  PatternCategory,
  PatternPiece,
  PatternProjectRecord,
  PatternVersionRecord,
  PlanTier,
  SizeCode,
} from '../types/pattern';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { generateThumbnailSvg, uid } from './vectorEngine';

function tsToIso(val: unknown): string | undefined {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return undefined;
}

/**
 * Strips `undefined` values recursively so Firestore native map writes never reject.
 */
function stripUndefined<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return obj;
}

export async function ensureUserProfile(planHint: PlanTier = 'free'): Promise<PlanTier> {
  const user = auth.currentUser;
  if (!user) return 'free';
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return (data.plan as PlanTier) || 'free';
    }
    await setDoc(ref, {
      uid: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'Modelista').slice(0, 120),
      email: (user.email || '').slice(0, 200),
      plan: planHint,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return planHint;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPlan(plan: PlanTier): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const path = `users/${user.uid}`;
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      plan,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listUserProjects(): Promise<PatternProjectRecord[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const path = 'projects';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', user.uid),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: data.ownerId,
        name: data.name,
        category: data.category as PatternCategory,
        sizeLabel: data.sizeLabel as SizeCode,
        notes: data.notes || '',
        pieceCount: data.pieceCount ?? (data.pieces?.length || 0),
        versionNumber: data.versionNumber ?? 1,
        thumbnailSvg: data.thumbnailSvg || '',
        pieces: (data.pieces || []) as PatternPiece[],
        gradingSizes: (data.gradingSizes || ['PP', 'P', 'M', 'G', 'GG']) as SizeCode[],
        createdAt: tsToIso(data.createdAt),
        updatedAt: tsToIso(data.updatedAt),
      };
    });
  } catch (error) {
    // Fallback without orderBy if composite index is still building
    try {
      const qFallback = query(
        collection(db, path),
        where('ownerId', '==', user.uid),
        limit(100)
      );
      const snap = await getDocs(qFallback);
      const items = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: data.ownerId,
          name: data.name,
          category: data.category as PatternCategory,
          sizeLabel: data.sizeLabel as SizeCode,
          notes: data.notes || '',
          pieceCount: data.pieceCount ?? (data.pieces?.length || 0),
          versionNumber: data.versionNumber ?? 1,
          thumbnailSvg: data.thumbnailSvg || '',
          pieces: (data.pieces || []) as PatternPiece[],
          gradingSizes: (data.gradingSizes || ['PP', 'P', 'M', 'G', 'GG']) as SizeCode[],
          createdAt: tsToIso(data.createdAt),
          updatedAt: tsToIso(data.updatedAt),
        };
      });
      return items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, path);
    }
  }
}

export async function saveProjectToCloud(
  project: Omit<PatternProjectRecord, 'ownerId' | 'thumbnailSvg'>,
  isNew: boolean,
  versionLabel?: string
): Promise<PatternProjectRecord> {
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login para salvar seus moldes na nuvem.');

  const safeId = isNew || !project.id ? uid('proj').replace(/[^a-zA-Z0-9_-]/g, '') : project.id;
  const path = `projects/${safeId}`;
  const cleanPieces = stripUndefined(project.pieces.slice(0, 40));
  const thumb = generateThumbnailSvg(cleanPieces).slice(0, 31500);
  const nextVersion = isNew ? 1 : Math.min(9999, (project.versionNumber || 1) + 1);

  try {
    const ref = doc(db, 'projects', safeId);
    if (isNew) {
      await setDoc(ref, {
        ownerId: user.uid,
        name: project.name.trim().slice(0, 140) || 'Molde sem título',
        category: project.category,
        sizeLabel: (project.sizeLabel || 'M').slice(0, 24),
        notes: (project.notes || '').slice(0, 1500),
        pieceCount: cleanPieces.length,
        versionNumber: 1,
        thumbnailSvg: thumb,
        pieces: cleanPieces,
        gradingSizes: (project.gradingSizes || ['PP', 'P', 'M', 'G', 'GG']).slice(0, 12),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: project.name.trim().slice(0, 140) || 'Molde sem título',
        category: project.category,
        sizeLabel: (project.sizeLabel || 'M').slice(0, 24),
        notes: (project.notes || '').slice(0, 1500),
        pieceCount: cleanPieces.length,
        versionNumber: nextVersion,
        thumbnailSvg: thumb,
        pieces: cleanPieces,
        gradingSizes: (project.gradingSizes || ['PP', 'P', 'M', 'G', 'GG']).slice(0, 12),
        updatedAt: serverTimestamp(),
      });
    }

    // Save snapshot version history
    const versionId = uid('ver').replace(/[^a-zA-Z0-9_-]/g, '');
    await setDoc(doc(db, 'projects', safeId, 'versions', versionId), {
      projectId: safeId,
      ownerId: user.uid,
      versionNumber: nextVersion,
      label: (versionLabel || `Versão ${nextVersion}`).slice(0, 120),
      pieces: cleanPieces,
      createdAt: serverTimestamp(),
    });

    return {
      ...project,
      id: safeId,
      ownerId: user.uid,
      pieceCount: cleanPieces.length,
      versionNumber: nextVersion,
      thumbnailSvg: thumb,
      pieces: cleanPieces,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function renameProjectInCloud(
  projectId: string,
  name: string,
  category: PatternCategory,
  sizeLabel: SizeCode,
  notes: string
): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await updateDoc(doc(db, 'projects', projectId), {
      name: name.trim().slice(0, 140) || 'Molde sem título',
      category,
      sizeLabel: (sizeLabel || 'M').slice(0, 24),
      notes: (notes || '').slice(0, 1500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProjectFromCloud(projectId: string): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listProjectVersions(projectId: string): Promise<PatternVersionRecord[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const path = `projects/${projectId}/versions`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'versions'),
      where('ownerId', '==', user.uid),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          projectId: data.projectId,
          ownerId: data.ownerId,
          versionNumber: data.versionNumber,
          label: data.label,
          pieces: (data.pieces || []) as PatternPiece[],
          createdAt: tsToIso(data.createdAt),
        };
      })
      .sort((a, b) => b.versionNumber - a.versionNumber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listMeasurementTables(): Promise<MeasurementTableRecord[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const path = 'measurementTables';
  try {
    const q = query(collection(db, path), where('ownerId', '==', user.uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: data.ownerId,
        name: data.name,
        description: data.description || '',
        unit: data.unit === 'mm' ? 'mm' : 'cm',
        rows: (data.rows || []) as MeasurementRow[],
        createdAt: tsToIso(data.createdAt),
        updatedAt: tsToIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveMeasurementTable(
  table: Omit<MeasurementTableRecord, 'ownerId'>,
  isNew: boolean
): Promise<MeasurementTableRecord> {
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login para salvar tabelas de medidas.');
  const safeId = isNew || !table.id ? uid('tbl').replace(/[^a-zA-Z0-9_-]/g, '') : table.id;
  const path = `measurementTables/${safeId}`;
  const cleanRows = stripUndefined(table.rows.slice(0, 25));

  try {
    const ref = doc(db, 'measurementTables', safeId);
    if (isNew) {
      await setDoc(ref, {
        ownerId: user.uid,
        name: table.name.trim().slice(0, 120) || 'Tabela de Medidas',
        description: (table.description || '').slice(0, 500),
        unit: table.unit,
        rows: cleanRows,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: table.name.trim().slice(0, 120) || 'Tabela de Medidas',
        description: (table.description || '').slice(0, 500),
        unit: table.unit,
        rows: cleanRows,
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ...table,
      id: safeId,
      ownerId: user.uid,
      rows: cleanRows,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteMeasurementTable(tableId: string): Promise<void> {
  const path = `measurementTables/${tableId}`;
  try {
    await deleteDoc(doc(db, 'measurementTables', tableId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
