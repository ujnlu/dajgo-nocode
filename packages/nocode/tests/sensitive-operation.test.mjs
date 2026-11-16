import nodeTest from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { sharedFile, scratchDir, forgeFile, templateFile, tsxRuntimeRequire, tsxRuntimeRoot } from "./paths.mjs";
// 依赖从被测应用自己的树里来，只认 `NOCODE_TSX_RUNTIME`——没声明就整批跳过，不去环境里捡。
// 声明了却装不全仍然是配置错误：下面的 require 直接抛，不退化成 skip。
const require = tsxRuntimeRequire();
let build;
if (require) {
  ({ build } = require("esbuild"));
  require.resolve("@trpc/server");
  require.resolve("zod");
}
const test = (title, work) =>
  nodeTest(
    title,
    build
      ? {}
      : {
          skip: "Sensitive-operation runtime NOT VERIFIED: set NOCODE_TSX_RUNTIME to an installed app.",
        },
    work,
  );
const base = path.dirname(
  await sharedFile(
    "ProviderAdapters/local-sqlite/server/manus-domain/router.ts",
  ),
);
const { compileDomainPlan } = await import(
  await sharedFile("scripts/domain-plan.mjs")
);
const password = "SensitiveUniqueSentinel!2037";
function contract() {
  return {
    app: {
      name: "Operations",
      entities: [
        {
          name: "Parcel",
          primaryField: "name",
          stateField: "phase",
          fields: [
            { name: "name", type: "text" },
            { name: "note", type: "text" },
            {
              name: "phase",
              type: "status",
              options: ["open", "done", "cancelled"],
              transitions: [
                { from: ["open"], to: "done" },
                {
                  from: ["open", "done"],
                  to: "cancelled",
                  allowedRoles: ["role1"],
                  reauth: { kind: "password" },
                },
              ],
            },
            {
              name: "review",
              type: "status",
              options: ["pending", "revoked"],
              transitions: [
                { from: ["*"], to: "revoked", reauth: { kind: "password" } },
              ],
            },
          ],
        },
      ],
      actions: [
        {
          id: "cancel",
          entity: "Parcel",
          type: "update_status",
          statusField: "phase",
          statusValue: "cancelled",
        },
        {
          id: "sensitive-note",
          entity: "Parcel",
          reauth: { kind: "password" },
          workflowId: "note",
        },
        { id: "bypass", entity: "Parcel", workflowId: "bypass-flow" },
      ],
      workflows: [
        {
          id: "note",
          steps: [{ type: "update_record", values: { note: "changed" } }],
        },
        {
          id: "bypass-flow",
          steps: [{ type: "update_record", values: { phase: "cancelled" } }],
        },
      ],
      roles: [
        { id: "role1", access: "*" },
        {
          id: "role2",
          entities: {
            Parcel: {
              read: true,
              create: true,
              update: true,
              actions: true,
              transitions: true,
            },
          },
        },
      ],
    },
  };
}
async function fixture(configure = () => {}) {
  const dir = await scratchDir("sensitive-runtime-");
  process.env.APP_DATA_DIR = dir;
  delete process.env.VITEST;
  const plan = compileDomainPlan(contract());
  configure(plan);
  plan.evalAccess = {
    accounts: [
      { identifier: "one@example.test", role: "role1" },
      { identifier: "two@example.test", role: "role1" },
      { identifier: "staff@example.test", role: "role2" },
    ],
    passcode: password,
  };
  const stubs = {
    "./plan": `export const domainPlan=${JSON.stringify(plan)};`,
    "../_core/trpc": `import {initTRPC} from '@trpc/server';const t=initTRPC.create();export const publicProcedure=t.procedure;export const router=t.router;`,
    "./demo-seed":
      "export const ensureLocalInitialData=()=>{};export const refreshDemoIdentityIfStale=()=>{}; export const demoDefaultOwners=new Map(),demoPersonaSubjects=new Map(),demoPersonaTenants=new Map();",
    // 逐条对齐 `outbox-sweep.ts` 的真实导出。缺一个,esbuild 报
    // 「No matching export ... for import "sweepSoonFor"」—— 一条读起来像产品坏了的错,
    // 真相是这份桩落后于那个文件新增的导出。
    "./outbox-sweep":
      "export const startOutboxSweep=()=>{},stopOutboxSweep=()=>{},sweepOutbox=()=>{},"
      + "sweepSoonFor=()=>{},enqueueDueReminders=()=>{},enqueueThresholdReminders=()=>{},"
      + "resetPeriodicCompletions=()=>{};",
    "./scheduled-jobs": "export const startScheduledJobs=()=>{};",
  };
  stubs["./field-translation"] =
    'export const translateFieldText=()=>{throw new Error("unused translation")};';
  stubs["../../shared/recurrence"] =
    `export * from ${JSON.stringify(await templateFile("shared/recurrence.ts"))};`;
  const output = path.join(dir, "test.mjs");
  await build({
    stdin: {
      contents: `export {manusDomainRouter} from './router';export {domainRepository} from './repository';export {domainDatabase} from './database';export {businessRules} from './business-rules';export * from './eval-session';`,
      resolveDir: base,
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: output,
    nodePaths: [path.join(tsxRuntimeRoot(), "node_modules")],
    plugins: [
      {
        name: "fixture-plan",
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) =>
            stubs[a.path] ? { path: a.path, namespace: "fixture" } : undefined,
          );
          b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({
            contents: stubs[a.path],
            loader: "ts",
            resolveDir: base,
          }));
        },
      },
    ],
  });
  const m = await import(pathToFileURL(output));
  let n = 0;
  const caller = (session, user = null) =>
    m.manusDomainRouter.createCaller({
      req: {
        headers: { "x-manus-test-persona": session },
        socket: { remoteAddress: `source-${++n}` },
      },
      res: { setHeader() {} },
      user,
    });
  const login = async (identifier = "one@example.test", passcode = password) =>
    (await caller().evalSignIn({ identifier, passcode })).session;
  const session = await login(),
    api = caller(session),
    actor = m.resolveEvalSession(session);
  const create = () =>
    api.create({
      entity: "Parcel",
      data: { name: "parcel", phase: "open", review: "pending" },
    });
  const transition = (r, secret = password, key = crypto.randomUUID()) =>
    api.transition({
      entity: "Parcel",
      id: r.id,
      to: "cancelled",
      expectedVersion: r.version,
      idempotencyKey: key,
      ...(secret === null ? {} : { reauth: { password: secret } }),
    });
  const snapshot = () =>
    JSON.stringify(
      ["manus_records", "manus_audit", "manus_action_idempotency"].map((t) =>
        m.domainDatabase.prepare(`SELECT * FROM ${t}`).all(),
      ),
    );
  return {
    ...m,
    api,
    actor,
    caller,
    login,
    session,
    create,
    transition,
    snapshot,
    close: () => m.domainDatabase.close(),
  };
}
nodeTest(
  "compiler rejects invalid reauth policy on actions and transitions",
  () => {
    for (const policy of [
      null,
      true,
      {},
      [],
      { kind: "pin" },
      { kind: "password", password: "secret" },
    ])
      for (const location of ["edge", "action"]) {
        const c = contract();
        if (location === "edge")
          c.app.entities[0].fields[2].transitions[1].reauth = policy;
        else c.app.actions[0].reauth = policy;
        assert.throws(() => compileDomainPlan(c), /reauth/);
      }
  },
);
test("real repo and tRPC refuse missing/wrong passwords without effects; valid retry rechecks and executes once", async () => {
  const f = await fixture();
  try {
    const r = await f.create(),
      before = f.snapshot();
    for (const p of [null, "", "wrong"]) {
      await assert.rejects(f.transition(r, p));
      assert.equal(f.snapshot(), before);
    }
    assert.throws(() =>
      f.domainRepository.transition(
        "Parcel",
        r.id,
        "cancelled",
        r.version,
        f.actor,
      ),
    );
    const key = crypto.randomUUID();
    const done = await f.transition(r, password, key);
    assert.equal(done.phase, "cancelled");
    const after = f.snapshot();
    await assert.rejects(f.transition(r, "wrong", key));
    assert.equal(f.snapshot(), after);
    assert.deepEqual(await f.transition(r, password, key), done);
    assert.equal(f.snapshot(), after);
    assert.equal(after.includes(password), false);
  } finally {
    f.close();
  }
});
test("all ordinary state write doors reject protected targets and clearing; unchanged and non-sensitive remain usable", async () => {
  const f = await fixture();
  try {
    const r = await f.create();
    for (const data of [
      { phase: "cancelled" },
      { review: "revoked" },
      { phase: null },
      { phase: "" },
    ])
      await assert.rejects(
        f.api.update({
          entity: "Parcel",
          id: r.id,
          data,
          expectedVersion: r.version,
        }),
      );
    await assert.rejects(
      f.api.create({
        entity: "Parcel",
        data: { name: "bypass", phase: "cancelled" },
      }),
    );
    await assert.rejects(
      f.api.action({
        entity: "Parcel",
        id: r.id,
        actionId: "bypass",
        expectedVersion: r.version,
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    const same = await f.api.update({
      entity: "Parcel",
      id: r.id,
      data: { phase: "open", note: "ok" },
      expectedVersion: r.version,
    });
    const done = await f.api.transition({
      entity: "Parcel",
      id: r.id,
      to: "done",
      expectedVersion: same.version,
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(done.phase, "done");
  } finally {
    f.close();
  }
});
test("same-role peer password, wrong role, legacy and stale sessions cannot grant sensitive authority", async () => {
  const f = await fixture();
  try {
    const r = await f.create();
    const peer = f.caller(await f.login("two@example.test"));
    await peer.changeOwnPassword({
      currentPassword: password,
      newPassword: "PeerDifferentSentinel!",
    });
    await assert.rejects(f.transition(r, "PeerDifferentSentinel!"));
    for (const api of [
      f.caller(await f.login("staff@example.test")),
      f.caller(f.mintEvalSession(f.actor)),
      f.caller(undefined, { openId: "oauth", role: "admin" }),
    ])
      await assert.rejects(
        api.transition({
          entity: "Parcel",
          id: r.id,
          to: "cancelled",
          expectedVersion: r.version,
          idempotencyKey: crypto.randomUUID(),
          reauth: { password },
        }),
      );
    await assert.rejects(f.transition({ ...r, version: r.version + 1 }));
    await f.api.changeOwnPassword({
      currentPassword: password,
      newPassword: "ReplacementSentinel!",
    });
    await assert.rejects(f.transition(r, password));
  } finally {
    f.close();
  }
});
test("action policy and action state moves use the same boundary; hooks cannot lend authority to other records", async () => {
  const f = await fixture();
  try {
    const r = await f.create(),
      other = await f.create();
    for (const actionId of ["cancel", "sensitive-note"]) {
      const request = {
        entity: "Parcel",
        id: r.id,
        actionId,
        expectedVersion: r.version,
        idempotencyKey: crypto.randomUUID(),
      };
      await assert.rejects(f.api.action(request));
    }
    f.businessRules.beforeTransition = () =>
      f.domainRepository.transition(
        "Parcel",
        other.id,
        "cancelled",
        other.version,
        f.actor,
      );
    await assert.rejects(f.transition(r));
    delete f.businessRules.beforeTransition;
    const result = await f.api.action({
      entity: "Parcel",
      id: r.id,
      actionId: "cancel",
      expectedVersion: r.version,
      idempotencyKey: crypto.randomUUID(),
      reauth: { password },
    });
    assert.equal(result.record.phase, "cancelled");
  } finally {
    f.close();
  }
});

test("post-validation product hooks cannot mutate unrelated protected state or change the authorized target", async () => {
  const f = await fixture();
  try {
    for (const values of [{ review: "revoked" }, { phase: "cancelled" }]) {
      const r = await f.create(),
        before = f.snapshot();
      f.businessRules.beforeTransition = (context) =>
        Object.assign(context.values, values);
      await assert.rejects(
        f.api.transition({
          entity: "Parcel",
          id: r.id,
          to: "done",
          expectedVersion: r.version,
          idempotencyKey: crypto.randomUUID(),
        }),
      );
      assert.equal(f.snapshot(), before);
    }
  } finally {
    f.close();
  }
});

nodeTest("sensitive metadata propagates without secrets", async () => {
  const c = contract(),
    plan = compileDomainPlan(c);
  const { projectContract } = await import(
    await forgeFile("scripts/open-shell.mjs")
  );
  const projected = projectContract(c);
  assert.deepEqual(
    plan.actions.find((a) => a.id === "sensitive-note").definition.reauth,
    { kind: "password" },
  );
  assert.deepEqual(
    projected.actions.find((a) => a.id === "sensitive-note").reauth,
    { kind: "password" },
  );
  assert.deepEqual(
    projected.stateMachines
      .find((m) => m.field === "phase")
      .transitions.find((t) => t.to === "cancelled").reauth,
    { kind: "password" },
  );
  const phase = c.app.entities.find(entity => entity.name === 'Parcel').fields.find(field => field.name === 'phase');
  phase.transitions.find(edge => edge.to === 'cancelled').requireFields = ['name'];
  assert.deepEqual(projectContract(c).stateMachines.find(machine => machine.field === 'phase')
    .transitions.find(edge => edge.to === 'cancelled').requireFields, ['name']);
});

test("duplicate and wildcard edges require authentication, including auxiliary lifecycle", async () => {
  const f = await fixture((plan) => {
    plan.stateMachines
      .find((m) => m.field === "phase")
      .transitions.unshift({ from: ["open"], to: "cancelled" });
  });
  try {
    const r = await f.create();
    await assert.rejects(f.transition(r, null));
    await assert.rejects(
      f.api.transition({
        entity: "Parcel",
        id: r.id,
        to: "revoked",
        expectedVersion: r.version,
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    const result = await f.api.transition({
      entity: "Parcel",
      id: r.id,
      to: "revoked",
      expectedVersion: r.version,
      idempotencyKey: crypto.randomUUID(),
      reauth: { password },
    });
    assert.equal(result.review, "revoked");
  } finally {
    f.close();
  }
});

test("account-wide throttle holds across sources and same-role principal cannot read another receipt", async () => {
  const f = await fixture();
  try {
    const r = await f.create(),
      key = crypto.randomUUID();
    await f.transition(r, password, key);
    const peer = f.caller(await f.login("two@example.test"));
    await assert.rejects(
      peer.transition({
        entity: "Parcel",
        id: r.id,
        to: "cancelled",
        expectedVersion: r.version,
        idempotencyKey: key,
        reauth: { password },
      }),
      (e) => e.code === "CONFLICT",
    );
    const next = await f.create(),
      before = f.snapshot();
    for (let i = 0; i < 5; i++)
      await assert.rejects(
        f.caller(f.session).transition({
          entity: "Parcel",
          id: next.id,
          to: "cancelled",
          expectedVersion: next.version,
          idempotencyKey: crypto.randomUUID(),
          reauth: { password: "wrong" },
        }),
      );
    await assert.rejects(f.transition(next));
    assert.equal(f.snapshot(), before);
  } finally {
    f.close();
  }
});

test("workflow refuses protected update before even a transactional create is attempted", async () => {
  const f = await fixture((plan) => {
    plan.workflows
      .find((w) => w.id === "bypass-flow")
      .steps.unshift({
        type: "create_record",
        entity: "Parcel",
        values: { name: "effect", phase: "open", review: "pending" },
      });
  });
  try {
    const r = await f.create();
    let attempts = 0;
    f.domainDatabase.function("count_effect", () => {
      attempts++;
      return 1;
    });
    f.domainDatabase.exec(
      "CREATE TRIGGER count_insert BEFORE INSERT ON manus_records BEGIN SELECT count_effect(); END",
    );
    await assert.rejects(
      f.api.action({
        entity: "Parcel",
        id: r.id,
        actionId: "bypass",
        expectedVersion: r.version,
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    assert.equal(attempts, 0);
  } finally {
    f.close();
  }
});

test("declared action preauth precedes create effects and successful retry has exactly one effect", async () => {
  const f = await fixture((plan) => {
    plan.actions.find((a) => a.id === "cancel").definition.workflowId =
      "cancel-flow";
    plan.workflows.push({
      id: "cancel-flow",
      definition: {},
      steps: [
        {
          type: "create_record",
          entity: "Parcel",
          values: { name: "effect", phase: "open", review: "pending" },
        },
        { type: "set_state", field: "phase", to: "cancelled" },
      ],
    });
  });
  try {
    const r = await f.create();
    let attempts = 0;
    f.domainDatabase.function("count_effect", () => {
      attempts++;
      return 1;
    });
    f.domainDatabase.exec(
      "CREATE TRIGGER count_insert BEFORE INSERT ON manus_records BEGIN SELECT count_effect(); END",
    );
    const req = {
      entity: "Parcel",
      id: r.id,
      actionId: "cancel",
      expectedVersion: r.version,
      idempotencyKey: crypto.randomUUID(),
    };
    await assert.rejects(f.api.action(req));
    assert.equal(attempts, 0);
    const result = await f.api.action({ ...req, reauth: { password } });
    assert.equal(attempts, 1);
    await assert.rejects(
      f.api.action({ ...req, reauth: { password: "wrong" } }),
    );
    assert.equal(attempts, 1);
    assert.deepEqual(
      await f.api.action({ ...req, reauth: { password } }),
      result,
    );
    assert.equal(attempts, 1);
  } finally {
    f.close();
  }
});

test("aggregate child edits and creates cannot establish sensitive terminal state", async () => {
  const f = await fixture((plan) => {
    plan.entities.push({
      name: "Batch",
      primaryField: "name",
      fields: [{ name: "name", sourceType: "text", logicalType: "string" }],
      createAggregate: {
        children: [{ entity: "Parcel", via: "batch", min: 1 }],
      },
    });
    plan.entities
      .find((e) => e.name === "Parcel")
      .fields.push({
        name: "batch",
        sourceType: "relation",
        logicalType: "relation",
        relation: "Batch",
      });
  });
  try {
    const parent = f.domainRepository.create(
      "Batch",
      {
        name: "batch",
        _children: {
          Parcel: [{ name: "child", phase: "open", review: "pending" }],
        },
      },
      f.actor,
    );
    const child = f.domainRepository
      .rows("Parcel")
      .find((r) => r.batch === parent.id);
    const before = f.snapshot();
    assert.throws(() =>
      f.domainRepository.update(
        "Batch",
        parent.id,
        {
          _children: { Parcel: [{ ...child, phase: "cancelled" }] },
          _childVersions: { Parcel: { [child.id]: child.version } },
        },
        parent.version,
        f.actor,
      ),
    );
    assert.equal(f.snapshot(), before);
    assert.throws(() =>
      f.domainRepository.create(
        "Batch",
        {
          name: "bad",
          _children: { Parcel: [{ name: "bad child", phase: "cancelled" }] },
        },
        f.actor,
      ),
    );
    assert.equal(f.snapshot(), before);
  } finally {
    f.close();
  }
});

test("hooks cannot poison previous state, nested records or actor authority to hide a sensitive move", async () => {
  const f = await fixture();
  try {
    for (const door of ["transition", "update", "action"]) {
      const r = await f.create(),
        before = f.snapshot();
      f.businessRules.beforeTransition = (context) => {
        context.record.review = "revoked";
        context.values.review = "revoked";
      };
      if (door === "transition")
        await assert.rejects(
          f.api.transition({
            entity: "Parcel",
            id: r.id,
            to: "done",
            expectedVersion: r.version,
            idempotencyKey: crypto.randomUUID(),
          }),
        );
      if (door === "update")
        await assert.rejects(
          f.api.update({
            entity: "Parcel",
            id: r.id,
            data: { phase: "done" },
            expectedVersion: r.version,
          }),
        );
      if (door === "action")
        await assert.rejects(
          f.api.action({
            entity: "Parcel",
            id: r.id,
            actionId: "cancel",
            expectedVersion: r.version,
            idempotencyKey: crypto.randomUUID(),
            reauth: { password },
          }),
        );
      assert.equal(f.snapshot(), before);
    }
  } finally {
    f.close();
  }
});

test("nested old snapshots and actor are immutable while candidate derivation remains supported", async () => {
  const f = await fixture((plan) =>
    plan.entities[0].fields.push({
      name: "metadata",
      sourceType: "json",
      logicalType: "json",
      nullable: true,
    }),
  );
  try {
    for (const mutate of [
      (ctx) => {
        ctx.record.metadata.count = 999;
      },
      (ctx) => {
        ctx.actor.role = "forged";
      },
      (ctx) => {
        ctx.record.version = 999;
      },
    ]) {
      const r = f.domainRepository.create(
          "Parcel",
          {
            name: "nested",
            phase: "open",
            review: "pending",
            metadata: { count: 1 },
          },
          f.actor,
        ),
        before = f.snapshot();
      f.businessRules.beforeUpdate = (_input, ctx) => {
        mutate(ctx);
        return { phase: "cancelled" };
      };
      await assert.rejects(
        f.api.update({
          entity: "Parcel",
          id: r.id,
          expectedVersion: r.version,
          data: { note: "edit" },
        }),
      );
      assert.equal(f.snapshot(), before);
    }
    delete f.businessRules.beforeUpdate;
    const r = f.domainRepository.create(
      "Parcel",
      {
        name: "derive",
        phase: "open",
        review: "pending",
        metadata: { count: 1 },
      },
      f.actor,
    );
    f.businessRules.beforeTransition = (ctx) => {
      ctx.values.metadata.count = 2;
      assert.equal(ctx.record.metadata.count, 1);
    };
    const result = await f.api.transition({
      entity: "Parcel",
      id: r.id,
      to: "done",
      expectedVersion: r.version,
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(result.metadata.count, 2);
  } finally {
    f.close();
  }
});
