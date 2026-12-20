// Ported from frontend/apps/partner/features/stays/view/stay-record-sheets.tsx.
import { fireEvent, render, screen } from "@testing-library/react-native";
import { StayReservationDetailSheet } from "./stay-reservation-detail-sheet";

it("checks the deposit and reason before confirming checkout with the amount in paise", async () => {
  const onCheckOut = jest.fn();
  await render(<StayReservationDetailSheet open isPending={false}
    onCheckOut={onCheckOut} onCheckIn={jest.fn()} onCancel={jest.fn()} onNoShow={jest.fn()} onOpenChange={jest.fn()}
    reservation={{
      id: "r", status: "CHECKED_IN", customer: "c", customer_name: "Guest", customer_phone: "",
      property: "p", property_title: "Lakeview", unit: "u", unit_name: "Twin",
      space: "s", space_label: "Bed A", floor: "1", room_number: "101", deposit_paise: 50000,
      due_now_paise: 70000, total_paise: 30000,
      check_in: "2026-12-13", check_out: "2026-12-22", created_at: "2026-12-12T10:00:00Z",
    }} />);
  await fireEvent.press(screen.getByRole("button", { name: "Check out" }));
  const field = screen.getByLabelText(/^Refund to guest/);
  const confirm = () => fireEvent.press(screen.getByText("Confirm check-out"));
  await fireEvent.changeText(field, "501");
  await confirm();
  expect(screen.getByText(/Enter a refund amount/)).toBeTruthy();
  await fireEvent.changeText(field, "420.25");
  await confirm();
  expect(screen.getByText(/Add a reason for keeping/)).toBeTruthy();
  expect(onCheckOut).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText(/^Reason for deduction/), "  Lost key  ");
  await confirm();
  expect(onCheckOut).toHaveBeenCalledWith("r", 42025, "Lost key");
});
