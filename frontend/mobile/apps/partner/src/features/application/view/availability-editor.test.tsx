import { act, fireEvent, render } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactElement } from "react";

import { ApplyDockContext, type DockConfig } from "../model/dock-context";
import type { DraftPeriod } from "../model/schedule";
import { AvailabilityEditor } from "./availability-editor";

const mockPush = router.push as jest.Mock;

const monday: DraftPeriod = {
  key: "mon-1",
  weekday: 0,
  startsAt: "09:00",
  endsAt: "18:00",
  endsNextDay: false,
  serviceAreaId: "area-1",
} as DraftPeriod;

function mount(props: Partial<React.ComponentProps<typeof AvailabilityEditor>> = {}) {
  const docks: (DockConfig | null)[] = [];
  const ui: ReactElement = (
    <ApplyDockContext.Provider
      value={{ dockConfig: null, registerDock: (config) => void docks.push(config), scrollFieldIntoView: () => {} }}
    >
      <AvailabilityEditor
        areas={[{ id: "area-1", label: "Madhapur" }]}
        initialPeriods={[monday]}
        onSave={jest.fn()}
        backHref="/apply/areas"
        nextHref="/apply/documents"
        nextStepName="Documents"
        // Most cases here are about the dock; the agreement has its own cases below.
        agreed
        {...props}
      />
    </ApplyDockContext.Provider>
  );
  return { ui, docks };
}

const lastDock = (docks: (DockConfig | null)[]) => docks.filter(Boolean).at(-1) as DockConfig;

beforeEach(() => mockPush.mockClear());

