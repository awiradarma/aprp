import "server-only";
import * as admin from "firebase-admin";
import { toDate } from "@/lib/types";

export interface MockDocSnapshot<T = Record<string, unknown>> {
    id: string;
    exists: boolean;
    ref: MockDocRef;
    data: () => T | undefined;
}

export interface MockQuerySnapshot<T = Record<string, unknown>> {
    empty: boolean;
    docs: MockDocSnapshot<T>[];
    size: number;
}

export interface MockCountSnapshot {
    data: () => { count: number };
}

export interface MockDocRef {
    id: string;
    path: string;
    _colName: string;
    set: (data: Record<string, unknown>, options?: { merge?: boolean }) => Promise<void>;
    get: () => Promise<MockDocSnapshot>;
    update: (data: Record<string, unknown>) => Promise<void>;
    delete: () => Promise<void>;
}

export interface MockQuery {
    where: (field: string, op: string, value: unknown) => MockQuery;
    orderBy: (field: string, direction?: "asc" | "desc") => MockQuery;
    limit: (n: number) => MockQuery;
    startAfter: (cursor: unknown) => MockQuery;
    get: () => Promise<MockQuerySnapshot>;
    count: () => { get: () => Promise<MockCountSnapshot> };
}

export interface MockCollectionRef extends MockQuery {
    doc: (docId: string) => MockDocRef;
}

export interface MockWriteBatch {
    set: (docRef: MockDocRef, data: Record<string, unknown>, options?: { merge?: boolean }) => void;
    update: (docRef: MockDocRef, data: Record<string, unknown>) => void;
    delete: (docRef: MockDocRef) => void;
    commit: () => Promise<void>;
}

export interface MockTransaction {
    get: (docRef: MockDocRef) => Promise<MockDocSnapshot>;
    set: (docRef: MockDocRef, data: Record<string, unknown>, options?: { merge?: boolean }) => MockTransaction;
    update: (docRef: MockDocRef, data: Record<string, unknown>) => MockTransaction;
    delete: (docRef: MockDocRef) => MockTransaction;
}

export interface DbLike {
    collection: (colName: string) => MockCollectionRef;
    batch: () => MockWriteBatch;
    getAll: (...docRefs: MockDocRef[]) => Promise<MockDocSnapshot[]>;
    runTransaction: <T>(updateFunction: (tx: MockTransaction) => Promise<T>) => Promise<T>;
}

interface IncrementSentinel {
    _isIncrement: true;
    value: number;
}

interface ArrayUnionSentinel {
    _isArrayUnion: true;
    elements: unknown[];
}

function isIncrementSentinel(v: unknown): v is IncrementSentinel {
    return typeof v === "object" && v !== null && "_isIncrement" in v && (v as IncrementSentinel)._isIncrement === true;
}

function isArrayUnionSentinel(v: unknown): v is ArrayUnionSentinel {
    return typeof v === "object" && v !== null && "_isArrayUnion" in v && (v as ArrayUnionSentinel)._isArrayUnion === true;
}

function cloneData<T>(value: T): T {
    if (value === null || value === undefined || typeof value !== "object") {
        return value;
    }
    if (value instanceof Date) {
        return new Date(value.getTime()) as unknown as T;
    }
    if (Array.isArray(value)) {
        return value.map((item) => cloneData(item)) as unknown as T;
    }
    const copy: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        copy[k] = cloneData(v);
    }
    return copy as T;
}

function getNestedValue(obj: Record<string, unknown>, field: string): unknown {
    if (!field.includes(".")) return obj[field];
    const parts = field.split(".");
    let current: unknown = obj;
    for (const part of parts) {
        if (current && typeof current === "object" && part in (current as Record<string, unknown>)) {
            current = (current as Record<string, unknown>)[part];
        } else {
            return undefined;
        }
    }
    return current;
}

function setNestedValue(obj: Record<string, unknown>, field: string, value: unknown): void {
    if (!field.includes(".")) {
        applyFieldValue(obj, field, value);
        return;
    }
    const parts = field.split(".");
    let current = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i];
        const next = current[part];
        if (!next || typeof next !== "object" || Array.isArray(next)) {
            current[part] = {};
        } else {
            current[part] = { ...(next as Record<string, unknown>) };
        }
        current = current[part] as Record<string, unknown>;
    }
    applyFieldValue(current, parts[parts.length - 1], value);
}

function applyFieldValue(target: Record<string, unknown>, key: string, value: unknown): void {
    if (isIncrementSentinel(value)) {
        const prev = typeof target[key] === "number" ? (target[key] as number) : 0;
        target[key] = prev + value.value;
    } else if (isArrayUnionSentinel(value)) {
        const prev = Array.isArray(target[key]) ? [...(target[key] as unknown[])] : [];
        for (const item of value.elements) {
            const serialized = JSON.stringify(item);
            if (!prev.some((existing) => JSON.stringify(existing) === serialized)) {
                prev.push(cloneData(item));
            }
        }
        target[key] = prev;
    } else {
        target[key] = cloneData(value);
    }
}

