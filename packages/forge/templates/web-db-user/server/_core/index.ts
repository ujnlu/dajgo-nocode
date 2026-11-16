import { startPythonReminderScheduler } from './python-reminder-scheduler';
import "dotenv/config";
import { publicAppUrl } from "../manus-domain/value-template-fields";
import express from "express";
import { createServer, type Server } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
// 产品级能力的 HTTP 面。tRPC 那条单入口回答的是「这个界面要什么」;下面这些回答的是
// 「别的系统、别的进程、浏览器的一个 <a href> 要什么」—— 附件字节、健康探针、对外 REST、
// 审计 CSV、SSO 回调、个人数据导出,都不是 tRPC 说得清的形状。
import { registerFileRoutes } from "../manus-domain/file-storage";
import { registerHealthRoutes } from "../manus-domain/health";
import { registerRestApiRoutes } from "../manus-domain/rest-api";
import { registerAuditRoutes } from "../manus-domain/audit";
import { registerOidcRoutes } from "../manus-domain/oidc";
import { registerWebhookSweep } from "../manus-domain/webhooks";
import { installProcessHandlers, metricsMiddleware, registerMetricsRoutes } from "../manus-domain/observability";
import { registerPersonalExportRoute, startRetentionSweep } from "../manus-domain/retention";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";

// How long a named port is waited for before the start fails. It covers one
// `tsx watch` handover -- measured, the restart re-binds the same port in well
// under a second -- and nothing longer, because a port held past that is held by
// something that is not this app.
const PORT_HANDOVER_MS = 5000;
const PORT_RETRY_MS = 250;

// Binding *is* the probe. The previous shape asked "was this port free a moment
// ago" with a throwaway server and then listened on the answer, which is a
// different question from "is it mine now" by exactly the width of that gap.
// Resolves to the listen error, or null once the server is listening.
function listenOn(server: Server, port: number): Promise<NodeJS.ErrnoException | null> {
  return new Promise(resolve => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.removeListener("listening", onListening);
      resolve(error);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      resolve(null);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port);
  });
}

// The port the environment names is a contract, not a preference.
//
// `PORT` is set by whoever is about to open the browser: the platform's proxy, the
// preview `forge verify` starts, a run typing `PORT=4399 pnpm dev`. Walking forward
// to the next free port when that one is taken does not lose the request, it hands
// it to whatever holds the port -- and on a machine that has generated apps before,
// that is an older generated app. It serves the same shell, the same debug
// collector and the same `/api/trpc` surface, so the tab looks correct until the
// stale server exits; then every request from it fails at once -- the
// `manusDomain.list` batches, `/__manus__/logs`, `favicon.ico`, all `(failed)
// net::ERR_CONNECTION_REFUSED` at 0.0 kB -- while this app has been serving one port
// over the whole time, with nothing on the page able to say so. Measured on the
// machine this was found on: sixteen abandoned dev servers between 4310 and 4530,
// one of them holding 4399 since three days earlier.
//
// So a named port is waited for and then failed on, naming what to kill. A server
// on the wrong port is indistinguishable from the right one until it matters.
async function claimNamedPort(server: Server, port: number): Promise<number> {
  const deadline = Date.now() + PORT_HANDOVER_MS;
  for (;;) {
    const error = await listenOn(server, port);
    if (!error) return port;
    if (error.code !== "EADDRINUSE") throw error;
    if (Date.now() >= deadline) {
      throw new Error(
        `PORT_IN_USE: ${port} is held by another process, and PORT=${port} is where the ` +
          `browser will look. Stop it (\`lsof -ti:${port} | xargs kill\`) or start this app ` +
          `with a different PORT. Serving on the next free port instead would leave that tab ` +
          `talking to whatever holds ${port} -- usually an older generated app -- until it exits.`
      );
    }
    await new Promise(resolve => setTimeout(resolve, PORT_RETRY_MS));
  }
}

