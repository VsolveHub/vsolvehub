import { onBeforeSignOut, runBeforeSignOut } from "./before-sign-out";

const removals: (() => void)[] = [];
function register(task: () => Promise<void>): void {
  removals.push(onBeforeSignOut(task));
}

afterEach(() => {
  while (removals.length > 0) removals.pop()?.();
  jest.useRealTimers();
});

describe("work that must finish before sign-out", () => {
  it("runs every registered task before it resolves", async () => {
    const order: string[] = [];
    register(async () => {
      order.push("presence offline");
    });
    register(async () => {
      order.push("location stopped");
    });

    await runBeforeSignOut();

    expect(order.sort()).toEqual(["location stopped", "presence offline"]);
  });

  it("never keeps anyone signed in when a task fails, throws at once or hangs", async () => {
    jest.useFakeTimers();
    const later = jest.fn(async () => undefined);
    register(async () => {
      throw new Error("no signal");
    });
    register(() => {
      throw new Error("thrown before any promise");
    });
    register(() => new Promise<void>(() => undefined)); // never settles
    register(later);

    const done = runBeforeSignOut(5000);
    await jest.advanceTimersByTimeAsync(5000);

    await expect(done).resolves.toBeUndefined();
    expect(later).toHaveBeenCalled();
  });

  it("waits for a slow task up to its limit, not beyond", async () => {
    jest.useFakeTimers();
    let finished = false;
    register(
      () =>
        new Promise<void>((resolve) => {
          setTimeout(() => {
            finished = true;
            resolve();
          }, 1000);
        }),
    );
    const settled = jest.fn();

    const done = runBeforeSignOut(5000).then(settled);
    await jest.advanceTimersByTimeAsync(999);
    expect(settled).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    await done; // would time out if sign-out still waited for the five-second limit

    expect(finished).toBe(true);
    expect(settled).toHaveBeenCalled();
  });

  it("stops running a task once it is removed", async () => {
    const task = jest.fn(async () => undefined);
    const remove = onBeforeSignOut(task);
    remove();

    await runBeforeSignOut();

    expect(task).not.toHaveBeenCalled();
  });
});
