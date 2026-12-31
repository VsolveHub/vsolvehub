import { rideTextSize, tabLabelScale, tabLabelSize, titleSize, widthScale } from "./fluid-type";

const NAMES = ["Rides", "Parcel", "Outstation", "Rental"];

test("scales the type with the screen's width, as the preview's clamp() sizes do", () => {
  expect(widthScale(320)).toBe(0.88);
  expect(widthScale(390)).toBe(1);
  expect(widthScale(430)).toBeCloseTo(1.103, 3);
  expect(widthScale(768)).toBe(1.15);
});

test("shrinks text on a small phone and grows it on a large one, never under 12 points", () => {
  expect(rideTextSize(14, 320)).toBe(12.3);
  expect(rideTextSize(36, 320)).toBe(31.7);
  expect(rideTextSize(12, 320)).toBe(12);
  expect(rideTextSize(16, 390)).toBe(16);
  expect(rideTextSize(16, 430)).toBe(17.6);
  expect(rideTextSize(16, 768)).toBe(18.4);
});

test("sizes the titles as the preview does, from 17 to 22 points", () => {
  expect(titleSize(320)).toBe(17);
  expect(titleSize(390)).toBe(19.5);
  expect(titleSize(430)).toBe(21.5);
  expect(titleSize(768)).toBe(22);
});

test("sizes the tab names as the preview does, from 12 to 16 points", () => {
  expect(tabLabelSize(320)).toBe(12);
  expect(tabLabelSize(390)).toBe(13.8);
  expect(tabLabelSize(430)).toBe(15.2);
  expect(tabLabelSize(600)).toBe(16);
});

test("lets large text grow the tab names only while the longest still fits its tab", () => {
  // A 320-point phone: four 72-point tabs, so "Outstation" may grow only a little.
  expect(tabLabelScale(72, 12, NAMES, 1.3)).toBeCloseTo(1.09, 2);
  // A wide phone, or two tabs: the app's whole allowance.
  expect(tabLabelScale(184, 16, NAMES, 1.3)).toBe(1.3);
  // Never below the phone's normal size.
  expect(tabLabelScale(40, 16, NAMES, 1.3)).toBe(1);
  // A page that allows no growth keeps none.
  expect(tabLabelScale(184, 16, NAMES, 1)).toBe(1);
});