function normalizeComparable(val: unknown): number | string | boolean | null | undefined {
    if (val instanceof Date) return val.getTime();
    if (val && typeof val === "object" && "toDate" in val && typeof (val as { toDate: () => Date }).toDate === "function") {
        return (val as { toDate: () => Date }).toDate().getTime();
    }
    if (typeof val === "number" || typeof val === "string" || typeof val === "boolean" || val === null || val === undefined) {
        return val;
    }
    return String(val);
}

function compareValues(a: unknown, b: unknown): number {
    const na = normalizeComparable(a);
    const nb = normalizeComparable(b);
    if (na === nb) return 0;
    if (na === undefined || na === null) return -1;
    if (nb === undefined || nb === null) return 1;
    if (typeof na === "number" && typeof nb === "number") return na - nb;
    return String(na).localeCompare(String(nb));
}

function matchesFilter(actual: unknown, op: string, expected: unknown): boolean {
    const na = normalizeComparable(actual);
    const ne = normalizeComparable(expected);
    switch (op) {
        case "==":
            return na === ne;
        case "!=":
            return na !== ne;
        case ">":
            return na !== undefined && na !== null && ne !== undefined && ne !== null && na > ne;
        case ">=":
            return na !== undefined && na !== null && ne !== undefined && ne !== null && na >= ne;
        case "<":
            return na !== undefined && na !== null && ne !== undefined && ne !== null && na < ne;
        case "<=":
            return na !== undefined && na !== null && ne !== undefined && ne !== null && na <= ne;
        default:
            return false;
    }
}

type MockStore = Record<string, Record<string, Record<string, unknown>>>;

const globalForMock = globalThis as typeof globalThis & { __mockDbData?: MockStore };

function getStore(): MockStore {
    if (!globalForMock.__mockDbData) {
        globalForMock.__mockDbData = {
            prayers: {},
            users: {},
            user_intercessions: {},
            admin_config: {},
            rate_limits: {},
        };
    }
    return globalForMock.__mockDbData;
}

export function resetMockDb(): void {
    globalForMock.__mockDbData = {
        prayers: {},
        users: {},
        user_intercessions: {},
        admin_config: {},
        rate_limits: {},
    };
}

function createDocRef(colName: string, docId: string): MockDocRef {
    const ref: MockDocRef = {
        id: docId,
        path: `${colName}/${docId}`,
        _colName: colName,
        set: async (data, options) => {
            const store = getStore();
            if (!store[colName]) store[colName] = {};
            if (options?.merge && store[colName][docId]) {
                const merged = cloneData(store[colName][docId]);
                for (const [k, v] of Object.entries(data)) {
                    setNestedValue(merged, k, v);
                }
                store[colName][docId] = merged;
            } else {
                const fresh: Record<string, unknown> = {};
                for (const [k, v] of Object.entries(data)) {
                    setNestedValue(fresh, k, v);
                }
                store[colName][docId] = fresh;
            }
        },
        get: async () => {
            const store = getStore();
            const raw = store[colName]?.[docId];
            return {
                id: docId,
                exists: raw !== undefined,
                ref,
                data: () => (raw !== undefined ? cloneData(raw) : undefined),
            };
        },
        update: async (data) => {
            const store = getStore();
            const existing = store[colName]?.[docId];
            if (!existing) {
                throw new Error(`No document to update: ${colName}/${docId}`);
            }
            const updated = cloneData(existing);
            for (const [key, val] of Object.entries(data)) {
                setNestedValue(updated, key, val);
            }
            store[colName][docId] = updated;
        },
        delete: async () => {
            const store = getStore();
            if (store[colName]) {
                delete store[colName][docId];
            }
        },
    };
    return ref;
}

interface QuerySpec {
    colName: string;
    filters: Array<{ field: string; op: string; value: unknown }>;
    order?: { field: string; direction: "asc" | "desc" };
    limitCount?: number;
    cursorValue?: unknown;
}

