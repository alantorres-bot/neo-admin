// 0208: base tributária do DIFAL (parâmetros por UF, validação só do contador, cálculos com snapshot).
// Dados FICTÍCIOS: percentuais de teste, nenhum é alíquota real de UF.
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { como, criarBanco, novoUsuario, type Linha } from "./harness";
import { calcularComParametros, parametroDaLinha, registroDoCalculo, type LinhaParametro } from "@/lib/modulos/fiscal/difal/parametros";

let db: PGlite;
let admin: string, leitor: string, analista: string, revisor: string, contador: string;
const q = (sql: string, p: unknown[] = []) => db.query<Linha>(sql, p);
const j = (o: unknown) => JSON.stringify(o);
const rpc = async (quem: string, sql: string, p: unknown[] = []) => (await como(db, quem, () => q(sql, p))).rows[0]?.r;

let fontePesquisa: string, fonteOficial: string;
const registrar = (quem: string, x: object) =>
  rpc(quem, `select fis_trib_parametro_registrar($1::jsonb) r`, [j({ uf: "PB", tipo: "aliquota_interna", percentual: 20, vigencia_inicio: "2024-01-01", fontes: [fontePesquisa], ...x })]);

beforeAll(async () => {
  db = await criarBanco();
  admin = await novoUsuario(db, "admin@neo.com");
  leitor = await novoUsuario(db, "leitor@neo.com", { fiscal: "consulta" });
  analista = await novoUsuario(db, "analista@neo.com", { fiscal: "operador" });
  revisor = await novoUsuario(db, "revisor@neo.com", { fiscal: "gestor" });
  contador = await novoUsuario(db, "contador@neo.com", { fiscal: "gestor" });
  await como(db, admin, () => q(`select fis_definir_membro($1, 'contador', null)`, [contador]));
  fontePesquisa = await rpc(analista, `select fis_trib_fonte_registrar($1::jsonb) r`, [j({ tipo: "portal_sefaz", referencia: "Portal SEFAZ (teste)", url: "https://exemplo.invalid" })]);
  fonteOficial = await rpc(analista, `select fis_trib_fonte_registrar($1::jsonb) r`, [j({ tipo: "resposta_contador", referencia: "Resposta do contador (teste)", texto_oficial: true })]);
});

