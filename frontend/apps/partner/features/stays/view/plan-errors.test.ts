import { ApiRequestError } from "@vsolve/api-client";
import { describe, expect, it } from "vitest";

import { planErrorText } from "./plan-errors";

const t = (key: string) => key;

function refusal(code: string) {
  return new ApiRequestError(409, {
    code,
    message: "refused",
    details: null,
    retryable: false,
    request_id: "request-1",
  });
}

describe("plan refusal text", () => {
  it("names each plan and consent refusal", () => {
    expect(planErrorText(refusal("plan_property_limit_reached"), t)).toBe("stays.plans.limitReached");
    expect(planErrorText(refusal("plan_room_limit_reached"), t)).toBe("stays.plans.roomLimitReached");
    expect(planErrorText(refusal("contact_consent_required"), t)).toBe("stays.consent.required");
  });

  it("leaves other errors to the general message", () => {
    expect(planErrorText(refusal("something_else"), t)).toBeNull();
    expect(planErrorText(new Error("boom"), t)).toBeNull();
  });
});
