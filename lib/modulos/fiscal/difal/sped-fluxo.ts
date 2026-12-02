// Fiscal > Recuperação: leitura de SPED em FLUXO (arquivo de qualquer tamanho, sem carregar inteiro na memória).
// Guarda só os registros pedidos, conta todos, calcula o SHA-256 dos bytes e confere o 9999 (total de linhas).
// Leiaute do 0000 (conferir com arquivo real antes da F6 — testado só com arquivo sintético):
//   EFD ICMS/IPI:      |0000|COD_VER|COD_FIN|DT_INI|DT_FIN|NOME|CNPJ|...        COD_FIN 1 = substituta
//   EFD-Contribuições: |0000|COD_VER|TIPO_ESCRIT|IND_SIT_ESP|NUM_REC_ANTERIOR|DT_INI|DT_FIN|NOME|CNPJ|...  TIPO_ESCRIT 1 = retificadora
import { createHash } from "node:crypto";

export type TipoSped = "efd_icms_ipi" | "efd_contribuicoes";

export type LeituraSpedFluxo = {
  sha256: string; bytes: number; linhas: number;
  inicio: string; fim: string; cnpj: string; nome: string;
  retificadora: boolean; reciboAnterior: string | null;
  registros: Record<string, string[][]>;   // só os pedidos; campos sem o "" inicial/final (campos[0] = código)
  contagem: Record<string, number>;
  totalDeclarado: number | null; integro: boolean; avisos: string[];
};

const data = (t: string | undefined) => { const m = /^(\d{2})(\d{2})(\d{4})$/.exec(t ?? ""); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

export async function lerSpedEmFluxo(
  pedacos: AsyncIterable<Uint8Array>, tipo: TipoSped, registros: readonly string[], encoding = "windows-1252",
): Promise<LeituraSpedFluxo> {
  const hash = createHash("sha256");
  const dec = new TextDecoder(encoding);
  const querer = new Set(registros);
  const guardados: Record<string, string[][]> = Object.fromEntries(registros.map((r) => [r, []]));
  const contagem: Record<string, number> = {};
  let bytes = 0, linhas = 0, resto = "", r0000: string[] | null = null, total: number | null = null;

  const linha = (l: string) => {
    if (l === "") return;
    linhas++;
    const campos = l.split("|").slice(1, -1);
    const cod = campos[0] ?? "";
    contagem[cod] = (contagem[cod] ?? 0) + 1;
    if (cod === "0000" && !r0000) r0000 = campos;
    if (cod === "9999") total = Number(campos[1]);
    if (querer.has(cod)) guardados[cod].push(campos);
  };

  for await (const p of pedacos) {
    hash.update(p);
    bytes += p.byteLength;
    resto += dec.decode(p, { stream: true });
    const partes = resto.split(/\r?\n/);
    resto = partes.pop() ?? "";
    partes.forEach(linha);
  }
  resto += dec.decode();
  linha(resto.replace(/\r$/, ""));

  if (!r0000) throw new Error("Registro 0000 não encontrado: não é um arquivo SPED.");
  const c: string[] = r0000;
  const icms = tipo === "efd_icms_ipi";
  const inicio = data(icms ? c[3] : c[5]), fim = data(icms ? c[4] : c[6]);
  if (!inicio || !fim) throw new Error(`Registro 0000 sem período válido: confira se o arquivo é ${icms ? "EFD ICMS/IPI" : "EFD-Contribuições"}.`);
  const cnpj = ((icms ? c[6] : c[8]) ?? "").replace(/\D/g, "");
  const avisos: string[] = [];
  if (total === null) avisos.push("Sem registro 9999: arquivo possivelmente truncado.");
  else if (total !== linhas) avisos.push(`9999 declara ${total} linhas, foram lidas ${linhas}.`);
  return {
    sha256: hash.digest("hex"), bytes, linhas, inicio, fim, cnpj, nome: (icms ? c[5] : c[7]) ?? "",
    retificadora: c[2] === "1", // COD_FIN (ICMS/IPI) ou TIPO_ESCRIT (Contribuições)
    reciboAnterior: icms ? null : (c[4]?.trim() || null),
    registros: guardados, contagem, totalDeclarado: total, integro: total === linhas, avisos,
  };
}
