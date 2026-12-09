// Ported from frontend/apps/customer/features/visit/dispute-report.test.ts
import { DISPUTE_REASON_MAX, clipText, disputeReason, noteRoom } from "./dispute-report";

describe("disputeReason", () => {
  test("joins the picked problems in the list's order, then the note", () => {
    expect(disputeReason(["Poor quality", "Not finished"], "  Door still squeaks ")).toBe(
      "Not finished, Poor quality — Door still squeaks",
    );
  });

  test("leaves the separator out without a note", () => {
    expect(disputeReason(["Not working"], "   ")).toBe("Not working");
  });

  test("never passes the server's 240 characters, however long the note", () => {
    const reason = disputeReason(["Not finished", "Damage at home"], "x".repeat(500));
    expect(reason.length).toBe(DISPUTE_REASON_MAX);
  });

  test("counts and cuts whole characters, never half an emoji", () => {
    // "🙂" is one character to the server but two UTF-16 halves here.
    const reason = disputeReason(["Not working"], "🙂".repeat(300));
    const chars = Array.from(reason);
    expect(chars.length).toBe(DISPUTE_REASON_MAX);
    expect(chars.at(-1)).toBe("🙂");
    expect(clipText("ab🙂", 3)).toBe("ab🙂");
    expect(clipText("ab\uD83D", 3)).toBe("ab");
  });

  test("the note's room is what the problems leave", () => {
    const problems = ["Not finished", "Damage at home"] as const;
    const note = "y".repeat(noteRoom([...problems]));
    expect(disputeReason([...problems], note).length).toBe(DISPUTE_REASON_MAX);
    expect(disputeReason([...problems], note).endsWith("y")).toBe(true);
  });
});
