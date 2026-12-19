import { render, userEvent, waitFor } from "@testing-library/react-native";
import { useRef, useState, type ComponentRef } from "react";
import { ScrollView, View } from "react-native";

import { Button } from "./button";
import { Field } from "./field";
import { ErrorAnchor, ErrorScrollScope, useScrollToError } from "./scroll-to-error";
import { Text } from "./text";

// The Jest mocks of View and ScrollView share their native methods across instances.
const nativeView = View.prototype as unknown as { measureLayout: jest.Mock };
const nativeScroll = ScrollView.prototype as unknown as { getInnerViewRef: jest.Mock; scrollTo: jest.Mock };

/** Where each marked View sits down the page, keyed by the text it holds. */
const TOPS: Record<string, number> = { banner: 900, Name: 400, Phone: 640 };

function Form({ invalid }: { invalid: readonly string[] }) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const errorScroll = useScrollToError(scrollRef);
  const [attempted, setAttempted] = useState(false);
  const errorFor = (label: string) => (attempted && invalid.includes(label) ? `${label} is wrong` : undefined);
  return (
    <ScrollView ref={scrollRef}>
      <ErrorScrollScope scroll={errorScroll}>
        <Field label="Name" error={errorFor("Name")}>
          <View />
        </Field>
        <Field label="Phone" error={errorFor("Phone")}>
          <View />
        </Field>
        {attempted && invalid.includes("banner") ? (
          <ErrorAnchor>
            <Text testID="banner">banner</Text>
          </ErrorAnchor>
        ) : null}
        <Button
          onPress={() => {
            setAttempted(true);
            errorScroll.showFirstError();
          }}
        >
          Submit
        </Button>
      </ErrorScrollScope>
    </ScrollView>
  );
}

/** The first label found in a View's children, which names the field or banner it wraps. */
function nameOf(node: unknown): string | undefined {
  if (typeof node === "string") return node in TOPS ? node : undefined;
  if (Array.isArray(node)) return node.map(nameOf).find(Boolean);
  const children = (node as { props?: { children?: unknown } } | null)?.props?.children;
  return children === undefined ? undefined : nameOf(children);
}

beforeEach(() => {
  nativeScroll.getInnerViewRef.mockReturnValue({});
  nativeScroll.scrollTo.mockClear();
  nativeView.measureLayout.mockImplementation(function (
    this: { props: unknown },
    _relativeTo: unknown,
    onSuccess: (x: number, y: number) => void,
  ) {
    onSuccess(0, TOPS[nameOf(this) ?? ""] ?? 0);
  });
});

async function submit(invalid: readonly string[]) {
  const view = await render(<Form invalid={invalid} />);
  await userEvent.setup().press(view.getByRole("button", { name: "Submit" }));
}

describe("useScrollToError", () => {
  it("goes to the topmost field showing an error, not the first one marked", async () => {
    await submit(["banner", "Phone", "Name"]);
    await waitFor(() => expect(nativeScroll.scrollTo).toHaveBeenLastCalledWith({ y: 376, animated: true }));
  });

  it("goes to a banner when no field has an error", async () => {
    await submit(["banner"]);
    await waitFor(() => expect(nativeScroll.scrollTo).toHaveBeenLastCalledWith({ y: 876, animated: true }));
  });

  it("takes a mark from the form that owns the ScrollView, without a scope", async () => {
    function OwnForm() {
      const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
      const errorScroll = useScrollToError(scrollRef);
      return (
        <ScrollView ref={scrollRef}>
          <ErrorAnchor scroll={errorScroll}>
            <Text testID="banner">banner</Text>
          </ErrorAnchor>
          <Button onPress={errorScroll.showFirstError}>Submit</Button>
        </ScrollView>
      );
    }
    const view = await render(<OwnForm />);
    await userEvent.setup().press(view.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(nativeScroll.scrollTo).toHaveBeenLastCalledWith({ y: 876, animated: true }));
  });

  it("stays put when nothing is wrong", async () => {
    await submit([]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(nativeScroll.scrollTo).not.toHaveBeenCalled();
  });
});
