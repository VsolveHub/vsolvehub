/**
 * Work an app must finish while the session token is still valid, before signing out.
 *
 * The Partner app uses it to take an online Partner offline on the server and stop its location
 * service, so signing out never leaves the account available for jobs or a phone tracking
 * nobody. A task that fails or hangs never keeps anyone signed in: each is given a few seconds,
 * its errors are swallowed, and sign-out carries on.
 */
type BeforeSignOutTask = () => Promise<void>;

const tasks = new Set<BeforeSignOutTask>();

/** Run `task` before every sign-out from now on. Returns a function that removes it again. */
export function onBeforeSignOut(task: BeforeSignOutTask): () => void {
  tasks.add(task);
  return () => {
    tasks.delete(task);
  };
}

function settledWithin(work: Promise<void>, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    work.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}

/** Called by `useMobileLogout` before it ends the session. Never throws. */
export async function runBeforeSignOut(timeoutMs = 5000): Promise<void> {
  await Promise.all(
    [...tasks].map((task) => {
      let work: Promise<void>;
      try {
        work = task();
      } catch {
        work = Promise.resolve();
      }
      return settledWithin(work, timeoutMs);
    }),
  );
}
