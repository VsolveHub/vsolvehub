import { render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { PROJECT_WORDING } from "../model/engagement-copy";
import { EngagementHistory } from "./engagement-history";

let mockEvents: Record<string, unknown>;

jest.mock("@/features/engagement/queries", () => ({ usePartnerEngagementEvents: () => mockEvents }));

const show = () =>
  render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <EngagementHistory engagement={{ id: "e1" } as never} wording={PROJECT_WORDING} />
    </I18nProvider>,
  );

describe("EngagementHistory", () => {
  it("shows nothing while loading", async () => {
    mockEvents = { isPending: true, isError: false };
    const view = await show();
    expect(view.queryByText("What has happened")).toBeNull();
  });

  it("tells a clock's decision from a person's", async () => {
    mockEvents = {
      isPending: false,
      isError: false,
      data: {
        events: [
          { id: "1", reason: "Review window closed", to_status: "APPROVED", occurred_at: "2026-03-01T10:00:00Z", actor_is_system: true },
          { id: "2", reason: "", to_status: "DISPUTED", occurred_at: "2026-03-02T10:00:00Z", actor_is_system: false },
        ],
      },
    };
    const view = await show();
    expect(view.getByText("What has happened")).toBeTruthy();
    expect(view.getByText("Review window closed")).toBeTruthy();
    expect(view.getByText("DISPUTED")).toBeTruthy();
    expect(view.getByText("Recorded automatically by Vsolve, not by a person.")).toBeTruthy();
    expect(view.getByText("Recorded when somebody acted on this project.")).toBeTruthy();
  });
});
