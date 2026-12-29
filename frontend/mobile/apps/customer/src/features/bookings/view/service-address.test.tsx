import { render, screen } from "@testing-library/react-native";

import { group } from "../fixtures";
import { ServiceAddress } from "./service-address";

it("shows the whole address and the landmark", async () => {
  await render(<ServiceAddress address={group().service_address} />);
  expect(screen.getByText("Service address")).toBeTruthy();
  expect(screen.getByText("Flat 402, Lotus Residency, Gachibowli, Hyderabad, 500032")).toBeTruthy();
  expect(screen.getByText("Near City bakery")).toBeTruthy();
});

it("shows nothing when the server has not sent one", async () => {
  await render(<ServiceAddress address={undefined} />);
  expect(screen.queryByText("Service address")).toBeNull();
});
