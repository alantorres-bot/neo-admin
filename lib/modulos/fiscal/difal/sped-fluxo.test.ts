import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { lerSpedEmFluxo } from "./sped-fluxo";

// Arquivos SINTÉTICOS (leiaute do 0000 a conferir com arquivo real; ver o cabeçalho de sped-fluxo.ts).
const enc = new TextEncoder();
async function* pedacos(texto: string, tamanho: number) {
  const b = enc.encode(texto);
  for (let i = 0; i < b.length; i += tamanho) yield b.slice(i, i + tamanho);
}
const contrib = (linhasC170: number, tipoEscrit = "0", recibo = "") => {
  const l = [`|0000|006|${tipoEscrit}||${recibo}|01052026|31052026|EMPRESA TESTE|11222333000181|MT|`, "|C100|0|0|"];
  for (let i = 0; i < linhasC170; i++) l.push(`|C170|${i}|76109000|1000,00|`);
  l.push("|M210|01|500,00|");
  l.push(`|9999|${l.length + 1}|`);
  return l.join("\r\n") + "\r\n";
};

describe("SPED em fluxo", () => {
  it("lê EFD-Contribuições em pedaços que cortam linhas no meio, com hash dos bytes", async () => {
    const t = contrib(5, "1", "ABC123");
    const r = await lerSpedEmFluxo(pedacos(t, 7), "efd_contribuicoes", ["C170", "M210"]);
    expect(r).toMatchObject({ inicio: "2026-05-01", fim: "2026-05-31", cnpj: "11222333000181", retificadora: true, reciboAnterior: "ABC123", integro: true, linhas: 9 });
    expect(r.registros.C170).toHaveLength(5);
    expect(r.registros.M210[0]).toEqual(["M210", "01", "500,00"]);
    expect(r.contagem.C100).toBe(1);
    expect(r.sha256).toBe(createHash("sha256").update(enc.encode(t)).digest("hex"));
  });

  it("lê EFD ICMS/IPI (outro leiaute do 0000)", async () => {
    const t = "|0000|017|0|01052026|31052026|EMPRESA TESTE|11222333000181||MT|\n|9999|2|\n";
    expect(await lerSpedEmFluxo(pedacos(t, 1024), "efd_icms_ipi", [])).toMatchObject({ inicio: "2026-05-01", nome: "EMPRESA TESTE", retificadora: false, reciboAnterior: null, integro: true });
  });

  it("acusa arquivo truncado e tipo errado", async () => {
    const t = contrib(3).replace(/\|9999\|.*\r\n$/, "");
    expect(await lerSpedEmFluxo(pedacos(t, 64), "efd_contribuicoes", [])).toMatchObject({ integro: false, avisos: [expect.stringMatching(/9999/)] });
    await expect(lerSpedEmFluxo(pedacos(contrib(1), 64), "efd_icms_ipi", [])).rejects.toThrow(/período/);
    await expect(lerSpedEmFluxo(pedacos("lixo\n", 64), "efd_icms_ipi", [])).rejects.toThrow(/0000/);
  });

  it("volume: 500 mil linhas em pedaços de 64 KB guardando só o registro pedido", async () => {
    const t = contrib(500_000);
    const ini = Date.now();
    const r = await lerSpedEmFluxo(pedacos(t, 65_536), "efd_contribuicoes", ["M210"]);
    expect(r.contagem.C170).toBe(500_000);
    expect(r.registros.M210).toHaveLength(1);
    expect(r.integro).toBe(true);
    expect(Date.now() - ini).toBeLessThan(20_000);
  });
});
