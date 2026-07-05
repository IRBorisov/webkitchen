export type RoleId = "prep" | "stove" | "grill" | "expo";
export type TaskStatus = "waiting" | "ready" | "running" | "confirming" | "failed" | "done";
export const CONFIRM_WINDOW_MS = 5000;

export type Task = {
  id: string;
  title: string;
  station: RoleId;
  ticket: string;
  seconds: number;
  deps: string[];
};

export type RunningTask = {
  workerId: string;
  workerName: string;
  startedAt: number;
  endsAt: number;
  confirmBy: number;
};

export type WorkerPresence = {
  id: string;
  name: string;
  role: RoleId | null;
  lastSeen: number;
};

export type LogEntry = {
  id: string;
  at: number;
  text: string;
};

export type ServiceState = {
  serviceId: string;
  createdAt: number;
  completedAt?: number;
  running: Record<string, RunningTask>;
  done: Record<string, { finishedAt: number; workerName: string }>;
  failed: Record<string, { failedAt: number; workerName: string }>;
  workers: Record<string, WorkerPresence>;
  log: LogEntry[];
};

export const tasks: Task[] = [
  {
    id: "wash-herbs",
    title: "Wash herbs",
    station: "prep",
    ticket: "Garden ramen",
    seconds: 8,
    deps: [],
  },
  {
    id: "slice-veg",
    title: "Slice vegetables",
    station: "prep",
    ticket: "Garden ramen",
    seconds: 11,
    deps: ["wash-herbs"],
  },
  {
    id: "stock",
    title: "Start broth",
    station: "stove",
    ticket: "Garden ramen",
    seconds: 16,
    deps: ["slice-veg"],
  },
  {
    id: "noodles",
    title: "Boil noodles",
    station: "stove",
    ticket: "Garden ramen",
    seconds: 13,
    deps: ["stock"],
  },
  {
    id: "marinade",
    title: "Brush glaze",
    station: "prep",
    ticket: "Fireline skewers",
    seconds: 9,
    deps: [],
  },
  {
    id: "sear",
    title: "Sear skewers",
    station: "grill",
    ticket: "Fireline skewers",
    seconds: 15,
    deps: ["marinade"],
  },
  {
    id: "rest",
    title: "Rest protein",
    station: "grill",
    ticket: "Fireline skewers",
    seconds: 7,
    deps: ["sear"],
  },
  {
    id: "plate",
    title: "Plate final board",
    station: "expo",
    ticket: "Chef's pass",
    seconds: 12,
    deps: ["noodles", "rest"],
  },
  {
    id: "garnish",
    title: "Final garnish",
    station: "expo",
    ticket: "Chef's pass",
    seconds: 6,
    deps: ["plate"],
  },
];

export const taskMap = new Map(tasks.map((task) => [task.id, task]));

export function createInitialState(now = Date.now(), id: string = crypto.randomUUID()): ServiceState {
  return {
    serviceId: id,
    createdAt: now,
    running: {},
    done: {},
    failed: {},
    workers: {},
    log: [
      {
        id: crypto.randomUUID(),
        at: now,
        text: "Service started. Open a second tab and claim another station.",
      },
    ],
  };
}

export function addLog(state: ServiceState, text: string, at = Date.now()): ServiceState {
  return {
    ...state,
    log: [{ id: crypto.randomUUID(), at, text }, ...state.log].slice(0, 8),
  };
}

export function taskStatus(task: Task, state: ServiceState, now: number): TaskStatus {
  if (state.done[task.id]) return "done";
  const running = state.running[task.id];
  if (running && running.endsAt > now) return "running";
  if (running && running.confirmBy >= now) return "confirming";
  if (state.failed[task.id] || running) return "failed";
  if (task.deps.every((dep) => state.done[dep])) return "ready";
  return "waiting";
}

export function applyStart(
  state: ServiceState,
  taskId: string,
  worker: WorkerPresence,
  at: number,
): ServiceState {
  const task = taskMap.get(taskId);
  if (!task || state.done[taskId] || state.running[taskId]) return state;
  if (task.station !== worker.role) return state;
  if (!task.deps.every((dep) => state.done[dep])) return state;

  const { [taskId]: _failedTask, ...failed } = state.failed;

  return addLog(
    {
      ...state,
      running: {
        ...state.running,
        [taskId]: {
          workerId: worker.id,
          workerName: worker.name,
          startedAt: at,
          endsAt: at + task.seconds * 1000,
          confirmBy: at + task.seconds * 1000 + CONFIRM_WINDOW_MS,
        },
      },
      failed,
      workers: { ...state.workers, [worker.id]: worker },
    },
    `${worker.name} started ${task.title}.`,
    at,
  );
}

export function applyFinish(
  state: ServiceState,
  taskId: string,
  worker: WorkerPresence,
  at: number,
): ServiceState {
  const task = taskMap.get(taskId);
  if (!task || state.done[taskId]) return state;

  const { [taskId]: finished, ...running } = state.running;
  if (!finished) return state;
  if (finished.workerId !== worker.id) return state;
  if (at < finished.endsAt || at > finished.confirmBy) return state;

  const next = addLog(
    {
      ...state,
      running,
      done: {
        ...state.done,
        [taskId]: { finishedAt: at, workerName: finished.workerName || worker.name },
      },
      workers: { ...state.workers, [worker.id]: worker },
    },
    `${finished.workerName || worker.name} finished ${task.title}.`,
    at,
  );

  if (Object.keys(next.done).length === tasks.length && !next.completedAt) {
    return addLog({ ...next, completedAt: at }, "All tickets are ready at the pass.", at);
  }

  return next;
}

export function applyFailExpired(state: ServiceState, taskId: string, at: number): ServiceState {
  const task = taskMap.get(taskId);
  const { [taskId]: expired, ...running } = state.running;
  if (!task || !expired || state.done[taskId] || at <= expired.confirmBy) return state;

  return addLog(
    {
      ...state,
      running,
      failed: {
        ...state.failed,
        [taskId]: { failedAt: at, workerName: expired.workerName },
      },
    },
    `${expired.workerName} missed the confirmation for ${task.title}.`,
    at,
  );
}

export function workerHasActiveTask(state: ServiceState, workerId: string): boolean {
  return Object.values(state.running).some((running) => running.workerId === workerId);
}
