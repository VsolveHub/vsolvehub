import {
  CARD_MIN_WIDTH,
  HERO_OVERLAP,
  HERO_SHARE,
  NO_HERO_GAP,
  loginLayout,
} from "./login-layout";

/** Window sizes in dp, as `useWindowDimensions` reports them. */
const DEVICES = {
  smallPhone: { width: 360, height: 640 },
  everydayPhone: { width: 360, height: 800 },
  largePhone: { width: 412, height: 915 },
  phoneSideways: { width: 800, height: 360 },
  splitScreenPhone: { width: 412, height: 450 },
  foldableOpen: { width: 673, height: 841 },
  tablet: { width: 800, height: 1280 },
  tabletSideways: { width: 1280, height: 800 },
};

describe("loginLayout", () => {
  it.each(Object.entries(DEVICES))(
    "leaves at least 40%% of the screen for the form on %s",
    (_name, { width, height }) => {
      const { heroHeight } = loginLayout(width, height);
      expect(heroHeight).toBeLessThanOrEqual(height * HERO_SHARE);
      expect(height - heroHeight).toBeGreaterThanOrEqual(height * (1 - HERO_SHARE));
    },
  );

  it.each(Object.entries(DEVICES))(
    "starts the form where the photo ends, with no empty band between them, on %s",
    (_name, { width, height }) => {
      const { heroHeight, spaceAboveForm } = loginLayout(width, height);
      expect(spaceAboveForm).toBe(heroHeight > 0 ? heroHeight - HERO_OVERLAP : NO_HERO_GAP);
    },
  );

  it("shows the whole photo on an everyday phone, where it fits", () => {
    const { width, height } = DEVICES.everydayPhone;
    expect(loginLayout(width, height).heroHeight).toBe(Math.floor(width * (1305 / 1206)));
  });

  it("leaves the photo out when the screen is too short for both", () => {
    for (const { width, height } of [DEVICES.phoneSideways, DEVICES.splitScreenPhone]) {
      expect(loginLayout(width, height).heroHeight).toBe(0);
    }
  });

  it("uses a sheet on phones and a centred card on tablets and open foldables", () => {
    expect(loginLayout(DEVICES.largePhone.width, DEVICES.largePhone.height).floatingCard).toBe(false);
    for (const { width, height } of [DEVICES.foldableOpen, DEVICES.tablet, DEVICES.tabletSideways]) {
      expect(width).toBeGreaterThanOrEqual(CARD_MIN_WIDTH);
      expect(loginLayout(width, height).floatingCard).toBe(true);
    }
  });
});
