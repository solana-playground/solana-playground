import { PgCommon } from "../common";

describe("PgCommon.compareVersion", () => {
  it("sorts framework versions newest first for the version picker", () => {
    const versions = ["2.0.0-rc.2", "2.0.0", "1.9.9", "2.0.0-rc.10"];
    expect(versions.sort((a, b) => PgCommon.compareVersion(b, a))).toEqual([
      "2.0.0",
      "2.0.0-rc.10",
      "2.0.0-rc.2",
      "1.9.9",
    ]);
  });

  it.each([
    ["alpha", "alpha.1"],
    ["alpha.1", "alpha.beta"],
    ["alpha.10", "alpha.2a"],
    ["beta.A", "beta.a"],
    ["rc.9007199254740992", "rc.9007199254740993"],
  ])("orders %s before %s", (first, second) => {
    const a = `1.0.0-${first}`;
    const b = `1.0.0-${second}`;
    expect(PgCommon.compareVersion(a, b)).toBeLessThan(0);
    expect(PgCommon.compareVersion(b, a)).toBeGreaterThan(0);
    expect(PgCommon.compareVersion(a, a)).toBe(0);
  });
});
