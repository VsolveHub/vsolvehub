import { FontScaleCap } from "@vsolve/mobile-ui";
import { fireEvent, render, screen } from "@testing-library/react-native";

import type { StayProperty } from "../model";
import { StayImageGallery } from "./stay-image-gallery";

const rooms = [
  { id: "1", url: "https://media.example.com/front.jpg", caption: "Front", display_order: 0 },
  { id: "2", url: "https://media.example.com/bedroom.jpg", caption: "Bedroom", display_order: 1 },
  { id: "3", url: "https://media.example.com/kitchen.jpg", caption: "Kitchen", display_order: 2 },
] as unknown as StayProperty["media"];

async function renderGallery(media: StayProperty["media"]) {
  return render(
    <FontScaleCap max={1}>
      <StayImageGallery media={media} title="Lake view" />
    </FontScaleCap>,
  );
}

describe("StayImageGallery", () => {
  it("says so when a stay has no photos, never a stand-in", async () => {
    await renderGallery([]);
    expect(screen.getByText("Photos coming soon")).toBeTruthy();
  });

  it("shows the first photo with its position and a thumbnail for each photo", async () => {
    await renderGallery(rooms);
    expect(screen.getByLabelText("Front")).toBeTruthy();
    expect(screen.getByText("1 / 3")).toBeTruthy();
    expect(screen.getAllByLabelText(/^Show photo \d$/)).toHaveLength(3);
  });

  it("puts photos in the host's order, whatever order the server sent them in", async () => {
    await renderGallery([rooms[2]!, rooms[0]!, rooms[1]!]);
    expect(screen.getByLabelText("Front")).toBeTruthy();
  });

  it("moves to the photo whose thumbnail is tapped", async () => {
    await renderGallery(rooms);
    await fireEvent.press(screen.getByLabelText("Show photo 3"));
    expect(screen.getByLabelText("Kitchen")).toBeTruthy();
    expect(screen.getByText("3 / 3")).toBeTruthy();
  });

  it("opens the photo full screen and closing it leaves the same photo on the page", async () => {
    await renderGallery(rooms);
    await fireEvent.press(screen.getByLabelText("Show photo 2"));
    await fireEvent.press(screen.getByLabelText("Open photo 2 of 3 full screen"));
    expect(screen.getByLabelText("Close photos")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Close photos"));
    expect(screen.queryByLabelText("Close photos")).toBeNull();
    expect(screen.getByLabelText("Open photo 2 of 3 full screen")).toBeTruthy();
  });
});
