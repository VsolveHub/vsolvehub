import { FontScaleCap } from "@vsolve/mobile-ui";
import { act, fireEvent, render } from "@testing-library/react-native";

import { EMPTY_PLACE } from "@/features/browse/nearby";
import { ExpoSpeechRecognitionModule as speech, heard, resetSpeech } from "@/test/fake-speech-recognition";
import { StaySidebarFilters, type StaySidebarFiltersProps } from "./stay-sidebar-filters";

jest.mock("expo-speech-recognition", () => jest.requireActual("@/test/fake-speech-recognition"));

async function renderFilters(overrides: Partial<StaySidebarFiltersProps> = {}) {
  const props: StaySidebarFiltersProps = {
    draftQuery: "",
    onDraftQueryChange: jest.fn(),
    onSearchSubmit: jest.fn(),
    draftPlace: EMPTY_PLACE,
    appliedPlace: EMPTY_PLACE,
    onPlaceChange: jest.fn(),
    subServices: [{ id: "svc-1", name: "PG", slug: "pg", variants: [] }],
    selectedServiceSlug: undefined,
    onSelectServiceSlug: jest.fn(),
    filterAc: undefined,
    onToggleAc: jest.fn(),
    filterFood: undefined,
    onToggleFood: jest.fn(),
    tenantPreference: undefined,
    onSelectTenantPreference: jest.fn(),
    sort: "newest",
    onSelectSort: jest.fn(),
    minPrice: undefined,
    maxPrice: undefined,
    onPriceChange: jest.fn(),
    hasActiveFilters: false,
    onClearFilters: jest.fn(),
    ...overrides,
  };

  const view = await render(
    <FontScaleCap max={1}>
      <StaySidebarFilters {...props} />
    </FontScaleCap>,
  );

  return { props, ...view };
}

describe("StaySidebarFilters", () => {
  beforeEach(resetSpeech);

  it("searches with spoken words at once, with no Apply press, for the name and the place", async () => {
    const { props, getAllByLabelText } = await renderFilters();
    const [nameMic, placeMic] = getAllByLabelText("Search by voice");

    await act(async () => {
      fireEvent.press(nameMic!);
    });
    await act(async () => {
      heard("PG", true);
      speech.emit("end");
    });
    expect(props.onDraftQueryChange).toHaveBeenCalledWith("PG");
    expect(props.onSearchSubmit).toHaveBeenCalledWith("PG");

    await act(async () => {
      fireEvent.press(placeMic!);
    });
    await act(async () => heard("Gachibowli", false));
    expect(props.onPlaceChange).toHaveBeenLastCalledWith({ ...EMPTY_PLACE, name: "Gachibowli" }, false);
    await act(async () => heard("Gachibowli", true));
    expect(props.onPlaceChange).toHaveBeenLastCalledWith({ ...EMPTY_PLACE, name: "Gachibowli" }, true);
  });

  it("keeps inputs at website scale inside FontScaleCap and clears search immediately", async () => {
    const { props, getByLabelText } = await renderFilters({ draftQuery: "sunrise" });

    const searchInput = getByLabelText("Search stays");
    const placeInput = getByLabelText("City or area");
    expect(searchInput.props.maxFontSizeMultiplier).toBe(1);
    expect(placeInput.props.maxFontSizeMultiplier).toBe(1);

    await fireEvent.press(getByLabelText("Clear search"));
    expect(props.onDraftQueryChange).toHaveBeenCalledWith("");
    expect(props.onSearchSubmit).toHaveBeenCalledWith("");
  });

  it("shows Nearest First when a location point is applied and lets users pick a sort option", async () => {
    const { props, getByLabelText, getByText, queryByText } = await renderFilters({
      appliedPlace: { name: "Madhapur", latitude: 17.44, longitude: 78.39, source: "place" },
    });

    expect(getByText("Nearest First")).toBeTruthy();

    await fireEvent.press(getByLabelText("Sort by"));
    await fireEvent.press(getByText("Price: Low to High"));

    expect(props.onSelectSort).toHaveBeenCalledWith("price_asc");
    expect(queryByText("Top Rated")).toBeNull();
  });

  it("toggles amenities, tenant preference, stay type, price range, and closes sort menu on Reset", async () => {
    const { props, getByLabelText, getByText, queryByText } = await renderFilters({
      hasActiveFilters: true,
    });

    await fireEvent.press(getByText("AC Included"));
    expect(props.onToggleAc).toHaveBeenCalledTimes(1);

    await fireEvent.press(getByText("Meals Included"));
    expect(props.onToggleFood).toHaveBeenCalledTimes(1);

    await fireEvent.press(getByText("Women"));
    expect(props.onSelectTenantPreference).toHaveBeenCalledWith("BACHELOR_FEMALE");

    await fireEvent.press(getByText("PG"));
    expect(props.onSelectServiceSlug).toHaveBeenCalledWith("pg");

    const slider = getByLabelText("Monthly price range");
    await fireEvent(slider, "accessibilityAction", { nativeEvent: { actionName: "increment" } });
    expect(props.onPriceChange).toHaveBeenCalledWith(10_000, undefined);

    await fireEvent.press(getByLabelText("Sort by"));
    expect(getByText("Top Rated")).toBeTruthy();
    await fireEvent.press(getByText("Reset"));
    expect(props.onClearFilters).toHaveBeenCalledTimes(1);
    expect(queryByText("Top Rated")).toBeNull();
  });

  it("moves only the handle that was picked up, and searches once when the finger lifts", async () => {
    const { props, getByLabelText, getByText } = await renderFilters({ minPrice: 30_000, maxPrice: 1_420_000 });
    const slider = getByLabelText("Monthly price range");
    const touch = (locationX: number, pageX: number) => ({ nativeEvent: { locationX, pageX } });
    await fireEvent(slider, "layout", { nativeEvent: { layout: { width: 200 } } });

    // 20px of a 200px track is ₹2,000 of ₹20,000. The finger then crosses the other handle.
    await fireEvent(slider, "responderGrant", touch(140, 160));
    await fireEvent(slider, "responderMove", touch(5, 120));
    expect(getByText("₹300 – ₹10k")).toBeTruthy();
    await fireEvent(slider, "responderMove", touch(5, 10));
    expect(getByText("₹300 – ₹400")).toBeTruthy();
    await fireEvent(slider, "responderMove", touch(5, 100));
    expect(props.onPriceChange).not.toHaveBeenCalled();

    await fireEvent(slider, "responderRelease", touch(5, 100));
    expect(props.onPriceChange).toHaveBeenCalledTimes(1);
    expect(props.onPriceChange).toHaveBeenCalledWith(30_000, 800_000);
  });
});
