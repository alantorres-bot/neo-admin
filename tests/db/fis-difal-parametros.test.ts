// 0208: base tributária do DIFAL — validação só do contador, imutabilidade, cálculo reproduzido pelo banco, reversão travada.
// TODOS OS VALORES SÃO FICTÍCIOS: as UFs são reais só porque a chave estrangeira exige; nenhum percentual/método é real.
import { beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { PGlite as PGliteClasse } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { como, criarBanco, novoUsuario, PREPARO_SUPABASE, type Linha } from "./harness";
import { calcularComParametros, parametroDaLinha, registroDoCalculo, type LinhaParametro, type Operacao } from "@/lib/modulos/fiscal/difal/parametros";

const REVERTER = readFileSync(join(process.cwd(), "docs", "fase-1-preparacao", "0208_reverter.sql"), "utf8");
const MIGRATION = readFileSync(join(process.cwd(), "supabase", "migrations", "0208_fiscal_difal_parametros.sql"), "utf8");
const BLOCO_EXTENSAO = MIGRATION.slice(MIGRATION.indexOf("-- [btree_gist:inicio]"), MIGRATION.indexOf("-- [btree_gist:fim]"));
const TABELAS = ["fis_trib_ufs", "fis_trib_fontes", "fis_trib_parametros", "fis_trib_parametros_fontes", "fis_difal_calculos", "fis_trib_documentos_conferencias"];

// Bytes FICTÍCIOS do "arquivo" de teste e o SHA-256 deles, calculado aqui como o faria o componente de servidor que lê o bucket.
const BYTES = Buffer.from("Documento FICTICIO de teste da 0208 - nao e norma nem parecer real");
const HASH = createHash("sha256").update(BYTES).digest("hex");

let db: PGlite;
let admin: string, leitor: string, analista: string, revisor: string, contador: string;
let fonteSemDoc: string, fonteComDoc: string, fonteLei: string;
let empresa: string;
const q = (sql: string, p: unknown[] = []) => db.query<Linha>(sql, p);
const j = (o: unknown) => JSON.stringify(o);
const rpc = async (quem: string, sql: string, p: unknown[] = []) => (await como(db, quem, () => q(sql, p))).rows[0]?.r;

/** Dono das tabelas (ignora privilégios e RLS) agindo com a identidade `uid`: prova que os GATILHOS seguram sozinhos. */
async function comoDono<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await q(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);
  try { return await fn(); } finally {
    await q(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}

/** Documento fiscal com objeto no bucket e conferência do servidor; cada passo pode ser omitido para testar a recusa. */
async function novoDoc(o: { bucket?: string | null; sha256?: string | null; conferir?: string | false; situacao?: string } = {}) {
  const caminho = `fiscal.creditos/${empresa}/${randomUUID()}-fonte.pdf`;
  const sha = o.sha256 === undefined ? HASH : o.sha256;
  const id = (await q(`insert into fis_documentos (tipo, titulo, empresa_id, arquivo_path, nome_arquivo, tamanho_bytes, sha256, situacao)
    values ('parecer', 'Documento fictício', $1, $2, 'fonte.pdf', $3, $4, $5) returning id`, [empresa, caminho, BYTES.length, sha, o.situacao ?? "vigente"])).rows[0].id;
  const bucket = o.bucket === undefined ? "fiscal" : o.bucket;
  if (bucket) await q(`insert into storage.objects (bucket_id, name, owner, version, metadata) values ($1, $2, $3, gen_random_uuid()::text, $4)`,
    [bucket, caminho, analista, j({ size: BYTES.length })]);
  if (o.conferir !== false && bucket === "fiscal" && sha) await conferir(id, o.conferir ?? HASH);
  return { id, caminho };
}
/** Como a Edge Function: identidade do objeto ANTES (fis_trib_documento_objeto) e conferência com ela. */
const conferir = (doc: string, sha: string, tamanho = BYTES.length) => como(db, "service", async () => {
  const o = (await q(`select fis_trib_documento_objeto($1) o`, [doc])).rows[0].o;
  return (await q(`select fis_trib_documento_conferir($1, $2, $3, $4, $5, $6) r`, [doc, sha, tamanho, o.objeto_id, o.versao, o.atualizado_em])).rows[0].r;
});
const fonteDe = (doc: string, tipo = "parecer") =>
  rpc(analista, `select fis_trib_fonte_registrar($1::jsonb) r`, [j({ tipo, referencia: "Fonte fictícia de teste", documento_id: doc })]);
const pendencia = (doc: string) => rpc(leitor, `select fis_trib_documento_pendencia($1) r`, [doc]);

const registrar = (quem: string, x: object) =>
  rpc(quem, `select fis_trib_parametro_registrar($1::jsonb) r`, [j({ uf: "PB", tipo: "aliquota_interna", percentual: 20, vigencia_inicio: "2024-01-01", fontes: [fonteSemDoc], ...x })]);
const validar = (quem: string, id: string, fonte = fonteComDoc, evid = "Conferido no documento anexado (teste)") =>
  rpc(quem, `select fis_trib_parametro_validar($1, $2, $3) r`, [id, fonte, evid]);
const linha = async (id: string) => (await q(`select *, status::text st from fis_trib_parametros where id = $1`, [id])).rows[0];

/** Conjunto FICTÍCIO de parâmetros de uma UF (interna 19, FCP 2, método, divisor opcional). */
async function conjunto(uf: string, metodo: "M1" | "M2" | "M3", divisor: boolean | null, validarTudo: boolean) {
  const ids = [
    await registrar(analista, { uf, tipo: "aliquota_interna", percentual: 19 }),
    await registrar(analista, { uf, tipo: "fcp", percentual: 2 }),
    await registrar(analista, { uf, tipo: "metodo_calculo", percentual: undefined, metodo }),
  ];
  if (divisor !== null) ids.push(await registrar(analista, { uf, tipo: "fcp_no_divisor", percentual: undefined, booleano: divisor }));
  if (validarTudo) for (const id of ids) await validar(contador, id);
  return ids;
}
const lerParametros = async (uf: string) =>
  ((await como(db, leitor, () => q(`select id, uf, tipo, ncm_prefixo, percentual::text, metodo, booleano, vigencia_inicio::text, vigencia_fim::text, status::text from fis_trib_parametros where uf = $1`, [uf]))).rows as unknown as LinhaParametro[]).map(parametroDaLinha);
const registrarCalculo = (quem: string, x: object) => rpc(quem, `select fis_difal_calculo_registrar($1::jsonb) r`, [j(x)]);

beforeAll(async () => {
  db = await criarBanco();
  admin = await novoUsuario(db, "admin@neo.com");
  leitor = await novoUsuario(db, "leitor@neo.com", { fiscal: "consulta" });
  analista = await novoUsuario(db, "analista@neo.com", { fiscal: "operador" });
  revisor = await novoUsuario(db, "revisor@neo.com", { fiscal: "gestor" });
  contador = await novoUsuario(db, "contador@neo.com", { fiscal: "gestor" });
  await como(db, admin, () => q(`select fis_definir_membro($1, 'contador', null)`, [contador]));
  empresa = (await q(`insert into empresas (razao_social, nome_curto, cnpj) values ('Empresa Teste (FICTÍCIA)', 'T', '11.222.333/0001-81') returning id`)).rows[0].id;
  await q(`insert into storage.buckets (id, name) values ('outro', 'outro')`);
  const { id: doc } = await novoDoc();
  const docFicticio = (await q(`insert into fis_documentos (tipo, titulo, empresa_id, ficticio) values ('parecer', 'Demonstração', $1, true) returning id`, [empresa])).rows[0].id;
  fonteSemDoc = await rpc(analista, `select fis_trib_fonte_registrar($1::jsonb) r`, [j({ tipo: "portal_sefaz", referencia: "Portal (teste, fictício)", url: "https://exemplo.invalid" })]);
  fonteComDoc = await rpc(analista, `select fis_trib_fonte_registrar($1::jsonb) r`, [j({ tipo: "resposta_contador", referencia: "Resposta do contador (teste, fictícia)", documento_id: doc })]);
  fonteLei = await rpc(analista, `select fis_trib_fonte_registrar($1::jsonb) r`, [j({ tipo: "lei", referencia: "Norma fictícia de teste", documento_id: doc })]);
  await expect(rpc(analista, `select fis_trib_fonte_registrar($1::jsonb) r`, [j({ tipo: "lei", referencia: "Documento demonstrativo", documento_id: docFicticio })])).rejects.toThrow(/Documento da fonte inválido/);
});

describe("0208: estrutura e privilégios", () => {
  it("27 UFs e nenhum parâmetro carregado", async () => {
    expect((await q(`select count(*)::int n from fis_trib_ufs`)).rows[0].n).toBe(27);
    expect((await q(`select count(*)::int n from fis_trib_parametros`)).rows[0].n).toBe(0);
  });
  it("nenhum papel externo (inclusive service_role) escreve nas tabelas nem executa funções internas", async () => {
    for (const t of TABELAS) for (const papel of ["anon", "authenticated", "service_role"]) for (const op of ["INSERT", "UPDATE", "DELETE", "TRUNCATE"]) {
      expect((await q(`select has_table_privilege($1, $2, $3) p`, [papel, t, op])).rows[0].p, `${papel} ${op} ${t}`).toBe(false);
    }
    for (const papel of ["anon", "service_role"]) {
      expect((await q(`select has_function_privilege($1, 'fis_trib_parametro_validar(uuid, uuid, text)', 'execute') p`, [papel])).rows[0].p).toBe(false);
      expect((await q(`select has_function_privilege($1, 'fis_difal_calculo_registrar(jsonb)', 'execute') p`, [papel])).rows[0].p).toBe(false);
    }
    for (const f of ["fis_difal_montar(text, jsonb)", "fis_trib_vigente(text, text, text, date, boolean)", "fis_trib_decisao_nesta_transacao(uuid, text)"]) {
      expect((await q(`select has_function_privilege('authenticated', $1, 'execute') p`, [f])).rows[0].p).toBe(false);
    }
  });
  it("RLS: leitor lê, quem não é do Fiscal não vê nada, anônimo não chama nada", async () => {
    await registrar(analista, { uf: "MA" });
    const fora = await novoUsuario(db, "fora@neo.com", { financeiro: "gestor" });
    expect((await como(db, leitor, () => q(`select count(*)::int n from fis_trib_parametros`))).rows[0].n).toBeGreaterThan(0);
    expect((await como(db, fora, () => q(`select count(*)::int n from fis_trib_parametros`))).rows[0].n).toBe(0);
    await expect(como(db, "anon", () => q(`select fis_trib_fonte_registrar('{}')`))).rejects.toThrow(/permission denied/);
  });
});

describe("0208: cadastro e fontes", () => {
  it("nasce pesquisado; nunca nasce validado; leitor não cadastra; combinação inválida recusada", async () => {
    const id = await registrar(analista, {});
    expect((await linha(id)).st).toBe("pesquisada");
    await expect(registrar(analista, { status: "validada" })).rejects.toThrow(/nasce/);
    await expect(registrar(leitor, {})).rejects.toThrow(/analista/);
    await expect(registrar(analista, { tipo: "metodo_calculo" })).rejects.toThrow(/check/);
  });
  it("(5) sem fonte é recusado: pela função e por escrita direta do dono (verificação no fim da transação)", async () => {
    await expect(registrar(analista, { fontes: [] })).rejects.toThrow(/fonte/);
    await expect(comoDono(analista, () => q(`insert into fis_trib_parametros (uf, tipo, percentual, vigencia_inicio, cadastrado_por) values ('PB', 'fcp', 1, '2024-01-01', $1)`, [analista]))).rejects.toThrow(/sem fonte/);
    await expect(comoDono(null, () => q(`insert into fis_trib_parametros (uf, tipo, percentual, vigencia_inicio, cadastrado_por) values ('PB', 'fcp', 1, '2024-01-01', $1)`, [analista]))).rejects.toThrow(/usuário identificado/);
  });
  it("a natureza vem do tipo; 'texto_oficial' informado pelo cliente é recusado; resposta do contador é 'profissional'", async () => {
    await expect(rpc(analista, `select fis_trib_fonte_registrar($1::jsonb) r`, [j({ tipo: "lei", referencia: "Declarada oficial", texto_oficial: true })])).rejects.toThrow(/natureza/);
    const nat = (await q(`select id, natureza from fis_trib_fontes where id = any($1)`, [[fonteComDoc, fonteLei, fonteSemDoc]])).rows;
    expect(Object.fromEntries(nat.map((x) => [x.id, x.natureza]))).toEqual({ [fonteComDoc]: "profissional", [fonteLei]: "normativa", [fonteSemDoc]: "administrativa" });
  });
});

describe("0208: validação exclusiva do contador", () => {
  it("(1)(2) administrador e revisor não validam; analista também não", async () => {
    const id = await registrar(analista, { uf: "CE" });
    for (const quem of [admin, revisor, analista]) await expect(validar(quem, id)).rejects.toThrow(/contador/);
  });
  it("cadastrado como contador mas sem nível de gestor na área Fiscal: não valida", async () => {
    const rebaixado = await novoUsuario(db, "contador.operador@neo.com", { fiscal: "operador" });
    await como(db, admin, () => q(`select fis_definir_membro($1, 'contador', null)`, [rebaixado])).catch(() => undefined);
    const id = await registrar(analista, { uf: "CE", vigencia_inicio: "2029-01-01" });
    await expect(validar(rebaixado, id)).rejects.toThrow(/contador/);
  });
  it("(3) service_role não valida: sem execução da função e sem UPDATE direto", async () => {
    const id = await registrar(analista, { uf: "CE", vigencia_inicio: "2030-01-01" });
    await expect(como(db, "service", () => q(`select fis_trib_parametro_validar($1, $2, 'por serviço')`, [id, fonteComDoc]))).rejects.toThrow(/permission denied/);
    await expect(como(db, "service", () => q(`update fis_trib_parametros set status = 'validada' where id = $1`, [id]))).rejects.toThrow(/permission denied/);
  });
  it("(4) set_config('fis.trib_validando','sim') não libera nada: nem para service_role, nem para o dono, nem com a identidade do contador", async () => {
    const id = await registrar(analista, { uf: "CE", vigencia_inicio: "2031-01-01" });
    // um único comando (transação implícita): a variável é ligada antes de o UPDATE tocar a linha
    const ataque = `with liga as (select set_config('fis.trib_validando', 'sim', true) v)
      update fis_trib_parametros set status = 'validada', validado_por = '${contador}', validado_em = now(), validacao_evidencia = 'por fora',
             alterado_por = '${contador}', alterado_em = now()
       where id = '${id}' and exists (select 1 from liga where v = 'sim')`;
    await expect(como(db, "service", () => q(ataque))).rejects.toThrow(/permission denied/);
    await expect(comoDono(null, () => q(ataque))).rejects.toThrow(/usuário identificado/);
    await expect(comoDono(admin, () => q(ataque))).rejects.toThrow(/Autoria da alteração inválida/);
    await expect(comoDono(contador, () => q(ataque))).rejects.toThrow(/funções do módulo/);
    expect((await linha(id)).st).toBe("pesquisada");
  });
  it("exige fonte com documento e evidência; registra quem, quando, evidência e a fonte usada", async () => {
    const id = await registrar(analista, { uf: "CE", vigencia_inicio: "2032-01-01" });
    await expect(validar(contador, id, fonteSemDoc)).rejects.toThrow(/documento anexado/);
    await expect(validar(contador, id, fonteComDoc, "")).rejects.toThrow(/evidência/);
    await validar(contador, id, fonteLei, "Conferido na norma (teste)");
    expect(await linha(id)).toMatchObject({ st: "validada", validado_por: contador, validacao_evidencia: "Conferido na norma (teste)" });
    const dec = (await q(`select decisao, usuario_id, justificativa, dados from fis_decisoes where alvo = 'trib_parametro' and alvo_id = $1 order by id`, [id])).rows;
    expect(dec.map((d) => d.decisao)).toEqual(["cadastrado", "validada"]);
    expect(dec[1]).toMatchObject({ usuario_id: contador, dados: { fonte: fonteLei, natureza: "normativa", sha256: HASH, bucket: "fiscal" } });
    expect((await q(`select papel, vinculado_por from fis_trib_parametros_fontes where parametro_id = $1 and fonte_id = $2`, [id, fonteLei])).rows).toEqual([{ papel: "validacao", vinculado_por: contador }]);
  });
});

describe("0208: imutabilidade", () => {
  let id: string;
  beforeAll(async () => { id = await registrar(analista, { uf: "RN" }); await validar(contador, id); });

  it("(6)(7) validado: vigência, valor, NCM, evidência, contador e data da validação não mudam — nem pelo dono", async () => {
    for (const set of [`vigencia_fim = '2025-12-31'`, `percentual = 21`, `ncm_prefixo = '7610'`, `observacao = 'x'`, `substitui_id = id`]) {
      await expect(comoDono(contador, () => q(`update fis_trib_parametros set ${set}, alterado_por = $2, alterado_em = now() where id = $1`, [id, contador]))).rejects.toThrow(/não mudam/);
    }
    for (const set of [`validacao_evidencia = 'outra evidência'`, `validado_por = '${revisor}'`, `validado_em = now() - interval '1 day'`]) {
      await expect(comoDono(contador, () => q(`update fis_trib_parametros set ${set}, alterado_por = $2, alterado_em = now() where id = $1`, [id, contador]))).rejects.toThrow();
    }
    expect(await linha(id)).toMatchObject({ st: "validada", validado_por: contador, validacao_evidencia: "Conferido no documento anexado (teste)" });
  });
  it("revogar: analista não pode; com justificativa, preserva todos os dados e registra a decisão; revogado não muda mais", async () => {
    const antes = await linha(id);
    await expect(rpc(analista, `select fis_trib_parametro_status($1, 'revogada', 'Norma nova (teste)') r`, [id])).rejects.toThrow(/revisor|contador/);
    await expect(rpc(revisor, `select fis_trib_parametro_status($1, 'revogada', '') r`, [id])).rejects.toThrow(/Justifique/);
    await expect(rpc(contador, `select fis_trib_parametro_status($1, 'pendente', 'Voltar (teste)') r`, [id])).rejects.toThrow(/só pode ser revogado/);
    await rpc(revisor, `select fis_trib_parametro_status($1, 'revogada', 'Norma nova (teste)') r`, [id]);
    const depois = await linha(id);
    const fixos = ["uf", "tipo", "ncm_prefixo", "percentual", "vigencia_inicio", "vigencia_fim", "validado_por", "validado_em", "validacao_evidencia", "cadastrado_por"];
    for (const c of fixos) expect(depois[c], c).toEqual(antes[c]);
    expect(depois.st).toBe("revogada");
    expect((await q(`select justificativa, usuario_id from fis_decisoes where alvo_id = $1 and decisao = 'status:revogada'`, [id])).rows).toEqual([{ justificativa: "Norma nova (teste)", usuario_id: revisor }]);
    await expect(rpc(contador, `select fis_trib_parametro_status($1, 'pendente', 'Reabrir (teste)') r`, [id])).rejects.toThrow(/revogado/);
  });
  it("(8) fonte e vínculos não mudam depois de criados (nem pelo dono); nada é apagado", async () => {
    await expect(como(db, "service", () => q(`update fis_trib_fontes set referencia = 'trocada' where id = $1`, [fonteComDoc]))).rejects.toThrow(/permission denied/);
    await expect(comoDono(contador, () => q(`update fis_trib_fontes set referencia = 'trocada' where id = $1`, [fonteComDoc]))).rejects.toThrow(/imutáveis/);
    await expect(comoDono(contador, () => q(`update fis_trib_fontes set documento_id = null where id = $1`, [fonteComDoc]))).rejects.toThrow(/imutáveis/);
    await expect(comoDono(contador, () => q(`delete from fis_trib_parametros_fontes where parametro_id = $1`, [id]))).rejects.toThrow(/imutáveis/);
    await expect(comoDono(contador, () => q(`delete from fis_trib_parametros where id = $1`, [id]))).rejects.toThrow();
  });
});

describe("0208: vigência sobreposta (concorrência)", () => {
  it("(18) a exclusion constraint barra o segundo validado sobreposto, qualquer que seja a ordem ou o caminho", async () => {
    expect((await q(`select contype from pg_constraint where conname = 'fis_trib_parametros_sem_sobreposicao'`)).rows).toEqual([{ contype: "x" }]);
    const a = await registrar(analista, { uf: "AP", tipo: "fcp", percentual: 1 });
    const b = await registrar(analista, { uf: "AP", tipo: "fcp", percentual: 2, vigencia_inicio: "2025-06-01" });
    const c = await registrar(analista, { uf: "AP", tipo: "fcp", percentual: 3, ncm_prefixo: "7610" }); // outra chave (NCM): não conflita
    await validar(contador, a);
    await expect(validar(contador, b)).rejects.toThrow(/sobreposta/);
    await validar(contador, c);
    // a função não faz pré-checagem: quem barra é a constraint (vale para duas transações simultâneas: a segunda espera e falha)
    expect((await q(`select prosrc from pg_proc where proname = 'fis_trib_parametro_validar'`)).rows[0].prosrc).toMatch(/exclusion_violation/);
    await rpc(revisor, `select fis_trib_parametro_status($1, 'revogada', 'Substituído (teste)') r`, [a]);
    await validar(contador, b);
    expect((await linha(b)).st).toBe("validada");
  });
});

describe("0208: cálculo com snapshot montado pelo banco", () => {
  const op = (uf: string, x: Partial<Operacao> = {}): Operacao => ({ uf, ncm: "76109000", data: "2026-05-10", valorCentavos: 10_000_000, aliquotaInterestadual: 12, ...x });
  let idsSE: string[];
  beforeAll(async () => {
    idsSE = await conjunto("SE", "M3", true, true);        // tudo validado
    await conjunto("AM", "M3", null, true);                // M3 sem fcp_no_divisor
    await conjunto("RR", "M3", false, false);              // nada validado
    await conjunto("TO", "M1", null, true);                // M1 validado, sem divisor
  });

  it("ponta a ponta: parâmetros validados → motor TS → banco recalcula, monta snapshot real e grava com hash íntegro", async () => {
    const o = op("SE");
    const calc = calcularComParametros(await lerParametros("SE"), o);
    if (!calc.ok) throw new Error(calc.erro);
    const id = await registrarCalculo(analista, registroDoCalculo(calc, o));
    const g = (await q(`select provisorio, resultado, parametros from fis_difal_calculos where id = $1`, [id])).rows[0];
    expect(g.provisorio).toBe(false);
    expect(g.resultado).toMatchObject({ difalCentavos: 916_456, fcpCentavos: 222_785 });
    expect(g.parametros.parametros.map((p: Linha) => p.id).sort()).toEqual([...idsSE].sort());
    expect(g.parametros.todosValidados).toBe(true);
    expect(await rpc(leitor, `select fis_difal_calculo_integro($1) r`, [id])).toBe(true);
  });

  it("(9)(11)(13)(14) snapshot enviado pelo cliente é ignorado: percentual, UF, duplicatas e status falsos não entram", async () => {
    const o = op("SE");
    const calc = calcularComParametros(await lerParametros("SE"), o, { simulacao: true });
    if (!calc.ok) throw new Error(calc.erro);
    const falso = { parametros: [...calc.snapshot.parametros, calc.snapshot.parametros[0]].map((p) => ({ ...p, percentual: 99, status: "validada" })), todosValidados: true };
    const id = await registrarCalculo(analista, { ...registroDoCalculo(calc, o), parametros: falso });
    const g = (await q(`select parametros from fis_difal_calculos where id = $1`, [id])).rows[0].parametros;
    expect(g.parametros).toHaveLength(4);
    expect(g.parametros.find((p: Linha) => p.tipo === "aliquota_interna").percentual).toBe(19);
  });

  it("(9)(10)(15) resultado adulterado (percentual, método ou valor arbitrário) e versão desconhecida são recusados", async () => {
    const o = op("SE");
    const calc = calcularComParametros(await lerParametros("SE"), o);
    if (!calc.ok) throw new Error(calc.erro);
    const reg = registroDoCalculo(calc, o);
    const outroPercentual = calcularComParametros((await lerParametros("SE")).map((p) => (p.tipo === "aliquota_interna" ? { ...p, percentual: 20 } : p)), o);
    const outroMetodo = calcularComParametros((await lerParametros("SE")).map((p) => (p.tipo === "metodo_calculo" ? { ...p, metodo: "M1" as const } : p)), o);
    if (!outroPercentual.ok || !outroMetodo.ok) throw new Error("preparo");
    await expect(registrarCalculo(analista, { ...reg, resultado: outroPercentual.resultado })).rejects.toThrow(/não confere/);
    await expect(registrarCalculo(analista, { ...reg, resultado: outroMetodo.resultado })).rejects.toThrow(/não confere/);
    await expect(registrarCalculo(analista, { ...reg, resultado: { ...calc.resultado, difalCentavos: 1 } })).rejects.toThrow(/não confere/);
    await expect(registrarCalculo(analista, { ...reg, versao_motor: "difal-2" })).rejects.toThrow(/não suportada/);
    await expect(registrarCalculo(leitor, reg)).rejects.toThrow(/analista/);
    // escrita direta do dono com resultado arbitrário: o gatilho recalcula e recusa
    await expect(comoDono(analista, () => q(`insert into fis_difal_calculos (contexto, entrada, parametros, resultado, provisorio, versao_motor, integridade_sha256, calculado_por)
      values ('simulacao', $1, '{}', '{"difalCentavos": 1}', false, 'difal-1', $2, $3)`, [j(o), "b".repeat(64), analista]))).rejects.toThrow(/não confere/);
    await expect(como(db, "service", () => q(`insert into fis_difal_calculos (contexto, entrada, parametros, resultado, provisorio, versao_motor, integridade_sha256, calculado_por) values ('simulacao', '{}', '{}', '{}', true, 'difal-1', $1, $2)`, ["b".repeat(64), analista]))).rejects.toThrow(/permission denied/);
  });

  it("(11)(12) UF sem parâmetros e omissão de obrigatório: recusa, nunca vira definitivo", async () => {
    const reg = { contexto: "simulacao", entrada: op("RO"), resultado: {}, versao_motor: "difal-1" };
    await expect(registrarCalculo(analista, reg)).rejects.toThrow(/aliquota_interna: sem parâmetro/);
    await expect(registrarCalculo(analista, { ...reg, entrada: { ...op("SE"), ncm: "7610" } })).rejects.toThrow(/NCM/);
    await expect(registrarCalculo(analista, { ...reg, entrada: { ...op("SE"), valorCentavos: 10.5 } })).rejects.toThrow(/inteiro/);
    await expect(registrarCalculo(analista, { ...reg, entrada: op("SE", { data: "2023-01-01" }) })).rejects.toThrow(/sem parâmetro/);
  });

  it("(16) M3 sem fcp_no_divisor: recusado também em simulação", async () => {
    const reg = { contexto: "simulacao", entrada: op("AM"), resultado: {}, versao_motor: "difal-1" };
    await expect(registrarCalculo(analista, reg)).rejects.toThrow(/fcp_no_divisor: sem parâmetro/);
    expect(calcularComParametros(await lerParametros("AM"), op("AM"), { simulacao: true })).toMatchObject({ ok: false, erro: expect.stringMatching(/fcp_no_divisor/) });
  });

  it("(14)(17) parâmetros não validados: simulação grava provisório; NF-e é recusada", async () => {
    const o = op("RR");
    const sim = calcularComParametros(await lerParametros("RR"), o, { simulacao: true });
    if (!sim.ok) throw new Error(sim.erro);
    const id = await registrarCalculo(analista, registroDoCalculo(sim, o));
    expect((await q(`select provisorio from fis_difal_calculos where id = $1`, [id])).rows[0].provisorio).toBe(true);
    await expect(registrarCalculo(analista, registroDoCalculo(sim, o, "nfe", "6".repeat(44)))).rejects.toThrow(/NF-e bloqueado/);
  });

  it("M1 sem fcp_no_divisor calcula; M2 sobre NF emitida é recusado (simulação de NF já emitida)", async () => {
    const o = op("TO");
    const calc = calcularComParametros(await lerParametros("TO"), o);
    if (!calc.ok) throw new Error(calc.erro);
    expect(await registrarCalculo(analista, registroDoCalculo(calc, o))).toBeTruthy();
    await conjunto("AC", "M2", null, true);
    await expect(registrarCalculo(analista, { contexto: "simulacao", entrada: op("AC", { nfJaEmitida: true }), resultado: {}, versao_motor: "difal-1" })).rejects.toThrow(/já emitida/);
  });

  it("cálculo gravado é imutável", async () => {
    await expect(comoDono(analista, () => q(`update fis_difal_calculos set provisorio = false`))).rejects.toThrow(/imutáveis/);
  });
});

describe("0208: comprovação efetiva do documento", () => {
  let param: string;
  let ano = 2040; // um ano fechado por parâmetro: nenhum se sobrepõe ao outro
  const novoParam = async () => { ano++; return (param = await registrar(analista, { uf: "PI", vigencia_inicio: `${ano}-01-01`, vigencia_fim: `${ano}-12-31` })); };
  const validarCom = async (doc: string) => validar(contador, await novoParam(), await fonteDe(doc));

  it("documento inexistente: não vira fonte nem é conferido", async () => {
    const falso = randomUUID();
    await expect(fonteDe(falso)).rejects.toThrow(/Documento da fonte inválido/);
    await expect(conferir(falso, HASH)).rejects.toThrow(/não encontrado/);
  });
  it("caminho inexistente no Storage: conferência recusada e validação bloqueada", async () => {
    const { id } = await novoDoc({ bucket: null });
    await expect(conferir(id, HASH)).rejects.toThrow(/não existe no bucket fiscal/);
    expect(await pendencia(id)).toMatch(/ausente do bucket/);
    await expect(validarCom(id)).rejects.toThrow(/documento comprovado: Arquivo ausente/);
  });
  it("bucket incorreto: o mesmo caminho em outro bucket não comprova", async () => {
    const { id } = await novoDoc({ bucket: "outro" });
    await expect(conferir(id, HASH)).rejects.toThrow(/não existe no bucket fiscal/);
    await expect(validarCom(id)).rejects.toThrow(/Arquivo ausente do bucket fiscal/);
  });
  it("hash nulo: nada a conferir, validação bloqueada", async () => {
    const { id } = await novoDoc({ sha256: null });
    await expect(conferir(id, HASH)).rejects.toThrow(/sem SHA-256/);
    await expect(validarCom(id)).rejects.toThrow(/sem SHA-256/);
  });
  it("hash malformado: o registro recusa; a conferência recusa hash calculado malformado", async () => {
    await expect(novoDoc({ sha256: "XYZ" })).rejects.toThrow(/check/);
    const { id } = await novoDoc({ conferir: false });
    await expect(conferir(id, "A".repeat(64))).rejects.toThrow(/malformado/);
    await expect(conferir(id, "")).rejects.toThrow(/malformado/);
  });
  it("hash bem formado mas diferente dos bytes: conferência registra divergência e a validação é bloqueada", async () => {
    const { id } = await novoDoc({ conferir: createHash("sha256").update("outros bytes").digest("hex") });
    expect((await q(`select resultado from fis_trib_documentos_conferencias where documento_id = $1`, [id])).rows).toEqual([{ resultado: "diverge" }]);
    await expect(validarCom(id)).rejects.toThrow(/não confere/);
  });
  it("sem conferência no servidor (hash só declarado no registro): validação bloqueada", async () => {
    const { id } = await novoDoc({ conferir: false });
    expect(await pendencia(id)).toMatch(/não conferidos/);
    await expect(validarCom(id)).rejects.toThrow(/não conferidos/);
  });
  it("só o componente de servidor (service_role) grava conferência; usuário nenhum, nem o contador", async () => {
    const { id } = await novoDoc({ conferir: false });
    for (const quem of [analista, contador, admin]) {
      await expect(como(db, quem, () => q(`select fis_trib_documento_conferir($1, $2, 1, $3, 'v', now())`, [id, HASH, randomUUID()]))).rejects.toThrow(/permission denied/);
      await expect(como(db, quem, () => q(`select fis_trib_documento_objeto($1)`, [id]))).rejects.toThrow(/permission denied/);
      await expect(como(db, quem, () => q(`select fis_trib_objeto_atual('x')`))).rejects.toThrow(/permission denied/);
    }
    await expect(como(db, contador, () => q(`insert into fis_trib_documentos_conferencias (documento_id, bucket, objeto_nome, objeto_id, objeto_versao, sha256_calculado, sha256_registrado, tamanho_bytes, resultado)
      values ($1, 'fiscal', 'x', $2, 'v', $3, $3, 1, 'confere')`, [id, randomUUID(), HASH]))).rejects.toThrow(/permission denied/);
  });
  it("documento fictício e documento arquivado não comprovam", async () => {
    const fict = (await q(`insert into fis_documentos (tipo, titulo, empresa_id, ficticio) values ('parecer', 'Demonstração', $1, true) returning id`, [empresa])).rows[0].id;
    await expect(conferir(fict, HASH)).rejects.toThrow(/fictício/);
    expect(await pendencia(fict)).toMatch(/fictício/);
    const { id } = await novoDoc();
    const fonte = await fonteDe(id);
    await rpc(revisor, `select fis_documento_arquivar($1, $2) r`, [id, "Arquivado no teste (fictício)"]);
    expect(await pendencia(id)).toMatch(/arquivado/);
    await expect(validar(contador, await novoParam(), fonte)).rejects.toThrow(/documento anexado/);
    await expect(fonteDe(id)).rejects.toThrow(/Documento da fonte inválido/);
  });
  it("documento com bytes conferidos: valida e grava bucket, caminho, objeto e conferência na decisão", async () => {
    const { id, caminho } = await novoDoc();
    expect(await pendencia(id)).toBeNull();
    await validarCom(id);
    expect((await linha(param)).st).toBe("validada");
    const dec = (await q(`select dados from fis_decisoes where alvo_id = $1 and decisao = 'validada'`, [param])).rows[0].dados;
    expect(dec).toMatchObject({ documento: id, sha256: HASH, bucket: "fiscal", caminho });
    expect(dec.conferencia).toBeTruthy();
  });
  it("substituição do arquivo depois da validação: nova versão e arquivamento recusados; troca física no bucket é detectada", async () => {
    const { id, caminho } = await novoDoc();
    await validarCom(id);
    await expect(rpc(analista, `select fis_documento_registrar($1::jsonb) r`, [j({ empresa_id: empresa, substitui_id: id, motivo_substituicao: "Trocar a prova (teste)",
      arquivo_path: `fiscal.creditos/${empresa}/${randomUUID()}-v2.pdf`, sha256: HASH })])).rejects.toThrow(/prova da validação/);
    await expect(rpc(revisor, `select fis_documento_arquivar($1, $2) r`, [id, "Arquivar a prova (teste)"])).rejects.toThrow(/prova da validação/);
    await expect(comoDono(contador, () => q(`update fis_documentos set sha256 = $2 where id = $1`, [id, "b".repeat(64)]))).rejects.toThrow(/não muda/);
    // usuário da API não sobrescreve o objeto (sem política de update no bucket)
    const r = await como(db, analista, () => q(`update storage.objects set version = gen_random_uuid()::text where name = $1`, [caminho]));
    expect(r.affectedRows ?? 0).toBe(0);
    expect(await pendencia(id)).toBeNull();
    // quem ignora as políticas (service_role/admin do projeto) consegue trocar o objeto: a prova deixa de valer e isso aparece
    await como(db, "service", () => q(`update storage.objects set version = gen_random_uuid()::text where name = $1`, [caminho]));  // sobrescrita, como o storage-api faz
    expect(await pendencia(id)).toMatch(/mudou no bucket/);
  });
  it("exclusão do arquivo: registro do documento não se apaga; usuário da API não apaga o objeto; exclusão pelo serviço é detectada", async () => {
    const { id, caminho } = await novoDoc();
    await validarCom(id);
    await expect(comoDono(contador, () => q(`delete from fis_documentos where id = $1`, [id]))).rejects.toThrow();
    const r = await como(db, analista, () => q(`delete from storage.objects where name = $1`, [caminho]));
    expect(r.affectedRows ?? 0).toBe(0);
    expect(await pendencia(id)).toBeNull();
    await como(db, "service", () => q(`delete from storage.objects where name = $1`, [caminho]));
    expect(await pendencia(id)).toMatch(/ausente do bucket/);
    // apagar e reenviar com o mesmo nome gera outro objeto: também não comprova
    await q(`insert into storage.objects (bucket_id, name, owner, version) values ('fiscal', $1, $2, gen_random_uuid()::text)`, [caminho, analista]);
    expect(await pendencia(id)).toMatch(/mudou no bucket/);
  });
  it("vínculo, fonte e conferência não mudam depois da validação", async () => {
    const { id } = await novoDoc();
    await validarCom(id);
    await expect(comoDono(contador, () => q(`update fis_trib_parametros_fontes set fonte_id = $2 where parametro_id = $1`, [param, fonteSemDoc]))).rejects.toThrow(/imutáveis/);
    await expect(comoDono(contador, () => q(`delete from fis_trib_parametros_fontes where parametro_id = $1 and papel = 'validacao'`, [param]))).rejects.toThrow(/imutáveis/);
    await expect(comoDono(contador, () => q(`update fis_trib_documentos_conferencias set resultado = 'diverge' where documento_id = $1`, [id]))).rejects.toThrow(/imutáveis/);
    await expect(como(db, "service", () => q(`delete from fis_trib_documentos_conferencias where documento_id = $1`, [id]))).rejects.toThrow(/permission denied/);
  });
});

describe("0208: NF-e bloqueada até a F2", () => {
  const entrada = { uf: "SE", ncm: "76109000", data: "2026-05-10", valorCentavos: 10_000_000, aliquotaInterestadual: 12 };
  it("simulação continua gravando", async () => {
    const calc = calcularComParametros(await lerParametros("SE"), entrada);
    if (!calc.ok) throw new Error(calc.erro);
    expect(await registrarCalculo(analista, registroDoCalculo(calc, entrada))).toBeTruthy();
  });
  it("contexto NF-e com chave de 44 dígitos inventada é recusado pela função, mesmo com resultado correto e parâmetros validados", async () => {
    const calc = calcularComParametros(await lerParametros("SE"), { ...entrada, nfJaEmitida: true });
    if (!calc.ok) throw new Error(calc.erro);
    await expect(registrarCalculo(analista, registroDoCalculo(calc, { ...entrada, nfJaEmitida: true }, "nfe", "51".padEnd(44, "0")))).rejects.toThrow(/NF-e bloqueado/);
  });
  it("a recusa está no banco: escrita direta do dono também é barrada (gatilho e constraint)", async () => {
    await expect(comoDono(analista, () => q(`insert into fis_difal_calculos (contexto, chave_nfe, entrada, parametros, resultado, provisorio, versao_motor, integridade_sha256, calculado_por)
      values ('nfe', $1, '{}', '{}', '{}', false, 'difal-1', $2, $3)`, ["5".repeat(44), "b".repeat(64), analista]))).rejects.toThrow(/NF-e bloqueado/);
    expect((await q(`select pg_get_constraintdef(oid) d from pg_constraint where conname = 'fis_difal_calculos_so_simulacao'`)).rows[0].d).toMatch(/simulacao/);
    expect((await q(`select count(*)::int n from fis_difal_calculos where contexto = 'nfe'`)).rows[0].n).toBe(0);
  });
});

describe("0208: extensão btree_gist", () => {
  const bancoVazio = async (sql: string) => {
    const b = new PGliteClasse({ extensions: { btree_gist } });
    await b.exec(sql);
    return b;
  };
  const schemaDa = async (b: PGlite) =>
    (await b.query<Linha>(`select n.nspname s from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'btree_gist'`)).rows[0]?.s;

  it("no banco migrado está no schema extensions e a exclusion constraint funciona (código 23P01)", async () => {
    expect(await schemaDa(db)).toBe("extensions");
    expect(PREPARO_SUPABASE).toMatch(/create schema extensions/);
    await expect(db.exec(`begin;
      create temp table t (k text, p daterange, exclude using gist (k with =, p with &&));
      insert into t values ('a', '[2024-01-01,2024-12-31]'), ('a', '[2024-06-01,2025-01-31]');`)).rejects.toMatchObject({ code: "23P01" });
    await db.exec("rollback");
  });
  it("ausente: instala em extensions", async () => {
    const b = await bancoVazio(`create schema extensions;`);
    await b.exec(BLOCO_EXTENSAO);
    expect(await schemaDa(b)).toBe("extensions");
  });
  it("já em extensions: segue sem erro e não reinstala", async () => {
    const b = await bancoVazio(`create schema extensions; create extension btree_gist with schema extensions;`);
    await b.exec(BLOCO_EXTENSAO);
    expect(await schemaDa(b)).toBe("extensions");
  });
  it("em outro schema: para com erro claro e NÃO move a extensão", async () => {
    const b = await bancoVazio(`create schema extensions; create extension btree_gist with schema public;`);
    await expect(b.exec(BLOCO_EXTENSAO)).rejects.toThrow(/já instalada no schema "public".*Não movo/);
    expect(await schemaDa(b)).toBe("public");
  });
  it("sem o schema extensions: para com erro claro", async () => {
    const b = await bancoVazio(`select 1;`);
    await expect(b.exec(BLOCO_EXTENSAO)).rejects.toThrow(/schema "extensions" não existe/);
    expect(await schemaDa(b)).toBeUndefined();
  });
});

describe("0208: reversão", () => {
  it("(19) com dados: aborta e não apaga nada", async () => {
    await expect(db.exec(REVERTER)).rejects.toThrow(/recusada/);
    expect((await q(`select count(*)::int n from pg_tables where tablename = any($1)`, [TABELAS])).rows[0].n).toBe(TABELAS.length);
  });
  it("(20) só com as 27 UFs estruturais: reverte tudo", async () => {
    const limpo = await criarBanco();
    await limpo.exec(REVERTER);
    expect((await limpo.query<Linha>(`select count(*)::int n from pg_tables where tablename = any($1)`, [TABELAS])).rows[0].n).toBe(0);
    expect((await limpo.query<Linha>(`select count(*)::int n from pg_proc where proname like 'fis\\_trib\\_%' or proname like 'fis\\_difal\\_%'`)).rows[0].n).toBe(0);
  });
});
