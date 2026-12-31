import { render } from "@testing-library/react-native";

import type { SelectionView } from "../adapters";
import { SelectionStatus } from "./selection-status";

const withdrawn: SelectionView = {
  selectionId: "sel-1",
  proposalId: "prop-1",
  status: "WITHDRAWN",
  reconfirmBy: null,
  decidedAt: null,
  engagementId: null,
  declineReasonCode: null,
};

interface TreeNode {
  readonly type: unknown;
  readonly parent: TreeNode | null;
}

/** The nearest native View above a node. */
function viewAbove(node: TreeNode): TreeNode {
  let current = node.parent;
  while (current !== null && current.type !== "View") current = current.parent;
  if (current === null) throw new Error("no View above this node");
  return current;
}

test("the status badge sits straight in the title row, not in a box of its own", async () => {
  // The kit formerly capped badges at 60% of its parent. In a box sized by the badge, that cap shrank
  // the badge below its own label and broke "Completed" into "Com / plete / d" on phones.
  const view = await render(<SelectionStatus selection={withdrawn} vendorName={null} reconfirmRemaining={null} />);
  const titleRow = viewAbove(view.getByText("You took this choice back"));
  const badge = viewAbove(view.getByText("Withdrawn"));
  expect(viewAbove(badge)).toBe(titleRow);
});
