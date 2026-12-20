import { cleanup, fireEvent, render, screen } from "@testing-library/react-native";

import { EMPTY_EXTRA_FILTERS, type StayExtraFilters } from "../model";
import { ExtraFilters } from "./extra-filters";

afterEach(cleanup);

async function setup(extras: StayExtraFilters = EMPTY_EXTRA_FILTERS) {
  const onChange = jest.fn();
  await render(<ExtraFilters extras={extras} onChange={onChange} />);
  return onChange;
}

describe("stay extra filters", () => {
  it("offers floor, room sharing and the new amenities", async () => {
    await setup();
    for (const label of ["Ground", "1st", "4th+", "Single", "4+ Sharing", "CCTV", "Laundry", "Hot water"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it("picks a floor and a sharing choice, and picking it again clears it", async () => {
    const onChange = await setup();
    await fireEvent.press(screen.getByText("Ground"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ floor: "ground" }));
    await fireEvent.press(screen.getByText("4+ Sharing"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ sharing: 4 }));

    await cleanup();
    const again = await setup({ ...EMPTY_EXTRA_FILTERS, floor: "2", sharing: 2 });
    await fireEvent.press(screen.getByText("2nd"));
    expect(again).toHaveBeenLastCalledWith(expect.objectContaining({ floor: undefined }));
    await fireEvent.press(screen.getByText("Double"));
    expect(again).toHaveBeenLastCalledWith(expect.objectContaining({ sharing: undefined }));
  });

  it("shows chosen dates and clears both at once", async () => {
    const onChange = await setup({ ...EMPTY_EXTRA_FILTERS, checkIn: "2027-01-10", checkOut: "2027-02-10" });
    expect(screen.getByText("Move-in 10/01/2027")).toBeTruthy();
    expect(screen.getByText("Move-out 10/02/2027")).toBeTruthy();
    await fireEvent.press(screen.getByText("Clear dates"));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ checkIn: undefined, checkOut: undefined }),
    );
  });

  it("asks for a move-out only once a move-in is chosen", async () => {
    await setup();
    expect(screen.getByText("Move-in date")).toBeTruthy();
    expect(screen.queryByText("Move-out date")).toBeNull();
  });

  it("sets non-AC and no food through the page, and keeps the two bathroom choices apart", async () => {
    const onChange = jest.fn();
    const onAcChange = jest.fn();
    const onFoodChange = jest.fn();
    await render(
      <ExtraFilters
        extras={{ ...EMPTY_EXTRA_FILTERS, attachedBathroom: true }}
        onChange={onChange}
        ac={true}
        onAcChange={onAcChange}
        food={false}
        onFoodChange={onFoodChange}
      />,
    );
    await fireEvent.press(screen.getByText("Non-AC"));
    expect(onAcChange).toHaveBeenLastCalledWith(false);
    await fireEvent.press(screen.getByText("No food"));
    expect(onFoodChange).toHaveBeenLastCalledWith(undefined);
    await fireEvent.press(screen.getByText("Meals included"));
    expect(onFoodChange).toHaveBeenLastCalledWith(true);
    await fireEvent.press(screen.getByText("Shared bathroom"));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ sharedBathroom: true, attachedBathroom: false }),
    );
  });

  it("picks rules and a stay duration, and shows distance only with a searched place", async () => {
    const onChange = await setup({ ...EMPTY_EXTRA_FILTERS, rules: ["pets"] });
    expect(screen.queryByText("Within 5 km")).toBeNull();
    await fireEvent.press(screen.getByText("No curfew"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ rules: ["pets", "no_curfew"] }));
    await fireEvent.press(screen.getByText("Pets allowed"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ rules: [] }));
    await fireEvent.press(screen.getByText("3+ months"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ stayLength: "LONG" }));

    await cleanup();
    const near = jest.fn();
    await render(<ExtraFilters extras={EMPTY_EXTRA_FILTERS} onChange={near} showDistance />);
    await fireEvent.press(screen.getByText("Within 5 km"));
    expect(near).toHaveBeenLastCalledWith(expect.objectContaining({ radiusKm: 5 }));
  });
});
