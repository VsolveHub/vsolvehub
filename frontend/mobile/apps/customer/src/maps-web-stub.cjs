// react-native-maps is native-only (iOS/Android); its web entry crashes on load with
// "codegenNativeComponent is not a function". Metro aliases it to this stub on web only.
// The map area shows a plain notice; markers and routes render nothing.
const React = require("react");
const { View, Text } = require("react-native");

const MapView = React.forwardRef(function MapView(props, ref) {
  const { style, onMapReady } = props;
  React.useImperativeHandle(ref, () => ({
    fitToCoordinates() {},
    animateToRegion() {},
    animateCamera() {},
  }));
  React.useEffect(() => {
    if (onMapReady) onMapReady();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return React.createElement(
    View,
    { style: [{ alignItems: "center", justifyContent: "center", backgroundColor: "#E5E7EB" }, style] },
    React.createElement(Text, { style: { color: "#4B5563", fontSize: 14 } }, "The map is available in the mobile app."),
  );
});

const Nothing = () => null;

module.exports = {
  __esModule: true,
  default: MapView,
  MapView,
  Marker: Nothing,
  Polyline: Nothing,
  Polygon: Nothing,
  Circle: Nothing,
  PROVIDER_DEFAULT: undefined,
  PROVIDER_GOOGLE: "google",
};
