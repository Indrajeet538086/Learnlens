import { readSettings, settingsUpdateSchema } from "./settings.js";

describe("settings", () => {
  it("fills in defaults for a new account", () => {
    const result = readSettings({});

    expect(result).toEqual({
      theme: "system",
      captions: false,
      playbackSpeed: 1,
      cameraAutoStart: true,
      alertSound: true,
      alertSensitivity: "normal",
      pauseWhenDistracted: true,
      pauseHistory: false,
    });
  });

  it("keeps saved values and survives broken data", () => {
    const saved = readSettings({ theme: "dark", playbackSpeed: 1.5 });
    const wrong = readSettings({ theme: "purple" });
    const empty = readSettings(null);

    expect(saved.theme).toBe("dark");
    expect(wrong.theme).toBe("system");
    expect(empty.alertSound).toBe(true);
  });

  it("rejects unknown fields and bad values in an update", () => {
    const good = settingsUpdateSchema.safeParse({ theme: "dark" });
    const unknown = settingsUpdateSchema.safeParse({ isAdmin: true });
    const bad = settingsUpdateSchema.safeParse({ playbackSpeed: 3 });

    expect(good.success).toBe(true);
    expect(unknown.success).toBe(false);
    expect(bad.success).toBe(false);
  });
});
