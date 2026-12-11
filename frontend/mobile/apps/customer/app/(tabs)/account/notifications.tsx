import { AccountHome } from "@/features/account/view/account-home";
import { MessagesScreen } from "@/features/account/view/messages-screen";
import { useIsDesktop } from "@/lib/responsive";

// Push settings live with the message settings, as on the website; the old address still works.
export default function Screen() {
  const isDesktop = useIsDesktop();
  if (isDesktop) {
    return <AccountHome initialSection="messages" />;
  }
  return <MessagesScreen />;
}
