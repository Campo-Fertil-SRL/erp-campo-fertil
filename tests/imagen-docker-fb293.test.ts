import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("FB-293: la imagen del servidor tiene lo que el seed necesita", () => {
  it("copia tsconfig.json (el seed importa src/lib, que usa los «@/…»)", () => {
    const docker = readFileSync("Dockerfile", "utf8");
    const runner = docker.slice(docker.indexOf("AS runner"));
    expect(runner).toMatch(/COPY[^\n]*\/app\/tsconfig\.json/);
    expect(readFileSync("prisma/seed.ts", "utf8")).toMatch(/import\("\.\.\/src\/lib\//);
  });
});
