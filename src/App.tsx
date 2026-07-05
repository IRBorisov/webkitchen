import {
  AlarmClock,
  CheckCircle2,
  ChefHat,
  CircleDot,
  Flame,
  Play,
  Radio,
  RotateCcw,
  Salad,
  Soup,
  Sparkles,
  Utensils,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  addLog,
  applyFailExpired,
  applyFinish,
  applyStart,
  createInitialState,
  taskMap,
  taskStatus,
  tasks,
  workerHasActiveTask,
  type RoleId,
  type ServiceState,
  type Task,
  type TaskStatus,
  type WorkerPresence,
} from "./game";

type ChannelMessage =
  | { type: "HELLO"; worker: WorkerPresence }
  | { type: "STATE"; state: ServiceState }
  | { type: "ROLE"; worker: WorkerPresence }
  | { type: "START"; taskId: string; worker: WorkerPresence; at: number }
  | { type: "FINISH"; taskId: string; worker: WorkerPresence; at: number }
  | { type: "FAIL"; taskId: string; at: number }
  | { type: "RESET"; state: ServiceState };

const CHANNEL_NAME = "broadcast-kitchen-service";
const STORAGE_KEY = "broadcast-kitchen-state";
const WORKER_KEY = "broadcast-kitchen-worker";

const roles: Record<RoleId, { name: string; accent: string; icon: typeof Salad }> = {
  prep: { name: "Prep", accent: "bg-emerald-500", icon: Salad },
  stove: { name: "Stove", accent: "bg-rose-500", icon: Soup },
  grill: { name: "Grill", accent: "bg-stone-800", icon: Flame },
  expo: { name: "Expo", accent: "bg-amber-400", icon: Utensils },
};

const stationThemes: Record<
  RoleId,
  {
    card: string;
    stripe: string;
    label: string;
    progress: string;
    button: string;
    hoverBorder: string;
  }
> = {
  prep: {
    card: "border-emerald-200 bg-emerald-50/55",
    stripe: "bg-emerald-500",
    label: "bg-emerald-100 text-emerald-900",
    progress: "bg-emerald-500",
    button: "bg-emerald-700 text-white hover:bg-emerald-800",
    hoverBorder: "hover:border-emerald-600",
  },
  stove: {
    card: "border-rose-200 bg-rose-50/55",
    stripe: "bg-rose-500",
    label: "bg-rose-100 text-rose-900",
    progress: "bg-rose-500",
    button: "bg-rose-700 text-white hover:bg-rose-800",
    hoverBorder: "hover:border-rose-600",
  },
  grill: {
    card: "border-stone-300 bg-stone-100/70",
    stripe: "bg-stone-800",
    label: "bg-stone-800 text-white",
    progress: "bg-stone-800",
    button: "bg-stone-800 text-white hover:bg-stone-950",
    hoverBorder: "hover:border-stone-700",
  },
  expo: {
    card: "border-amber-300 bg-amber-50/65",
    stripe: "bg-amber-400",
    label: "bg-amber-100 text-amber-950",
    progress: "bg-amber-500",
    button: "bg-amber-600 text-white hover:bg-amber-700",
    hoverBorder: "hover:border-amber-500",
  },
};

function makeWorker() {
  const saved = sessionStorage.getItem(WORKER_KEY);
  if (saved) {
    return JSON.parse(saved) as Pick<WorkerPresence, "id" | "name">;
  }

  const worker = {
    id: crypto.randomUUID(),
    name: `Cook ${Math.floor(100 + Math.random() * 900)}`,
  };
  sessionStorage.setItem(WORKER_KEY, JSON.stringify(worker));
  return worker;
}

function loadState(): ServiceState {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return createInitialState();

  try {
    const parsed = JSON.parse(saved) as ServiceState;
    return { ...parsed, failed: parsed.failed ?? {} };
  } catch {
    return createInitialState();
  }
}

