import { ApiRequestError } from "@vsolve/api-client";
import { describe, expect, it } from "vitest";

import {
  FULL_TIME_WEEK,
  pinErrorKey,
  pinRequestStatus,
  pinResultView,
  type AreaPinResult,
} from "./partner-area-pins";

function answer(outcome: AreaPinResult["outcome"], extra: Partial<AreaPinResult> = {}): AreaPinResult {
  return {
    outcome,
    postal_code: "480107",
    place: "Chhindwara",
    area_name: "Chhindwara",
    distance_km: null,
    base_postal_code: "",
    leaving_area_names: [],
    ...extra,
  };
}

function refusal(status: number, code: string, retryable = false) {
  return new ApiRequestError(status, { code, message: "No.", details: null, retryable, request_id: "req_1" });
}

describe("pinResultView", () => {
  it("lets the Partner finish after anything that saved or changed nothing", () => {
    for (const outcome of ["ADDED", "ALREADY_YOURS", "REQUESTED", "AREA_FULL"] as const) {
      expect(pinResultView(answer(outcome)).next).toBe("done");
    }
    expect(pinResultView(answer("ADDED"))).toMatchObject({
      tone: "success",
      title: "presence.pins.added.title",
      params: { pin: "480107" },
    });
  });

  it("asks before moving the starting point, with the distance and the old PIN", () => {
    const view = pinResultView(answer("MOVE_NEEDED", { distance_km: 22, base_postal_code: "500032" }));
    expect(view.next).toBe("move");
    expect(view.params).toEqual({ pin: "480107", km: 22, base: "500032" });
  });

  it("offers hours or a chat for the two answers the Partner cannot settle alone", () => {
    expect(pinResultView(answer("HOURS_NEEDED")).next).toBe("hours");
    expect(pinResultView(answer("NOT_ALLOWED")).next).toBe("chat");
  });
});

describe("pinRequestStatus", () => {
  it("names each waiting status", () => {
    expect(pinRequestStatus("WAITING")).toBe("presence.pins.status.waiting");
    expect(pinRequestStatus("AREA_FULL")).toBe("presence.pins.status.full");
    expect(pinRequestStatus("READY")).toBe("presence.pins.status.open");
  });
});

describe("pinErrorKey", () => {
  it("explains the limit with the number allowed", () => {
    expect(pinErrorKey(refusal(409, "partner_area_requests_limit"), 5)).toEqual({
      key: "presence.pins.limit",
      params: { max: 5 },
    });
  });

  it("tells a PIN the map cannot place apart from a map that is down", () => {
    expect(pinErrorKey(refusal(422, "postal_code_not_located"), 5).key).toBe("presence.pins.notLocated");
    expect(pinErrorKey(refusal(503, "postal_code_not_located", true), 5).key).toBe("presence.pins.failed");
    expect(pinErrorKey(new Error("offline"), 5).key).toBe("presence.pins.failed");
  });
});

describe("FULL_TIME_WEEK", () => {
  it("is Monday to Saturday, 9 AM to 6 PM, one window a day", () => {
    expect(FULL_TIME_WEEK.map((day) => day.weekday)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(new Set(FULL_TIME_WEEK.map((day) => `${day.starts_at}-${day.ends_at}`))).toEqual(new Set(["09:00-18:00"]));
  });
});
