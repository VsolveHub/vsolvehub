// react-native-safe-area-context for Jest: a phone with no notch. Screens read the insets through
// the kit's Screen/ActionBar, and the real library throws without a native SafeAreaProvider.
const React = require("react");
const { View } = require("react-native");

const insets = { top: 0, right: 0, bottom: 0, left: 0 };
const frame = { x: 0, y: 0, width: 390, height: 844 };

function Passthrough({ children }) {
  return children ?? null;
}

module.exports = {
  SafeAreaProvider: Passthrough,
  SafeAreaView: (props) => React.createElement(View, props),
  SafeAreaInsetsContext: React.createContext(insets),
  useSafeAreaInsets: () => insets,
  useSafeAreaFrame: () => frame,
  initialWindowMetrics: { insets, frame },
};
