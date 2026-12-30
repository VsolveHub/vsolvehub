import { fireEvent, render } from "@testing-library/react-native";
import { History } from "lucide-react-native";
import type { ComponentProps } from "react";

import { HeaderButton } from "@/features/pickup-drop";

import { StackHeader } from "./stack-header";

type Props = ComponentProps<typeof StackHeader>;

const goBack = jest.fn();
const BEHIND = { title: "Home", href: undefined };
const header = (options: Props["options"], back: Props["back"]) => (
  <StackHeader {...({ options, back, route: { key: "r", name: "history" }, navigation: { goBack } } as unknown as Props)} />
);

beforeEach(() => goBack.mockClear());

it("shows the page's title, goes back, and keeps the page's own action", async () => {
  const refresh = jest.fn();
  const view = await render(
    header({
      headerTitle: "Your bookings",
      headerRight: () => <HeaderButton label="Refresh bookings" icon={History} onPress={refresh} />,
    }, BEHIND),
  );

  expect(view.getByRole("header")).toHaveTextContent("Your bookings");
  expect(view.getAllByRole("button")).toHaveLength(2);
  await fireEvent.press(view.getByLabelText("Back"));
  await fireEvent.press(view.getByLabelText("Refresh bookings"));
  expect(goBack).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("has no back on a page that hides it, or with no page behind it", async () => {
  const view = await render(header({ headerTitle: "Your ride", headerBackVisible: false }, BEHIND));
  expect(view.queryByLabelText("Back")).toBeNull();

  await view.rerender(header({ headerTitle: "Rides" }, undefined));
  expect(view.queryByLabelText("Back")).toBeNull();
});
