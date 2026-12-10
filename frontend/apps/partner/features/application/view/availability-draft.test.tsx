import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { withI18n } from "@/i18n/test-utils";
import { AvailabilityEditor } from "./availability-editor";
import type { DraftPeriod } from "../model/schedule";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("./apply-shell", () => ({ ApplyDock: ({ children }: { children: ReactNode }) => <footer>{children}</footer> }));

it("preserves edited profile hours when the query refetches", async () => {
  const save = vi.fn();
  const initial: DraftPeriod = { key: "mon", weekday: 0, serviceAreaId: "area", startsAt: "09:00", endsAt: "18:00", endsNextDay: false };
  const ui = (period: DraftPeriod) => withI18n(<AvailabilityEditor areas={[{ id: "area", label: "Area" }]} initialPeriods={[period]} onSave={save} backHref="/me/profile" nextHref="/me/profile" autoSaveOnLeave={false} />);
  const view = render(ui(initial));
  fireEvent.click(screen.getByRole("button", { name: "Clear Monday" }));
  view.rerender(ui({ ...initial, startsAt: "10:00" }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save Hours" })); });
  expect(save).toHaveBeenCalledWith([]);
});
