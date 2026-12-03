import type { Metadata } from "next";

import { NotificationHealthBoard } from "@/features/notification-health/view/notification-health-board";

export const metadata: Metadata = {
  title: "Notification health",
  robots: { index: false, follow: false },
};

export default function NotificationHealthPage() {
  return (
    <div className="mt-6">
      <NotificationHealthBoard />
    </div>
  );
}