function saveState(state: ServiceState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getWorker(role: RoleId, workers: WorkerPresence[]) {
  return workers
    .filter((worker) => worker.role === role)
    .sort((a, b) => b.lastSeen - a.lastSeen)[0];
}

function formatSeconds(ms: number) {
  return `${Math.max(0, Math.ceil(ms / 1000))}s`;
}

function App() {
  const workerBase = useMemo(makeWorker, []);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [role, setRole] = useState<RoleId | null>(null);
  const [state, setState] = useState<ServiceState>(() => loadState());
  const [now, setNow] = useState(Date.now());

  const worker: WorkerPresence = useMemo(
    () => ({ ...workerBase, role, lastSeen: now }),
    [workerBase, role, now],
  );

  const publish = (message: ChannelMessage) => {
    channelRef.current?.postMessage(message);
  };

  const updateState = (updater: (current: ServiceState) => ServiceState) => {
    setState((current) => {
      const next = updater(current);
      saveState(next);
      return next;
    });
  };

  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channelRef.current = channel;

    channel.onmessage = (event: MessageEvent<ChannelMessage>) => {
      const message = event.data;
      if (message.type === "HELLO") {
        updateState((current) => ({
          ...current,
          workers: { ...current.workers, [message.worker.id]: message.worker },
        }));
        publish({ type: "STATE", state: loadState() });
      }

      if (message.type === "STATE") {
        setState((current) => {
          if (message.state.createdAt < current.createdAt) return current;
          saveState(message.state);
          return message.state;
        });
      }

      if (message.type === "ROLE") {
        updateState((current) => ({
          ...current,
          workers: { ...current.workers, [message.worker.id]: message.worker },
        }));
      }

      if (message.type === "START") {
        updateState((current) => applyStart(current, message.taskId, message.worker, message.at));
      }

      if (message.type === "FINISH") {
        updateState((current) => applyFinish(current, message.taskId, message.worker, message.at));
      }

      if (message.type === "FAIL") {
        updateState((current) => applyFailExpired(current, message.taskId, message.at));
      }

      if (message.type === "RESET") {
        saveState(message.state);
        setState(message.state);
      }
    };

    publish({ type: "HELLO", worker });
    return () => channel.close();
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const currentWorker = { ...worker, lastSeen: Date.now() };
      publish({ type: "ROLE", worker: currentWorker });
      updateState((current) => ({
        ...current,
        workers: { ...current.workers, [currentWorker.id]: currentWorker },
      }));
    }, 1500);
    return () => window.clearInterval(interval);
  }, [role, workerBase.id, workerBase.name]);

  useEffect(() => {
    const expired = Object.entries(state.running).find(([, running]) => running.confirmBy < now);
    if (!expired) return;
    const [taskId] = expired;
    publish({ type: "FAIL", taskId, at: now });
    updateState((current) => applyFailExpired(current, taskId, now));
  }, [now, state.running]);

  const visibleWorkers = Object.values(state.workers).filter((presence) => now - presence.lastSeen < 6000);
  const completed = Object.keys(state.done).length;
  const failed = Object.keys(state.failed).length;
  const progress = Math.round((completed / tasks.length) * 100);
  const allDone = completed === tasks.length;
  const isCooking = workerHasActiveTask(state, worker.id);

  const startTask = (taskId: string) => {
    if (!role) return;
    const at = Date.now();
    publish({ type: "START", taskId, worker, at });
    updateState((current) => applyStart(current, taskId, worker, at));
  };

  const confirmTask = (taskId: string) => {
    const at = Date.now();
    publish({ type: "FINISH", taskId, worker, at });
    updateState((current) => applyFinish(current, taskId, worker, at));
  };

  const reset = () => {
    const next = createInitialState();
    next.workers[worker.id] = worker;
    saveState(next);
    setState(next);
    publish({ type: "RESET", state: next });
  };

  const chooseRole = (nextRole: RoleId) => {
    if (isCooking) return;
    setRole(nextRole);
    const nextWorker = { ...workerBase, role: nextRole, lastSeen: Date.now() };
    publish({ type: "ROLE", worker: nextWorker });
    updateState((current) =>
      addLog(
        {
          ...current,
          workers: { ...current.workers, [nextWorker.id]: nextWorker },
        },
        `${nextWorker.name} claimed ${roles[nextRole].name}.`,
      ),
    );
  };

  return (
    <main className="min-h-screen bg-[#f6f0e6] text-[#17231f]">
      <section className="border-b border-black/10 bg-[#fff9ef]">
        <div className="mx-auto flex max-w-[1760px] flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-emerald-800">
                <Radio size={17} />
                BroadcastChannel demo
              </div>
              <h1 className="text-3xl font-black tracking-normal text-balance sm:text-5xl">
                Broadcast Kitchen
              </h1>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <Stat label="Tickets" value={`${completed}/${tasks.length}`} />
              <Stat label="Live tabs" value={String(visibleWorkers.length)} />
              <Stat label="Misses" value={String(failed)} />
              <Stat label="Progress" value={`${progress}%`} />
            </div>
          </div>

          <div className="h-3 overflow-hidden rounded bg-black/10">
            <div
              className="h-full bg-emerald-600 transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </section>

      <div className="mx-auto grid max-w-[1760px] gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:px-8 xl:grid-cols-[260px_minmax(0,1fr)_300px] 2xl:grid-cols-[280px_minmax(0,1fr)_320px]">
        <aside className="space-y-4">
          <Panel title="Your Tab">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm text-black/60">Identity</p>
                <p className="font-bold">{workerBase.name}</p>
              </div>
              <ChefHat className="text-emerald-700" />
            </div>
            {isCooking && (
              <p className="mb-3 rounded bg-amber-100 px-3 py-2 text-sm font-bold text-amber-900">
                Finish or confirm your active task before changing stations.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(roles) as RoleId[]).map((roleId) => {
                const RoleIcon = roles[roleId].icon;
                const theme = stationThemes[roleId];
                const active = role === roleId;
                const disabled = isCooking && !active;
                return (
                  <button
                    key={roleId}
                    className={`flex min-h-20 flex-col items-start justify-between rounded border p-3 text-left transition ${
                      active
                        ? `${theme.stripe} border-transparent text-white`
                        : disabled
                          ? "cursor-not-allowed border-black/10 bg-black/5 text-black/35"
                        : `border-black/10 bg-white ${theme.hoverBorder}`
                    }`}
                    disabled={disabled}
                    onClick={() => chooseRole(roleId)}
                    title={disabled ? "Confirm your active task first" : `Claim ${roles[roleId].name}`}
                  >
                    <RoleIcon size={20} />
                    <span className="font-bold">{roles[roleId].name}</span>
                  </button>
                );
              })}
            </div>
          </Panel>

          <Panel title="Connected Stations">
            <div className="space-y-3">
              {(Object.keys(roles) as RoleId[]).map((roleId) => {
                const assigned = getWorker(roleId, visibleWorkers);
                return (
                  <div key={roleId} className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className={`h-3 w-3 rounded-full ${roles[roleId].accent}`} />
                      <span className="font-semibold">{roles[roleId].name}</span>
                    </div>
                    <span className="truncate text-sm text-black/60">
                      {assigned ? assigned.name : "open"}
                    </span>
                  </div>
                );
              })}
            </div>
          </Panel>

          <button
            className="flex w-full items-center justify-center gap-2 rounded bg-[#1f2c28] px-4 py-3 font-bold text-white transition hover:bg-[#31423c]"
            onClick={reset}
          >
            <RotateCcw size={18} />
            Reset service
          </button>
        </aside>

        <section className="space-y-4">
          {allDone && (
            <div className="flex items-center gap-3 rounded border border-emerald-700 bg-emerald-700 px-4 py-3 font-bold text-white">
              <Sparkles size={20} />
              Service complete. Every tab saw the same kitchen finish.
            </div>
          )}

          <div className="grid grid-cols-[repeat(auto-fit,minmax(250px,1fr))] gap-3">
            {tasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                state={state}
                now={now}
                currentRole={role}
                currentWorkerId={worker.id}
                onStart={() => startTask(task.id)}
                onConfirm={() => confirmTask(task.id)}
              />
            ))}
          </div>
        </section>

        <aside className="space-y-4 lg:col-span-2 xl:col-span-1">
          <KitchenScene active={Object.keys(state.running).length > 0} />

          <Panel title="Live Service Log">
            <div className="space-y-3">
              {state.log.map((entry) => (
                <div key={entry.id} className="border-b border-black/10 pb-3 last:border-0 last:pb-0">
                  <p className="text-sm font-semibold">{entry.text}</p>
                  <p className="mt-1 text-xs text-black/50">{new Date(entry.at).toLocaleTimeString()}</p>
                </div>
              ))}
            </div>
          </Panel>
        </aside>
      </div>
    </main>
  );
}

