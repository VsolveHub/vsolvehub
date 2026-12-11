/** A refreshed/deep-linked route may be the navigator's first screen. */
export function safeBack(router: {
  canGoBack: () => boolean;
  back: () => void;
  replace: (path: "/me" | "/apply") => void;
}, fallback: "/me" | "/apply" = "/me") {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
