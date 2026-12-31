import { requireOptionalNativeModule } from "expo";
import { Share } from "react-native";

import { sharePdf } from "@/lib/pdf-document";

import type { QuoteCardView } from "../adapters";
import { shareEstimatePdf } from "./estimate-pdf";

jest.mock("expo", () => ({ requireOptionalNativeModule: jest.fn() }));
jest.mock("expo-file-system", () => ({ File: jest.fn() }));
jest.mock("@/lib/pdf-document", () => ({ sharePdf: jest.fn(() => Promise.resolve()) }));

const card = {
  proposalId: "12345678-abcd",
  vendorName: "Ravi",
  payableLabel: "₹1,200",
  revision: 1,
  materialFulfilmentMode: "CUSTOMER_SUPPLIED",
  includedSupplyList: [],
  materialList: [],
  stages: [],
  inclusions: ["Wiring"],
  exclusions: [],
  scopeSummary: null,
  warrantyTerms: null,
  rateLabel: null,
  discountPaise: 0,
  taxBasis: "INCLUSIVE",
  taxLabel: "₹183",
  validUntil: null,
  completionDays: null,
  isExpired: false,
  brandTierLabel: null,
} as unknown as QuoteCardView;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction", activityType: undefined });
});

it("shares the estimate as text when the installed app has no print module", async () => {
  jest.mocked(requireOptionalNativeModule).mockReturnValue(null);
  await shareEstimatePdf(card, [], "Electrician");
  expect(Share.share).toHaveBeenCalledWith({
    title: "Ravi — ₹1,200",
    message: "Ravi — ₹1,200\nIncludes: Wiring\nShared from Vsolve",
  });
  expect(sharePdf).not.toHaveBeenCalled();
});