function TaskCard({
  task,
  state,
  now,
  currentRole,
  currentWorkerId,
  onStart,
  onConfirm,
}: {
  task: Task;
  state: ServiceState;
  now: number;
  currentRole: RoleId | null;
  currentWorkerId: string;
  onStart: () => void;
  onConfirm: () => void;
}) {
  const status = taskStatus(task, state, now);
  const running = state.running[task.id];
  const done = state.done[task.id];
  const failed = state.failed[task.id];
  const RoleIcon = roles[task.station].icon;
  const theme = stationThemes[task.station];
  const canStart = (status === "ready" || status === "failed") && currentRole === task.station;
  const canConfirm = status === "confirming" && running?.workerId === currentWorkerId;
  const remaining = running
    ? status === "confirming"
      ? formatSeconds(running.confirmBy - now)
      : formatSeconds(running.endsAt - now)
    : `${task.seconds}s`;
  const pct = running
    ? status === "confirming"
      ? 100
      : Math.min(100, Math.max(0, ((now - running.startedAt) / (running.endsAt - running.startedAt)) * 100))
    : done
      ? 100
      : 0;

  return (
    <article className={`relative flex min-h-52 flex-col justify-between overflow-hidden rounded border p-4 shadow-sm ${theme.card}`}>
      <div className={`absolute inset-y-0 left-0 w-1.5 ${theme.stripe}`} />
      <div>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-normal text-black/45">{task.ticket}</p>
            <h2 className="mt-1 text-xl font-black">{task.title}</h2>
          </div>
          <div className={`flex shrink-0 items-center gap-2 rounded px-2 py-1 text-sm font-bold ${theme.label}`}>
            <RoleIcon size={16} />
            {roles[task.station].name}
          </div>
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          {task.deps.length === 0 ? (
            <Badge>first move</Badge>
          ) : (
            task.deps.map((dep) => (
              <Badge key={dep} done={Boolean(state.done[dep])}>
                after {taskMap.get(dep)?.title}
              </Badge>
            ))
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="h-2 overflow-hidden rounded bg-black/10">
          <div
            className={`h-full transition-all duration-300 ${
              done
                ? "bg-emerald-600"
                : status === "failed"
                  ? "bg-rose-500"
                  : status === "confirming"
                    ? "bg-sky-500"
                    : running
                      ? theme.progress
                      : "bg-black/20"
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <Status
            status={status}
            runningName={running?.workerName}
            doneName={done?.workerName}
            failedName={failed?.workerName}
          />
          <div className="flex items-center gap-1 text-sm font-bold text-black/60">
            <AlarmClock size={16} />
            {status === "confirming" ? `${remaining} to confirm` : remaining}
          </div>
        </div>

        <button
          className={`flex w-full items-center justify-center gap-2 rounded px-4 py-3 font-bold transition ${
            canConfirm
              ? "bg-sky-700 text-white hover:bg-sky-800"
              : canStart
              ? theme.button
              : "cursor-not-allowed bg-black/5 text-black/35"
          }`}
          disabled={!canStart && !canConfirm}
          onClick={canConfirm ? onConfirm : onStart}
          title={
            canConfirm
              ? `Confirm ${task.title}`
              : canStart
                ? `Start ${task.title}`
                : "Claim the right station and wait for dependencies"
          }
        >
          {canConfirm ? <CheckCircle2 size={17} /> : <Play size={17} />}
          {status === "done"
            ? "Complete"
            : status === "failed"
              ? "Retry task"
              : status === "confirming"
                ? canConfirm
                  ? "Confirm completion"
                  : "Awaiting confirmation"
            : status === "running"
              ? "In progress"
              : currentRole === task.station
                ? "Start task"
                : `Needs ${roles[task.station].name}`}
        </button>
      </div>
    </article>
  );
}

function Status({
  status,
  runningName,
  doneName,
  failedName,
}: {
  status: TaskStatus;
  runningName?: string;
  doneName?: string;
  failedName?: string;
}) {
  if (status === "done") {
    return (
      <div className="flex items-center gap-2 text-sm font-bold text-emerald-700">
        <CheckCircle2 size={17} />
        Done by {doneName}
      </div>
    );
  }

  if (status === "running") {
    return (
      <div className="flex items-center gap-2 text-sm font-bold text-amber-700">
        <CircleDot size={17} />
        {runningName} working
      </div>
    );
  }

  if (status === "confirming") {
    return (
      <div className="flex items-center gap-2 text-sm font-bold text-sky-700">
        <CircleDot size={17} />
        {runningName} must confirm
      </div>
    );
  }

  if (status === "failed") {
    return (
      <div className="flex items-center gap-2 text-sm font-bold text-rose-700">
        <CircleDot size={17} />
        Missed by {failedName ?? runningName}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 text-sm font-bold text-black/50">
      <CircleDot size={17} />
      {status === "ready" ? "Ready" : "Waiting"}
    </div>
  );
}

function Badge({ children, done = false }: { children: React.ReactNode; done?: boolean }) {
  return (
    <span
      className={`rounded px-2 py-1 text-xs font-bold ${
        done ? "bg-emerald-100 text-emerald-800" : "bg-black/5 text-black/55"
      }`}
    >
      {children}
    </span>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded border border-black/10 bg-white p-4 shadow-sm">
      <h2 className="mb-4 text-sm font-black uppercase tracking-normal text-black/45">{title}</h2>
      {children}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-black/10 bg-white px-4 py-3">
      <p className="text-xs font-bold uppercase tracking-normal text-black/45">{label}</p>
      <p className="text-2xl font-black">{value}</p>
    </div>
  );
}

function KitchenScene({ active }: { active: boolean }) {
  return (
    <section className="relative overflow-hidden rounded border border-black/10 bg-[#26332f] p-5 text-white shadow-sm">
      <div className="absolute inset-x-0 bottom-0 h-20 bg-[#17231f]" />
      <div className="relative min-h-56">
        <div className="absolute left-1/2 top-6 h-24 w-24 -translate-x-1/2 rounded-full bg-amber-300/20 blur-xl" />
        <div className="absolute bottom-14 left-1/2 h-12 w-44 -translate-x-1/2 rounded-b-full rounded-t-sm bg-[#101716] shadow-2xl" />
        <div className="absolute bottom-20 left-1/2 h-6 w-52 -translate-x-1/2 rounded-full bg-[#d6d0c3]" />
        <div className="absolute bottom-24 left-1/2 h-20 w-36 -translate-x-1/2 rounded-t-full bg-[#333f3a]" />
        <div className="absolute bottom-40 left-[calc(50%-36px)] h-16 w-4 rounded-full bg-white/30 steam" />
        <div className="steam absolute bottom-40 left-1/2 h-20 w-5 rounded-full bg-white/25 [animation-delay:0.45s]" />
        <div className="steam absolute bottom-40 left-[calc(50%+28px)] h-14 w-4 rounded-full bg-white/20 [animation-delay:0.9s]" />
        <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded bg-white/10 px-3 py-2 text-sm font-bold">
          <Radio size={16} />
          {active ? "Tabs are cooking in sync" : "Waiting for a station"}
        </div>
      </div>
    </section>
  );
}

export { App };
