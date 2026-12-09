// NativeWind (react-native-css-interop 0.2) crashes the screen from inside a development warning:
// to print "CssInterop upgrade warning" it reads every prop in depth, reaches Expo Router's context
// objects, and their getters throw "Couldn't find a LinkingContext context".
// This rewrites that one printer to show only the class names. Remove it once NativeWind fixes it;
// apps/customer/src/test/nativewind-upgrade.test.tsx covers the crash.
const TARGET = /react-native-css-interop[\\/]dist[\\/]runtime[\\/]native[\\/]render-component\.js$/;

module.exports = function safeNativeWindWarning({ template }) {
  return {
    name: "safe-nativewind-warning",
    visitor: {
      FunctionDeclaration(path, state) {
        if (path.node.id?.name !== "stringify" || !TARGET.test(state.filename ?? "")) return;
        path
          .get("body")
          .replaceWith(
            template.statement.ast(
              "{ return JSON.stringify({ className: object && object.className, testID: object && object.testID }); }",
            ),
          );
      },
    },
  };
};
