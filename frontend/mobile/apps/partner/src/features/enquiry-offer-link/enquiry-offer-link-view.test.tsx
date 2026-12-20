import { ApiRequestError } from "@vsolve/api-client";
import { fireEvent, render } from "@testing-library/react-native";

import { EnquiryOfferLinkView } from "./enquiry-offer-link-view";

const mockReplace = jest.fn();
const mockAccept = { mutate: jest.fn(), error: null as unknown };
const mockDecline = { mutate: jest.fn(), error: null as unknown };

jest.mock("expo-router", () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock("@/features/enquiry/queries", () => ({
  ...jest.requireActual("@/features/enquiry/queries"),
  useAcceptEnquiry: () => mockAccept,
  useDeclineEnquiry: () => mockDecline,
}));

function refusal(status: number, code: string) {
  return new ApiRequestError(status, { code, message: "No.", details: null, retryable: false, request_id: "r" });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAccept.error = null;
  mockDecline.error = null;
});

describe("/enquiry-offer", () => {
  it("takes the enquiry once, then opens it", async () => {
    mockAccept.mutate.mockImplementation((_input, options) => options.onSuccess());
    const view = await render(<EnquiryOfferLinkView invitationId="inv-1" action="accept" />);
    await view.rerender(<EnquiryOfferLinkView invitationId="inv-1" action="accept" />);

    expect(mockAccept.mutate).toHaveBeenCalledTimes(1);
    expect(mockDecline.mutate).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/work/enquiries/inv-1");
  });

  it("passes once with the no-reason code, then goes to Work", async () => {
    mockDecline.mutate.mockImplementation((_input, options) => options.onSuccess());
    await render(<EnquiryOfferLinkView invitationId="inv-1" action="decline" />);

    expect(mockDecline.mutate).toHaveBeenCalledTimes(1);
    expect(mockDecline.mutate.mock.calls[0][0]).toEqual({ reasonCode: "OTHER" });
    expect(mockAccept.mutate).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/work");
  });

  it("only opens the enquiry when no button was pressed", async () => {
    await render(<EnquiryOfferLinkView invitationId="inv-1" />);

    expect(mockAccept.mutate).not.toHaveBeenCalled();
    expect(mockDecline.mutate).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/work/enquiries/inv-1");
  });

  it("ignores an unknown action and goes to Work when the link names no enquiry", async () => {
    await render(<EnquiryOfferLinkView action="accept" />);

    expect(mockAccept.mutate).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/work");
  });

  it("shows the spinner while the answer is being sent", async () => {
    const view = await render(<EnquiryOfferLinkView invitationId="inv-1" action="accept" />);

    expect(view.getByRole("progressbar")).toBeTruthy();
  });

  it("says why an expired offer could not be taken, with a way back to Work", async () => {
    mockAccept.error = refusal(409, "m2_invitation_expired");
    const view = await render(<EnquiryOfferLinkView invitationId="inv-1" action="accept" />);

    expect(view.queryByRole("progressbar")).toBeNull();
    await fireEvent.press(view.getByText("Back"));
    expect(mockReplace).toHaveBeenLastCalledWith("/work");
  });

  it("opens the enquiry, not Work, when the same answer is still being processed", async () => {
    mockDecline.error = refusal(409, "idempotency_in_progress");
    const view = await render(<EnquiryOfferLinkView invitationId="inv-1" action="decline" />);

    await fireEvent.press(view.getByText("Back"));
    expect(mockReplace).toHaveBeenLastCalledWith("/work/enquiries/inv-1");
  });
});