describe("0208: base tributária", () => {
  it("27 UFs, nenhuma com parâmetro carregado", async () => {
    expect((await q(`select count(*)::int n from fis_trib_ufs`)).rows[0].n).toBe(27);
    expect((await q(`select count(*)::int n from fis_trib_parametros`)).rows[0].n).toBe(0);
  });

  it("parâmetro nasce pesquisado, com fonte; nunca nasce validado; sem fonte é recusado", async () => {
    const id = await registrar(analista, {});
    expect((await q(`select status::text s from fis_trib_parametros where id = $1`, [id])).rows[0].s).toBe("pesquisada");
    await expect(registrar(analista, { status: "validada" })).rejects.toThrow(/nasce/);
    await expect(registrar(analista, { fontes: [] })).rejects.toThrow(/fonte/);
    await expect(registrar(leitor, {})).rejects.toThrow(/analista/);
    await expect(registrar(analista, { tipo: "metodo_calculo" })).rejects.toThrow(/check/); // percentual em método
    await expect(como(db, analista, () => q(`insert into fis_trib_parametros (uf, tipo, percentual, vigencia_inicio) values ('PB','fcp',1,'2024-01-01')`))).rejects.toThrow();
  });

  it("só o contador valida, com fonte documental ou oficial e evidência; nem o admin nem o service validam por fora", async () => {
    const id = await registrar(analista, { uf: "CE" });
    await expect(rpc(revisor, `select fis_trib_parametro_validar($1, $2, 'conferido') r`, [id, fonteOficial])).rejects.toThrow(/contador/);
    await expect(rpc(admin, `select fis_trib_parametro_validar($1, $2, 'conferido') r`, [id, fonteOficial])).rejects.toThrow(/contador/);
    await expect(rpc(contador, `select fis_trib_parametro_validar($1, $2, 'conferido') r`, [id, fontePesquisa])).rejects.toThrow(/documento anexado ou texto oficial/);
    await expect(rpc(contador, `select fis_trib_parametro_validar($1, $2, '') r`, [id, fonteOficial])).rejects.toThrow(/evidência/);
    await expect(como(db, "service", () => q(`update fis_trib_parametros set status = 'validada', validado_por = $2, validado_em = now(), validacao_evidencia = 'por fora' where id = $1`, [id, contador]))).rejects.toThrow(/fis_trib_parametro_validar/);
    await rpc(contador, `select fis_trib_parametro_validar($1, $2, 'Conferido no diário oficial') r`, [id, fonteOficial]);
    const r = (await q(`select status::text s, validado_por from fis_trib_parametros where id = $1`, [id])).rows[0];
    expect(r).toMatchObject({ s: "validada", validado_por: contador });
    expect((await q(`select decisao from fis_decisoes where alvo = 'trib_parametro' and alvo_id = $1 order by id`, [id])).rows.map((x) => x.decisao)).toEqual(["cadastrado", "validada"]);
  });

  it("validado não muda de valor, só é revogado; vigência sobreposta não valida", async () => {
    const id = await registrar(analista, { uf: "RN" });
    await rpc(contador, `select fis_trib_parametro_validar($1, $2, 'Conferido no diário oficial') r`, [id, fonteOficial]);
    await expect(como(db, "service", () => q(`update fis_trib_parametros set percentual = 21 where id = $1`, [id]))).rejects.toThrow(/não muda de valor/);
    const outro = await registrar(analista, { uf: "RN", percentual: 21, vigencia_inicio: "2025-06-01" });
    await expect(rpc(contador, `select fis_trib_parametro_validar($1, $2, 'Conferido no diário oficial') r`, [outro, fonteOficial])).rejects.toThrow(/sobreposta/);
    await expect(rpc(analista, `select fis_trib_parametro_status($1, 'revogada', 'Lei nova') r`, [id])).rejects.toThrow(/revisor|contador/);
    await rpc(contador, `select fis_trib_parametro_status($1, 'revogada', 'Lei nova') r`, [id]);
    await rpc(contador, `select fis_trib_parametro_validar($1, $2, 'Conferido no diário oficial') r`, [outro, fonteOficial]);
    await expect(rpc(contador, `select fis_trib_parametro_status($1, 'pendente', 'voltar') r`, [id])).rejects.toThrow(/revogado/);
  });

  it("cálculo grava snapshot; provisório decidido pelo banco; NF exige parâmetros validados", async () => {
    const pesq = await registrar(analista, { uf: "SE" });
    const snap = (status: string) => ({ parametros: [{ id: pesq, tipo: "aliquota_interna", status }] });
    const calc = (x: object) => rpc(analista, `select fis_difal_calculo_registrar($1::jsonb) r`, [j({ contexto: "simulacao", entrada: {}, resultado: {}, versao_motor: "difal-1", parametros: snap("pesquisada"), ...x })]);
    const id = await calc({});
    expect((await q(`select provisorio from fis_difal_calculos where id = $1`, [id])).rows[0].provisorio).toBe(true);
    await expect(calc({ parametros: snap("validada") })).rejects.toThrow(/não confere/);
    await expect(calc({ contexto: "nfe", chave_nfe: "5".repeat(44) })).rejects.toThrow(/validados/);
    await expect(calc({ parametros: { parametros: [] } })).rejects.toThrow(/snapshot/);
    await expect(como(db, "service", () => q(`update fis_difal_calculos set provisorio = false where id = $1`, [id]))).rejects.toThrow();
  });

  it("RLS: leitor lê, quem não é do Fiscal não vê nada e ninguém grava direto", async () => {
    const fora = await novoUsuario(db, "fora@neo.com", { financeiro: "gestor" });
    expect((await como(db, leitor, () => q(`select count(*)::int n from fis_trib_parametros`))).rows[0].n).toBeGreaterThan(0);
    expect((await como(db, fora, () => q(`select count(*)::int n from fis_trib_parametros`))).rows[0].n).toBe(0);
    await expect(como(db, "anon", () => q(`select fis_trib_fonte_registrar('{}')`))).rejects.toThrow(/permission denied/);
  });

  it("ponta a ponta: parâmetros validados no banco → motor → cálculo de NF gravado com snapshot (valores FICTÍCIOS)", async () => {
    const ids = [
      await registrar(analista, { uf: "AP", tipo: "aliquota_interna", percentual: 19 }),
      await registrar(analista, { uf: "AP", tipo: "fcp", percentual: 2 }),
      await registrar(analista, { uf: "AP", tipo: "metodo_calculo", percentual: undefined, metodo: "M3" }),
      await registrar(analista, { uf: "AP", tipo: "fcp_no_divisor", percentual: undefined, booleano: true }),
    ];
    for (const id of ids) await rpc(contador, `select fis_trib_parametro_validar($1, $2, 'Conferido no diário oficial') r`, [id, fonteOficial]);
    const linhas = (await como(db, leitor, () => q(`select id, uf, tipo, ncm_prefixo, percentual::text, metodo, booleano, vigencia_inicio::text, vigencia_fim::text, status::text from fis_trib_parametros where uf = 'AP'`))).rows as unknown as LinhaParametro[];
    const entrada = { uf: "AP", ncm: "76109000", data: "2026-05-10", valorCentavos: 10_000_000, aliquotaInterestadual: 12, nfJaEmitida: true };
    const calc = calcularComParametros(linhas.map(parametroDaLinha), entrada);
    if (!calc.ok) throw new Error(calc.erro);
    expect(calc.resultado).toMatchObject({ difalCentavos: 916_456, fcpCentavos: 222_785 });
    const id = await rpc(analista, `select fis_difal_calculo_registrar($1::jsonb) r`, [j(registroDoCalculo(calc, entrada, "nfe", "5".repeat(44)))]);
    const g = (await q(`select provisorio, resultado ->> 'difalCentavos' d, jsonb_array_length(parametros -> 'parametros') n from fis_difal_calculos where id = $1`, [id])).rows[0];
    expect(g).toMatchObject({ provisorio: false, d: "916456", n: 4 });
  });

  it("a reversão remove tudo", async () => {
    await db.exec(readFileSync(join(process.cwd(), "docs", "fase-1-preparacao", "0208_reverter.sql"), "utf8"));
    expect((await q(`select count(*)::int n from pg_tables where tablename = any($1)`, [["fis_trib_ufs", "fis_trib_fontes", "fis_trib_parametros", "fis_trib_parametros_fontes", "fis_difal_calculos"]])).rows[0].n).toBe(0);
  });
});