function createQuery(spec: QuerySpec): MockQuery {
    const execute = (): MockDocSnapshot[] => {
        const store = getStore();
        const colData = store[spec.colName] || {};
        let entries = Object.entries(colData).filter(([, docData]) =>
            spec.filters.every((f) => matchesFilter(getNestedValue(docData, f.field), f.op, f.value))
        );

        if (spec.order) {
            const { field, direction } = spec.order;
            entries.sort(([, a], [, b]) => {
                const cmp = compareValues(getNestedValue(a, field), getNestedValue(b, field));
                return direction === "desc" ? -cmp : cmp;
            });

            if (spec.cursorValue !== undefined) {
                const cursorComparable =
                    spec.cursorValue instanceof Date
                        ? spec.cursorValue.getTime()
                        : normalizeComparable(spec.cursorValue);
                entries = entries.filter(([, docData]) => {
                    const val = normalizeComparable(getNestedValue(docData, field));
                    if (val === undefined || val === null || cursorComparable === undefined || cursorComparable === null) {
                        return false;
                    }
                    return direction === "desc" ? val < cursorComparable : val > cursorComparable;
                });
            }
        }

        if (spec.limitCount !== undefined) {
            entries = entries.slice(0, spec.limitCount);
        }

        return entries.map(([docId, docData]) => ({
            id: docId,
            exists: true,
            ref: createDocRef(spec.colName, docId),
            data: () => cloneData(docData),
        }));
    };

    return {
        where: (field, op, value) =>
            createQuery({
                ...spec,
                filters: [...spec.filters, { field, op, value }],
            }),
        orderBy: (field, direction = "asc") =>
            createQuery({
                ...spec,
                order: { field, direction },
            }),
        limit: (n) =>
            createQuery({
                ...spec,
                limitCount: n,
            }),
        startAfter: (cursor) =>
            createQuery({
                ...spec,
                cursorValue: cursor instanceof Date ? cursor : toDate(cursor as Date),
            }),
        get: async () => {
            const docs = execute();
            return {
                empty: docs.length === 0,
                docs,
                size: docs.length,
            };
        },
        count: () => ({
            get: async () => ({
                data: () => ({ count: execute().length }),
            }),
        }),
    };
}

export const mockDb: DbLike = {
    collection: (colName: string) => {
        const baseQuery = createQuery({ colName, filters: [] });
        return {
            ...baseQuery,
            doc: (docId: string) => createDocRef(colName, docId),
        };
    },
    batch: () => {
        const operations: Array<() => Promise<void>> = [];
        return {
            set: (docRef, data, options) => {
                operations.push(() => docRef.set(data, options));
            },
            update: (docRef, data) => {
                operations.push(() => docRef.update(data));
            },
            delete: (docRef) => {
                operations.push(() => docRef.delete());
            },
            commit: async () => {
                for (const op of operations) {
                    await op();
                }
            },
        };
    },
    getAll: async (...docRefs: MockDocRef[]) => {
        return Promise.all(docRefs.map((ref) => ref.get()));
    },
    runTransaction: async <T>(updateFunction: (tx: MockTransaction) => Promise<T>): Promise<T> => {
        const staged: Array<() => Promise<void>> = [];
        const tx: MockTransaction = {
            get: (docRef) => docRef.get(),
            set: (docRef, data, options) => {
                staged.push(() => docRef.set(data, options));
                return tx;
            },
            update: (docRef, data) => {
                staged.push(() => docRef.update(data));
                return tx;
            },
            delete: (docRef) => {
                staged.push(() => docRef.delete());
                return tx;
            },
        };
        const result = await updateFunction(tx);
        for (const op of staged) {
            await op();
        }
        return result;
    },
};

const firebaseProjectId =
    process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const firebaseClientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const firebasePrivateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

const isTestEnv = process.env.NODE_ENV === "test" || Boolean(process.env.VITEST);

let customInitApp: admin.app.App | null = null;

if (!isTestEnv) {
    if (!admin.apps.length) {
        if (firebaseProjectId && firebaseClientEmail && firebasePrivateKey) {
            try {
                customInitApp = admin.initializeApp({
                    credential: admin.credential.cert({
                        projectId: firebaseProjectId,
                        clientEmail: firebaseClientEmail,
                        privateKey: firebasePrivateKey,
                    }),
                });
            } catch (error) {
                console.error("Firebase admin initialization error", error);
                if (process.env.NODE_ENV === "production" && process.env.ALLOW_MOCK_DB !== "true") {
                    throw error;
                }
            }
        } else if (process.env.NODE_ENV === "production" && process.env.ALLOW_MOCK_DB !== "true") {
            throw new Error(
                "Missing required Firebase Admin credentials in production (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY)."
            );
        }
    } else {
        customInitApp = admin.app();
    }
}

export const isFirebaseInitialized = customInitApp !== null;

export const adminDb: DbLike = customInitApp
    ? (customInitApp.firestore() as unknown as DbLike)
    : mockDb;

export const FieldValue = customInitApp
    ? admin.firestore.FieldValue
    : {
          increment: (n: number): IncrementSentinel => ({ _isIncrement: true, value: n }),
          arrayUnion: (...elements: unknown[]): ArrayUnionSentinel => ({
              _isArrayUnion: true,
              elements,
          }),
      };
