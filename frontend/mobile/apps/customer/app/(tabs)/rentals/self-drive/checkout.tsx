import { rentalFromQuery } from "@vsolve/query/driving-licence";
import { answerFromQuery } from "@vsolve/query/vehicle-booking";
import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { CheckoutScreen } from "@/features/self-drive/checkout-screen";

/** Not behind the launch switch: a delivery already asked for can always be paid. */
function CheckoutPage() {
  const query = useLocalSearchParams<{
    vehicle?: string;
    from?: string;
    days?: string;
    booking?: string;
    answer?: string;
  }>();
  return (
    <CheckoutScreen
      // A page kept open keeps its state, so each rental gets its own.
      key={[query.vehicle, query.from, query.days, query.booking, query.answer].join("|")}
      rental={rentalFromQuery(query)}
      answering={answerFromQuery(query)}
    />
  );
}

export default withSoftType(CheckoutPage);
