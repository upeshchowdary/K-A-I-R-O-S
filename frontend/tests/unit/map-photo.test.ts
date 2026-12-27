import { describe, expect, it } from "vitest";
import { IMAGERY } from "@/features/atlas/engine/sources";

describe("the satellite photograph", () => {
  it("asks for a plain 404 where no close photograph exists, never the grey 'Map data not yet available' picture", () => {
    for (const url of IMAGERY.tiles) expect(new URL(url).searchParams.get("blankTile")).toBe("false");
  });
});
