-- FWIOS E8.17: production private STORAGE FOUNDATION for a controlled recovery test.
-- User approved creating a durable drawing_journal + workspace_lease in Prod.
-- NO writer RPC, triggers, scheduler, provider calls, chart mutations or trading.
-- By design, service_role/anon/authenticated/PUBLIC cannot use these tables.
-- This migration does NOT authorize chart writers, canary ADD, or automation.
CREATE SCHEMA fwios_chart_internal AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA fwios_chart_internal FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE fwios_chart_internal.drawing_journal (
    event_key text PRIMARY KEY,
    workspace_id text NOT NULL,
    is_test boolean NOT NULL DEFAULT false,
    status text NOT NULL CHECK (status IN (
        'PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT','ABORTED','COMMITTED')),
    fence_token bigint NOT NULL CHECK (fence_token > 0),
    expected_workspace_version bigint NOT NULL CHECK (expected_workspace_version > 0),
    lease_expires_at timestamptz NOT NULL,
    chart_index smallint NOT NULL CHECK (chart_index IN (0,1)),
    agent_id text NOT NULL CHECK (length(agent_id) BETWEEN 8 AND 128),
    payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
    dispatched_at timestamptz,
    drawing_id text,
    confirmed_workspace_version bigint,
    incident_reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (workspace_id IN ('Bff6ymmQ','__FWIOS_RECOVERY_PROBE__')),
    CHECK (is_test = (workspace_id='__FWIOS_RECOVERY_PROBE__')),
    CHECK (is_test OR event_key ~
      '^Bff6ymmQ[|]BYBIT_SPOT[|]BTCUSDT[|](4H|1D)[|](4H|1D):[HL]:[0-9]{13}:BREAK$'),
    CHECK (status <> 'ABORTED' OR dispatched_at IS NULL),
    CHECK (status NOT IN ('ADD_DISPATCHED','UNKNOWN','COMMITTED') OR dispatched_at IS NOT NULL),
    CHECK (status <> 'COMMITTED' OR
      (drawing_id IS NOT NULL AND length(drawing_id) >= 8 AND
       confirmed_workspace_version > expected_workspace_version))
);

-- Core SQL uniqueness: at most one unresolved event per entire workspace,
-- including UNKNOWN after a lease expires. Never treat expiry as safe replay.
CREATE UNIQUE INDEX drawing_journal_one_unresolved_per_workspace
ON fwios_chart_internal.drawing_journal (workspace_id)
WHERE status IN ('PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT');

CREATE TABLE fwios_chart_internal.workspace_lease (
    workspace_id text PRIMARY KEY,
    is_test boolean NOT NULL DEFAULT false,
    fence_counter bigint NOT NULL DEFAULT 0 CHECK (fence_counter >= 0),
    active_event_key text,
    lease_state text NOT NULL DEFAULT 'IDLE' CHECK (lease_state IN (
      'IDLE','PENDING','ADD_DISPATCHED','UNKNOWN','CONFLICT')),
    lease_expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (workspace_id IN ('Bff6ymmQ','__FWIOS_RECOVERY_PROBE__')),
    CHECK (is_test = (workspace_id='__FWIOS_RECOVERY_PROBE__')),
    CHECK (
      (lease_state='IDLE' AND active_event_key IS NULL AND lease_expires_at IS NULL)
      OR
      (lease_state<>'IDLE' AND active_event_key IS NOT NULL AND lease_expires_at IS NOT NULL)
    )
);

ALTER TABLE fwios_chart_internal.drawing_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE fwios_chart_internal.drawing_journal FORCE ROW LEVEL SECURITY;
ALTER TABLE fwios_chart_internal.workspace_lease ENABLE ROW LEVEL SECURITY;
ALTER TABLE fwios_chart_internal.workspace_lease FORCE ROW LEVEL SECURITY;

-- Deny access to all user/client/API roles, including Supabase service_role.
-- No grants at all are added for a writer. Tests run with SQL operator role
-- against only is_test=true, workspace_id='__FWIOS_RECOVERY_PROBE__'.
REVOKE ALL ON ALL TABLES IN SCHEMA fwios_chart_internal
FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SCHEMA fwios_chart_internal
FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON SCHEMA fwios_chart_internal IS
 'FWIOS chart recovery private storage, writer disabled; not exposed through Data API';
COMMENT ON TABLE fwios_chart_internal.drawing_journal IS
 'Append evidence journal; no runtime writer grants. is_test rows must not be treated as provider receipts';
COMMENT ON TABLE fwios_chart_internal.workspace_lease IS
 'Workspace-wide monotonically fenced lease store. No autonomous lease release or scheduler';

-- No production writer/reserve/commit functions or privileges in this migration.
-- Transition guards, atomic reserve API, crash-recovery state machine, and
-- provider receipt/canary remain separate BLOCKED release gates.
