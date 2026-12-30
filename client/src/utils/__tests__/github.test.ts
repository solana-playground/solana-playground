import { PgGithub } from "../github";

jest.mock("../common", () => ({}));
jest.mock("../explorer", () => ({}));
jest.mock("../framework", () => ({}));
jest.mock("../language", () => ({}));

describe("PgGithub.parseUrl", () => {
  it("keeps dots in the repository name at the root", () => {
    expect(PgGithub.parseUrl("https://github.com/example/token.v2")).toEqual({
      owner: "example",
      repo: "token.v2",
      ref: undefined,
      path: "",
    });
  });

  it.each([
    ["tree", "programs/demo"],
    ["blob", "src/lib.rs"],
  ])("parses a %s URL with a dotted repository", (type, path) => {
    const url = `https://github.com/example/lib.sol.js/${type}/main/${path}`;
    expect(PgGithub.parseUrl(url)).toEqual({
      owner: "example",
      repo: "lib.sol.js",
      ref: "main",
      path,
    });
  });
});
