module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ["babel-preset-expo", { jsxImportSource: "nativewind" }],
      "nativewind/babel",
    ],
    // Stops a NativeWind development warning from crashing the screen.
    plugins: [require.resolve("../../packages/core/babel/safe-nativewind-warning")],
  };
};
