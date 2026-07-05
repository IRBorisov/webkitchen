import { describe, expect, it } from "vitest";
import {
  applyFailExpired,
  applyFinish,
  applyStart,
  CONFIRM_WINDOW_MS,
  createInitialState,
  taskStatus,
  tasks,
  workerHasActiveTask,
  type ServiceState,
  type WorkerPresence,
} from "./game";

const prep: WorkerPresence = {
  id: "prep-1",
  name: "Prep Cook",
  role: "prep",
  lastSeen: 1000,
};

const stove: WorkerPresence = {
  id: "stove-1",
  name: "Stove Cook",
  role: "stove",
  lastSeen: 1000,
};

const expo: WorkerPresence = {
  id: "expo-1",
  name: "Expo Cook",
  role: "expo",
  lastSeen: 1000,
};

function stateWithDone(doneIds: string[]): ServiceState {
  const state = createInitialState(1000, "service-test");
  for (const id of doneIds) {
    state.done[id] = { finishedAt: 1000, workerName: "Test Cook" };
  }
  return state;
}

describe("kitchen game rules", () => {
  it("marks dependency-free tasks as ready", () => {
    const state = createInitialState(1000, "service-test");
    const washHerbs = tasks.find((task) => task.id === "wash-herbs")!;
    const stock = tasks.find((task) => task.id === "stock")!;

    expect(taskStatus(washHerbs, state, 1000)).toBe("ready");
    expect(taskStatus(stock, state, 1000)).toBe("waiting");
  });

  it("starts a task only when the worker has the matching station", () => {
    const state = createInitialState(1000, "service-test");
    const wrongStation = applyStart(state, "wash-herbs", stove, 1000);
    const rightStation = applyStart(state, "wash-herbs", prep, 1000);

    expect(wrongStation).toBe(state);
    expect(rightStation.running["wash-herbs"]).toMatchObject({
      workerId: "prep-1",
      workerName: "Prep Cook",
      startedAt: 1000,
      endsAt: 9000,
      confirmBy: 9000 + CONFIRM_WINDOW_MS,
    });
  });

  it("does not start tasks until dependencies are complete", () => {
    const blocked = applyStart(createInitialState(1000, "service-test"), "stock", stove, 1000);
    const ready = applyStart(stateWithDone(["wash-herbs", "slice-veg"]), "stock", stove, 1000);

    expect(blocked.running.stock).toBeUndefined();
    expect(ready.running.stock).toBeDefined();
  });

  it("confirms a finished task and ignores duplicate confirmations", () => {
    const running = applyStart(createInitialState(1000, "service-test"), "wash-herbs", prep, 1000);
    const finished = applyFinish(running, "wash-herbs", prep, 9000);
    const duplicate = applyFinish(finished, "wash-herbs", prep, 9500);

    expect(finished.running["wash-herbs"]).toBeUndefined();
    expect(finished.done["wash-herbs"]).toEqual({
      finishedAt: 9000,
      workerName: "Prep Cook",
    });
    expect(duplicate).toBe(finished);
  });

  it("does not confirm early or from another cook", () => {
    const running = applyStart(createInitialState(1000, "service-test"), "wash-herbs", prep, 1000);

    expect(applyFinish(running, "wash-herbs", prep, 8999)).toBe(running);
    expect(applyFinish(running, "wash-herbs", { ...prep, id: "prep-2" }, 9000)).toBe(running);
  });

  it("fails a task when confirmation is missed and allows retry", () => {
    const running = applyStart(createInitialState(1000, "service-test"), "wash-herbs", prep, 1000);
    const failed = applyFailExpired(running, "wash-herbs", 14001);
    const retry = applyStart(failed, "wash-herbs", prep, 15000);

    expect(taskStatus(tasks.find((task) => task.id === "wash-herbs")!, failed, 14001)).toBe("failed");
    expect(failed.failed["wash-herbs"]).toEqual({
      failedAt: 14001,
      workerName: "Prep Cook",
    });
    expect(retry.failed["wash-herbs"]).toBeUndefined();
    expect(retry.running["wash-herbs"]).toBeDefined();
  });

  it("detects workers that are locked to an active task", () => {
    const running = applyStart(createInitialState(1000, "service-test"), "wash-herbs", prep, 1000);

    expect(workerHasActiveTask(running, "prep-1")).toBe(true);
    expect(workerHasActiveTask(running, "stove-1")).toBe(false);
  });

  it("sets completedAt when the last task is finished", () => {
    const almostDone = stateWithDone(tasks.slice(0, -1).map((task) => task.id));
    const runningFinal = applyStart(almostDone, "garnish", expo, 1000);
    const complete = applyFinish(runningFinal, "garnish", expo, 7000);

    expect(complete.completedAt).toBe(7000);
    expect(Object.keys(complete.done)).toHaveLength(tasks.length);
  });
});
