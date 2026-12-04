import { describe, expect, it } from "vitest";
import { toneladasDescarga } from "@/lib/viajes/calculos";

describe("FB-318: toneladas de descarga / aforo en la liquidación", () => {
  it("usa el aforo si se afora y está cargado; si no, las de destino", () => {
    expect(toneladasDescarga({ aforo: true, toneladasAforo: "30", toneladasDestino: "31.2" })).toEqual({ t: "30", aforo: true });
    expect(toneladasDescarga({ aforo: true, toneladasAforo: null, toneladasDestino: "31.2" })).toEqual({ t: "31.2", aforo: false });
    expect(toneladasDescarga({ aforo: false, toneladasAforo: "30", toneladasDestino: "31.2" })).toEqual({ t: "31.2", aforo: false });
    expect(toneladasDescarga({ aforo: false, toneladasDestino: null })).toEqual({ t: null, aforo: false });
  });
});
