// Shared 5-Phase Durable Object Drain & D1 Read-Only Reconciliation Protocol (Tahap 2X/2Y)
// States: ACTIVE -> DRAINING_INFLIGHT -> WAITING_FINAL_COMMIT -> VERIFYING_D1 -> DRAINED_CLEAN | DRAIN_DIRTY_ABORT | DRAIN_TIMEOUT
// During d1_read_only_drain, DOs ONLY read D1 (never execute INSERT/UPDATE/DELETE against DB_CORE).

import type { D1DatabaseLike } from "../money";

export type DrainState =
  | "ACTIVE"
  | "DRAINING_INFLIGHT"
  | "WAITING_FINAL_COMMIT"
  | "VERIFYING_D1"
  | "DRAINED_CLEAN"
  | "DRAIN_DIRTY_ABORT"
  | "DRAIN_TIMEOUT";

export interface DoPendingJournalItem {
  idempotencyKey: string;
  referenceId: string;
  status: "inflight" | "committed_in_do" | "verified_d1" | "dirty";
}

export interface DrainReport {
  doKind: string;
  doName: string;
  state: DrainState;
  inflightCount: number;
  unverifiedKeys: string[];
  d1FenceMode: string;
  reason?: string;
}

export class DoDrainController {
  private state: DrainState = "ACTIVE";
  private inflight = 0;

  constructor(
    private readonly sql: SqlStorage,
    private readonly doKind: string,
    private readonly doName: string,
  ) {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _do_drain_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        state TEXT NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS _do_pending_ops (
        idempotency_key TEXT PRIMARY KEY,
        reference_id TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL
      );
    `);
    const row = [...this.sql.exec(`SELECT state FROM _do_drain_meta WHERE id = 1`)][0] as
      | { state?: string }
      | undefined;
    if (row?.state) {
      this.state = row.state as DrainState;
    } else {
      this.sql.exec(`INSERT INTO _do_drain_meta (id, state, updated_at_ms) VALUES (1, 'ACTIVE', ?)`, Date.now());
    }
  }

  getState(): DrainState {
    return this.state;
  }

  assertWritable(): void {
    if (this.state !== "ACTIVE") {
      throw new Error(`ERR_DO_DRAINING:${this.doKind}:${this.state}`);
    }
  }

  beginInflight(idempotencyKey: string, referenceId: string): void {
    this.assertWritable();
    this.inflight++;
    this.sql.exec(
      `INSERT OR REPLACE INTO _do_pending_ops (idempotency_key, reference_id, status, created_at_ms)
       VALUES (?, ?, 'inflight', ?)`,
      idempotencyKey,
      referenceId,
      Date.now(),
    );
  }

  markCommittedInDo(idempotencyKey: string): void {
    this.sql.exec(
      `UPDATE _do_pending_ops SET status = 'committed_in_do' WHERE idempotency_key = ?`,
      idempotencyKey,
    );
  }

  endInflight(idempotencyKey?: string, keepDirtyOnFailure = false): void {
    if (this.inflight > 0) this.inflight--;
    if (idempotencyKey && !keepDirtyOnFailure) {
      this.sql.exec(
        `UPDATE _do_pending_ops SET status = CASE WHEN status = 'inflight' THEN 'verified_d1' ELSE status END WHERE idempotency_key = ?`,
        idempotencyKey,
      );
    }
  }

  markVerified(idempotencyKey: string): void {
    this.sql.exec(`DELETE FROM _do_pending_ops WHERE idempotency_key = ?`, idempotencyKey);
  }

  private setState(next: DrainState): void {
    this.state = next;
    this.sql.exec(`UPDATE _do_drain_meta SET state = ?, updated_at_ms = ? WHERE id = 1`, next, Date.now());
  }

  async enterDrainAndReconcile(
    dbCore: D1DatabaseLike | undefined,
    opts: { timeoutMs?: number } = {},
  ): Promise<DrainReport> {
    const deadline = Date.now() + (opts.timeoutMs ?? 4000);
    if (this.state === "ACTIVE") {
      this.setState("DRAINING_INFLIGHT");
    }

    while (this.inflight > 0 && Date.now() < deadline) {
      this.setState("WAITING_FINAL_COMMIT");
      await new Promise((r) => setTimeout(r, 25));
    }

    if (this.inflight > 0) {
      this.setState("DRAIN_TIMEOUT");
      return {
        doKind: this.doKind,
        doName: this.doName,
        state: this.state,
        inflightCount: this.inflight,
        unverifiedKeys: [],
        d1FenceMode: "unknown",
        reason: "Timed out waiting for inflight DO request to finish",
      };
    }

    this.setState("VERIFYING_D1");
    let d1FenceMode = "unknown";
    const pendingRows = [
      ...this.sql.exec(
        `SELECT idempotency_key, reference_id, status FROM _do_pending_ops WHERE status IN ('inflight', 'committed_in_do', 'dirty')`,
      ),
    ] as unknown as Array<{ idempotency_key: string; reference_id: string; status: string }>;

    const unverifiedKeys: string[] = [];

    if (dbCore) {
      try {
        const fenceRow = await dbCore
          .prepare(`SELECT mode FROM db_writer_fence WHERE id = 1`)
          .first<{ mode: string }>();
        d1FenceMode = String(fenceRow?.mode ?? "unknown");

        for (const p of pendingRows) {
          if (Date.now() >= deadline) {
            this.setState("DRAIN_TIMEOUT");
            return {
              doKind: this.doKind,
              doName: this.doName,
              state: this.state,
              inflightCount: 0,
              unverifiedKeys,
              d1FenceMode,
              reason: "Timed out during D1 read-only verification",
            };
          }
          // Strictly READ-ONLY against DB_CORE
          const reg = await dbCore
            .prepare(`SELECT idempotency_key, status FROM tx_idempotency_registry WHERE idempotency_key = ?`)
            .bind(p.idempotency_key)
            .first<{ idempotency_key: string; status: string }>();

          if (reg && reg.status === "committed") {
            this.sql.exec(`DELETE FROM _do_pending_ops WHERE idempotency_key = ?`, p.idempotency_key);
          } else {
            unverifiedKeys.push(p.idempotency_key);
          }
        }
      } catch (err) {
        this.setState("DRAIN_TIMEOUT");
        return {
          doKind: this.doKind,
          doName: this.doName,
          state: this.state,
          inflightCount: 0,
          unverifiedKeys: pendingRows.map((x) => x.idempotency_key),
          d1FenceMode,
          reason: `D1 verification failed: ${String(err instanceof Error ? err.message : err)}`,
        };
      }
    } else if (pendingRows.length > 0) {
      unverifiedKeys.push(...pendingRows.map((x) => x.idempotency_key));
    }

    if (unverifiedKeys.length > 0) {
      this.setState("DRAIN_DIRTY_ABORT");
      return {
        doKind: this.doKind,
        doName: this.doName,
        state: this.state,
        inflightCount: 0,
        unverifiedKeys,
        d1FenceMode,
        reason: "Uncommitted DO state does not match D1 committed registry",
      };
    }

    this.setState("DRAINED_CLEAN");
    return {
      doKind: this.doKind,
      doName: this.doName,
      state: this.state,
      inflightCount: 0,
      unverifiedKeys: [],
      d1FenceMode,
    };
  }
}
