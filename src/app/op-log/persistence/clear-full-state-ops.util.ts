import { isFullStateOpType } from '../core/operation.types';
import { FULL_STATE_OPS_META_KEY, STORE_NAMES } from './db-keys.const';
import {
  buildFullStateOpsMeta,
  FullStateOpRef,
  FullStateOpsMetaEntry,
} from './full-state-ops-meta';
import { OpLogTx } from './op-log-db-adapter';
import {
  getOpId,
  getStoredOpType,
  StoredOperationLogEntry,
} from './operation-log-store-rows';

/**
 * Deletes every tracked full-state op except `keepIds` and returns how many. Used by
 * both ways to take over another device's state: applying its full-state op, and
 * adopting its file snapshot.
 *
 * That includes rejected ones. A rejected full-state op blocks uploads until a newer
 * one supersedes it (`OperationLogUploadService._getRejectedFullStateBarrier`), so
 * keeping it while deleting the newer one would block them again.
 */
export const clearFullStateOpsExceptInTx = async (
  tx: OpLogTx,
  meta: FullStateOpsMetaEntry,
  keepIds: readonly string[],
): Promise<number> => {
  const keepIdSet = new Set(keepIds);
  const actualRefs = new Map(meta.refs.map((ref) => [ref.seq, ref]));
  // Older metadata rebuilds omitted already-rejected full-state rows in this
  // fork. At a destructive baseline replacement, discover these too.
  await tx.iterate<StoredOperationLogEntry>(STORE_NAMES.OPS, {}, (stored, key) => {
    if (typeof key === 'number' && isFullStateOpType(getStoredOpType(stored.op))) {
      actualRefs.set(key, { opId: getOpId(stored.op), seq: key });
    }
    return 'continue';
  });
  const keptRefs: FullStateOpRef[] = [];
  let deletedCount = 0;
  for (const ref of actualRefs.values()) {
    const stored = await tx.get<StoredOperationLogEntry>(STORE_NAMES.OPS, ref.seq);
    if (
      !stored ||
      getOpId(stored.op) !== ref.opId ||
      !isFullStateOpType(getStoredOpType(stored.op))
    ) {
      continue;
    }
    if (keepIdSet.has(ref.opId)) {
      keptRefs.push(ref);
    } else {
      await tx.delete(STORE_NAMES.OPS, ref.seq);
      deletedCount++;
    }
  }
  await tx.put(
    STORE_NAMES.META,
    buildFullStateOpsMeta(keptRefs),
    FULL_STATE_OPS_META_KEY,
  );
  return deletedCount;
};
