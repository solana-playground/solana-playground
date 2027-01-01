/** @jest-environment node */
import type { PgRpc } from "@solana-playground/playnet";

jest.mock("../serde", () => ({}));
jest.mock("../utils", () => ({}));
jest.mock("../../codec", () => ({}));
jest.mock("../../common", () => ({ PgCommon: { bigintToInt: Number } }));
jest.mock("../../connection", () => ({}));
jest.mock("../../settings", () => ({}));
jest.mock("../../web3", () => ({}));
jest.mock("../../../constants", () => ({
  Endpoint: { PLAYNET: "http://playnet" },
}));

describe("Playnet getTransaction", () => {
  // Jest 27 doesn't expose the Fetch API in its Node environment.
  beforeAll(() => {
    Object.assign(globalThis, {
      fetch: jest.fn(),
      Response: class {
        constructor(private body: string) {}
        async json() {
          return JSON.parse(this.body);
        }
      },
    });
  });

  it.each([undefined, "base64"])(
    "returns null for a missing transaction with encoding %s",
    async (encoding) => {
      const { PgPlaynetRpc } = await import("../rpc");
      const readMissing = jest.fn(() => {
        throw new Error("Missing transaction data");
      });
      const missing = {
        exists: () => false,
        meta: readMissing,
        transaction: readMissing,
      };
      const rpc = {
        getSlot: () => 1n,
        getTransaction: () => missing,
      } as unknown as PgRpc;
      const signature = "1".repeat(64);
      const response = PgPlaynetRpc["_getPlaynetResponse"](rpc, {
        id: "42",
        jsonrpc: "2.0",
        method: "getTransaction",
        params: encoding ? [signature, { encoding }] : [signature],
      });

      expect(readMissing).not.toHaveBeenCalled();
      expect(await response.json()).toEqual({
        id: "42",
        jsonrpc: "2.0",
        result: null,
      });
    }
  );
});