describe("AvailabilityEditor", () => {
  it("has no button row of its own: Back and Continue belong to the apply dock", async () => {
    // Regression: "Back", "Save Hours" and "Review Application" were drawn under the list in one
    // row that ran off the right edge of a phone, and the last one skipped Documents.
    const { ui } = mount();
    const view = await render(ui);
    expect(view.queryByText("Save Hours")).toBeNull();
    expect(view.queryByText("Review Application")).toBeNull();
    expect(view.queryByText("Back")).toBeNull();
  });

  it("registers the real previous and next steps with the dock", async () => {
    const { ui, docks } = mount();
    await render(ui);
    const dock = lastDock(docks);
    expect(dock.backHref).toBe("/apply/areas");
    expect(dock.nextStepName).toBe("Documents");
    expect(dock.label).toBe("Continue");
  });

  it("goes straight to the next step when nothing has changed", async () => {
    const onSave = jest.fn<Promise<void>, [readonly DraftPeriod[], boolean, boolean, boolean]>().mockResolvedValue(undefined);
    const { ui, docks } = mount({ onSave });
    await render(ui);
    await act(async () => lastDock(docks).onCommit());
    expect(onSave).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/apply/documents");
  });

  it("saves the changed hours first and moves on only once the server accepted them", async () => {
    let finish!: () => void;
    const onSave = jest.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const { ui, docks } = mount({ onSave });
    const view = await render(ui);
    await fireEvent.press(view.getByText("Sunday"));

    expect(lastDock(docks).label).toBe("Save and Continue");
    await act(async () => lastDock(docks).onCommit());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();

    await act(async () => finish());
    expect(mockPush).toHaveBeenCalledWith("/apply/documents");
  });

  it("sends a single week to the parent even for multiple areas", async () => {
    const onSave = jest.fn<Promise<void>, [readonly DraftPeriod[], boolean, boolean, boolean]>().mockResolvedValue(undefined);
    const { ui, docks } = mount({ onSave, initialPeriods: [],
      areas: [{ id: "area-1", label: "Madhapur" }, { id: "area-2", label: "Kondapur" }],
    });
    const view = await render(ui);
    expect(onSave).not.toHaveBeenCalled();
    await fireEvent.press(view.getByText("Saturday"));
    await act(async () => lastDock(docks).onCommit());
    expect(onSave.mock.calls[0]![0].map(p => p.weekday)).toEqual([0, 1, 2, 3, 4]);
  });

  it("asks for the scheduled agreement, never pre-ticked, before scheduled hours are sent", async () => {
    const onSave = jest.fn<Promise<void>, [readonly DraftPeriod[], boolean, boolean, boolean]>().mockResolvedValue(undefined);
    const { ui, docks } = mount({ onSave, agreed: false });
    const view = await render(ui);
    const box = view.getByRole("checkbox", { name: /I agree that VSolveHub/ });
    expect(box.props.accessibilityState?.checked).toBe(false);
    expect(view.getByText(/Tick the box to get scheduled jobs/)).toBeTruthy();
    expect(lastDock(docks).proceedDisabled).toBe(true);
    await act(async () => lastDock(docks).onCommit());
    expect(onSave).not.toHaveBeenCalled();

    await fireEvent.press(box);
    expect(lastDock(docks).proceedDisabled).toBe(false);
    await act(async () => lastDock(docks).onCommit());
    // Hours unchanged, so only the agreement goes to the server.
    expect(onSave).toHaveBeenCalledWith([monday], false, false, true);
    expect(mockPush).toHaveBeenCalledWith("/apply/documents");
  });

  it("needs no agreement for instant jobs only", async () => {
    const onSave = jest.fn<Promise<void>, [readonly DraftPeriod[], boolean, boolean, boolean]>().mockResolvedValue(undefined);
    const { ui, docks } = mount({ onSave, agreed: false });
    const view = await render(ui);
    await fireEvent.press(view.getByText("Instant only"));
    expect(view.queryByRole("checkbox", { name: /I agree that VSolveHub/ })).toBeNull();
    await act(async () => lastDock(docks).onCommit());
    expect(onSave).toHaveBeenCalledWith([monday], true, false, false);
  });

  it("does not ask again once the partner has agreed", async () => {
    const { ui } = mount();
    const view = await render(ui);
    expect(view.queryByRole("checkbox", { name: /I agree that VSolveHub/ })).toBeNull();
    expect(view.getByText(/agreed to automatic scheduled jobs/)).toBeTruthy();
  });

  it("clears the dock when the screen goes away", async () => {
    const { ui, docks } = mount();
    const view = await render(ui);
    await view.unmount();
    expect(docks.at(-1)).toBeNull();
  });

  it("shows a save error in the dock instead of under the list", async () => {
    const { ui, docks } = mount({ saveError: "Your hours were not saved." });
    await render(ui);
    expect(lastDock(docks).refusal).toEqual({
      title: "We could not save your hours",
      message: "Your hours were not saved.",
    });
  });
});

it("saves profile hours without depending on the onboarding dock", async () => {
  const onSave = jest.fn<Promise<void>, [readonly DraftPeriod[], boolean, boolean, boolean]>().mockResolvedValue(undefined);
  const { ui, docks } = mount({ standalone: true, onSave, nextHref: "/me/profile" });
  const view = await render(ui);
  expect(docks.filter(Boolean)).toHaveLength(0);
  await fireEvent.press(view.getByText("Sunday"));
  await fireEvent.press(view.getByText("Save and Continue"));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith("/me/profile");
});

it("retains a dirty hours draft when a refetch supplies different initial periods", async () => {
  const onSave = jest.fn<Promise<void>, [readonly DraftPeriod[], boolean, boolean, boolean]>().mockResolvedValue(undefined);
  const original = mount({ standalone: true, onSave });
  const view = await render(original.ui);
  await fireEvent.press(view.getByText("Sunday"));
  await view.rerender(mount({ standalone: true, onSave, initialPeriods: [{ ...monday, startsAt: "10:00" }] }).ui);
  await fireEvent.press(view.getByText("Save and Continue"));
  expect(onSave.mock.calls[0]![0]).toEqual([monday, expect.objectContaining({ weekday: 6 })]);
});
