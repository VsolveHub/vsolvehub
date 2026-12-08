import React from "react";
import {
  renderComponent,
  UpgradeState,
} from "react-native-css-interop/dist/runtime/native/render-component";

describe("NativeWind upgrade warning serialization", () => {
  it("does not invoke Expo Router context getters while formatting props", () => {
    const options = Object.defineProperty({}, "options", {
      enumerable: true,
      get() {
        throw new Error("Couldn't find a LinkingContext context.");
      },
    });
    const originalProps = {
      children: React.createElement(React.Fragment),
      routerContext: options,
    };
    const state = {
      initialRender: false,
      canUpgradeWarn: true,
      originalProps,
      props: originalProps,
      pressable: UpgradeState.SHOULD_UPGRADE,
      animated: UpgradeState.NONE,
      variables: UpgradeState.NONE,
      containers: UpgradeState.NONE,
    };
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);

    try {
      expect(() =>
        renderComponent(React.Fragment, state, {}, {}, {}, {}),
      ).not.toThrow();
      expect(log).toHaveBeenCalledWith(expect.stringContaining("CssInterop upgrade warning"));
    } finally {
      log.mockRestore();
    }
  });
});