// The other half: nobody is pointed at a particular port, so any port will do as
// long as the one that was bound is announced. `MANUS_PORT_MAY_SHIFT=1` opts a
// named port back into this, for a starter that reads the bound URL out of this
// output rather than assuming it -- forge's preview is the one that does.
async function scanForPort(server: Server, startPort: number): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    const error = await listenOn(server, port);
    if (!error) return port;
    if (error.code !== "EADDRINUSE") throw error;
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Configure body parser with larger size limit for file uploads
  // 计时中间件在最前面:它要量的是每条请求的整段,包括后面每一个路由。
  app.use(metricsMiddleware());
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  registerStorageProxy(app);
  registerOAuthRoutes(app);
  registerOidcRoutes(app);
  registerHealthRoutes(app);
  registerFileRoutes(app);
  registerAuditRoutes(app);
  registerMetricsRoutes(app);
  registerPersonalExportRoute(app);
  // 对外 REST 在 tRPC 之前注册,路径不重叠(`/api/v1` vs `/api/trpc`),先后只是可读性。
  registerRestApiRoutes(app);
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const named = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : NaN;
  const preferredPort = Number.isFinite(named) ? named : 3000;
  const mayShift = !Number.isFinite(named) || process.env.MANUS_PORT_MAY_SHIFT === "1";
  const port = mayShift
    ? await scanForPort(server, preferredPort)
    : await claimNamedPort(server, preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }
  if (!process.env.APP_PUBLIC_URL && process.env.NODE_ENV === 'development') {
    process.env.APP_PUBLIC_URL = `http://127.0.0.1:${port}`;
  }
  publicAppUrl();
  console.log(`Server running on http://localhost:${port}/`);
  startPythonReminderScheduler(`http://localhost:${port}`);
  // 订阅方的投递:扫 `manus_audit` 的新行成事件,失败按退避重投(见 webhooks.ts)。
  registerWebhookSweep();
  // 过期的回收站行、审计行、发件箱行与没人再引用的附件,每天扫一次(策略在系统设置里改)。
  startRetentionSweep();
}

// 上报未捕获的异常与拒绝(有 SENTRY_DSN 走 Sentry,否则写 `.data/errors.log`)。装在下面那段
// 存活取舍**之前**:它只订阅 `uncaughtExceptionMonitor` 一类的观察者钩子,不改变谁活谁死,而
// `dev-output-pipe-runtime.test.mjs` 抽取的正是下面那一段 —— 那段必须仍然能脱离本文件单独跑。
installProcessHandlers();

// One unhandled rejection in a route used to take the whole dev server down in
// the middle of browser QA: tsx watch stays alive but nothing listens, so every
// later navigation reports only ERR_CONNECTION_REFUSED and the run ends with no
// evidence and no cause. In development the fault is printed and the server
// keeps serving, so the broken request surfaces as an ordinary QA finding.
// Production keeps Node's fail-fast behaviour.
if (process.env.NODE_ENV === "development") {
  // A lost preview log pipe cannot report its own failure through console.error:
  // that write would emit another EPIPE indefinitely. Exit without another write.
  // Listen on the output streams, so an EPIPE thrown by business code still uses
  // the ordinary exception handler below. Production keeps Node's default behavior.
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EPIPE") process.exit(1);
      else throw error;
    });
  }

  process.on("unhandledRejection", reason => {
    console.error("DEV_SERVER_UNHANDLED_REJECTION:", reason);
  });
  process.on("uncaughtException", error => {
    console.error("DEV_SERVER_UNCAUGHT_EXCEPTION:", error);
  });
}

startServer().catch(error => {
  console.error("DEV_SERVER_START_FAILED:", error);
  process.exitCode = 1;
  // And then actually leave. `setupVite` has already opened its watchers and
  // sockets by the time a port can fail, so an exit code alone ends nothing: the
  // process sits there alive and listening on no port, which is the one state a
  // parent waiting for the port cannot tell from "still starting". The timer is
  // there to let the message above reach a piped stderr before the exit.
  setTimeout(() => process.exit(1), 50);
});
