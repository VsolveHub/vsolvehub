import { fireEvent, render } from "@testing-library/react-native";

import type { ServiceCard } from "@/features/catalog/client-queries";
import { CartSuggestions } from "./cart-suggestions";

const mockPush = jest.fn();
const mockAdd = jest.fn();
let mockDetail: Record<string, unknown> = {};

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/features/catalog/client-queries", () => ({
  ...jest.requireActual("@/features/catalog/client-queries"),
  useServiceDetail: () => mockDetail,
}));

jest.mock("@/features/checkout/queries", () => {
  const idle = () => ({ mutate: jest.fn(), isPending: false, isError: false, error: null });
  return {
    useCart: () => ({ data: { version: 5, items: [] }, isLoading: false }),
    useAddCartItem: () => ({ ...idle(), mutate: mockAdd }),
    useUpdateCartItem: idle,
    useRemoveCartItem: idle,
  };
});

const PAINTING: ServiceCard = {
  slug: "wall-painting",
  category_slug: "painting",
  name: "Wall Painting",
  short_description: "Fresh coat for a room.",
  starting_price: { amount_paise: 49900 },
  bookable_variant_id: null,
} as unknown as ServiceCard;

function variant(id: string, name: string, paise: number) {
  return {
    id,
    name,
    description: "",
    image_url: "",
    starting_price: { amount_paise: paise },
    minimum_service_subtotal: { amount_paise: 0 },
    task_lines: [],
  };
}

beforeEach(() => {
  mockPush.mockClear();
  mockAdd.mockClear();
  mockDetail = {
    isPending: false,
    isError: false,
    data: {
      slug: "wall-painting",
      name: "Wall Painting",
      short_description: "Fresh coat for a room.",
      description: "",
      cover: null,
      request_archetypes: [],
      variants: [variant("v-1bhk", "1 BHK", 49900), variant("v-2bhk", "2 BHK", 79900)],
    },
  };
});

test("Choose an option lists the service's options over the cart instead of leaving it", async () => {
  const view = await render(
    <CartSuggestions suggestions={[PAINTING]} onAdd={jest.fn()} addingVariantId={null} isAdding={false} />,
  );

  await fireEvent.press(view.getByText("Choose an option"));

  expect(mockPush).not.toHaveBeenCalled();
  expect(view.getByText("What you can book")).toBeTruthy();
  expect(view.getByText("1 BHK")).toBeTruthy();
  expect(view.getByText("2 BHK")).toBeTruthy();

  // Nothing is added until the customer picks one.
  expect(mockAdd).not.toHaveBeenCalled();
  await fireEvent.press(view.getAllByText("Add to Cart")[1]);
  expect(mockAdd).toHaveBeenCalledWith({ expectedCartVersion: 5, variantId: "v-2bhk", quantity: 1 });
});

test("the options sheet stays open when the suggestion strip empties after an add", async () => {
  const view = await render(
    <CartSuggestions suggestions={[PAINTING]} onAdd={jest.fn()} addingVariantId={null} isAdding={false} />,
  );
  await fireEvent.press(view.getByText("Choose an option"));

  await view.rerender(
    <CartSuggestions suggestions={[]} onAdd={jest.fn()} addingVariantId={null} isAdding={false} />,
  );

  expect(view.getByText("What you can book")).toBeTruthy();
  expect(view.queryByText("Add to the same visit")).toBeNull();
});

test("a service that starts with a request still opens its own page", async () => {
  mockDetail = {
    isPending: false,
    isError: false,
    data: { ...(mockDetail.data as object), request_archetypes: ["A5_CUSTOM_PROJECT"] },
  };
  const view = await render(
    <CartSuggestions suggestions={[PAINTING]} onAdd={jest.fn()} addingVariantId={null} isAdding={false} />,
  );

  await fireEvent.press(view.getByText("Choose an option"));

  expect(mockPush).toHaveBeenCalledWith("/catalog/painting/wall-painting");
  expect(view.queryByText("What you can book")).toBeNull();
});

test("shows the service's photo, and its icon when it has none", async () => {
  const withPhoto = {
    ...PAINTING,
    cover: { url: "https://media.example.test/painting.jpg", alt_text: "A painter at work" },
  } as unknown as ServiceCard;
  const view = await render(
    <CartSuggestions suggestions={[withPhoto]} onAdd={jest.fn()} addingVariantId={null} isAdding={false} />,
  );

  expect(view.getByLabelText("A painter at work")).toBeTruthy();

  await view.rerender(
    <CartSuggestions
      suggestions={[{ ...PAINTING, slug: "no-photo", cover: null } as ServiceCard]}
      onAdd={jest.fn()}
      addingVariantId={null}
      isAdding={false}
    />,
  );
  expect(view.queryByLabelText("A painter at work")).toBeNull();
  expect(view.getByText("Wall Painting")).toBeTruthy();
});
