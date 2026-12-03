// 0208: concorrência REAL na validação (duas conexões PostgreSQL independentes). O PGlite tem uma conexão só e não serve.
// Roda só com um PostgreSQL de verdade (17+, com a extensão btree_gist) e um banco DESCARTÁVEL cujo nome termina em "_teste":
//   NEO_PG_TESTE_URL=postgres://postgres:senha@localhost:5432/neo_teste  NEO_PSQL=C:\caminho\psql.exe  npx vitest run tests/db/fis-difal-concorrencia.pg.test.ts
// Sem NEO_PG_TESTE_URL o arquivo é pulado (aparece como "skipped"). Dados todos FICTÍCIOS. Detalhes: docs/fase-1-preparacao/README.md.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { PREPARO_SUPABASE } from "./harness";

const URL_TESTE = process.env.NEO_PG_TESTE_URL ?? "";
const PSQL = process.env.NEO_PSQL ?? "psql";

type Saida = { codigo: number; out: string; err: string; ms: number };
function psql(sql: string): Promise<Saida> {
  const inicio = Date.now();
  return new Promise((ok, falha) => {
    const p = spawn(PSQL, [URL_TESTE, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", falha);
    p.on("close", (codigo) => ok({ codigo: codigo ?? -1, out: out.trim(), err: err.trim(), ms: Date.now() - inicio }));
    p.stdin.end(sql);
  });
}
async function exigir(sql: string) {
  const r = await psql(sql);
  if (r.codigo !== 0) throw new Error(r.err);
  return r.out;
}

const u = { admin: randomUUID(), analista: randomUUID(), contador: randomUUID() };
const como = (uid: string) => `set role authenticated;
  select set_config('request.jwt.claim.sub', '${uid}', false);
  select set_config('request.jwt.claims', '{"sub":"${uid}","amr":[{"method":"password","timestamp":1}]}', false);`;
const BYTES = Buffer.from("Documento FICTICIO do teste de concorrencia da 0208");
const HASH = createHash("sha256").update(BYTES).digest("hex");
let fonte = "";

/** Dois parâmetros com a MESMA chave lógica (UF, tipo, NCM) e vigências sobrepostas, ainda não validados. */
async function parSobreposto(uf: string) {
  const reg = (pct: number, ini: string) => exigir(`${como(u.analista)}
    select fis_trib_parametro_registrar('{"uf":"${uf}","tipo":"fcp","percentual":${pct},"vigencia_inicio":"${ini}","fontes":["${fonte}"]}'::jsonb);`);
  return [(await reg(1, "2024-01-01")).split("\n").pop()!, (await reg(2, "2025-06-01")).split("\n").pop()!];
}
const validacao = (param: string, antes: string, depois: string) => `${como(u.contador)}
  begin;
  select fis_trib_parametro_validar('${param}', '${fonte}', 'Conferido no documento (teste de concorrência)');
  ${antes}
  ${depois}`;

describe.skipIf(!URL_TESTE)("0208: validações concorrentes em PostgreSQL real", () => {
  beforeAll(async () => {
    if (!/_teste(\?|$)/.test(URL_TESTE)) throw new Error("NEO_PG_TESTE_URL deve apontar para um banco descartável cujo nome termina em _teste.");
    if ((await exigir(`select count(*) from pg_tables where schemaname = 'public'`)) !== "0") throw new Error("O banco de teste precisa estar vazio.");
    // papéis são do cluster inteiro: cria só se ainda não existirem
    const preparo = PREPARO_SUPABASE.replace(/create role (\w+) ([^;]+);/g,
      (_, r, o) => `do $r$ begin create role ${r} ${o}; exception when duplicate_object then null; end $r$;`);
    const pasta = join(process.cwd(), "supabase", "migrations");
    const migrations = readdirSync(pasta).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(join(pasta, f), "utf8"));
    await exigir([preparo, ...migrations].join("\n;\n"));
    const empresa = randomUUID(), doc = randomUUID(), caminho = `fiscal.creditos/${empresa}/${randomUUID()}-fonte.pdf`;
    await exigir(`
      insert into auth.users (id, email) values ('${u.admin}', 'admin@teste.invalid'), ('${u.analista}', 'analista@teste.invalid'), ('${u.contador}', 'contador@teste.invalid');
      update perfis set admin_geral = true where id = '${u.admin}';
      insert into permissoes (perfil_id, area, nivel) values ('${u.analista}', 'fiscal', 'operador'), ('${u.contador}', 'fiscal', 'gestor');
      insert into fis_membros (perfil_id, papel) values ('${u.contador}', 'contador');
      insert into empresas (id, razao_social, nome_curto, cnpj) values ('${empresa}', 'Empresa Teste (FICTÍCIA)', 'T', '11.222.333/0001-81');
      insert into fis_documentos (id, tipo, titulo, empresa_id, arquivo_path, nome_arquivo, tamanho_bytes, sha256)
        values ('${doc}', 'parecer', 'Documento fictício', '${empresa}', '${caminho}', 'fonte.pdf', ${BYTES.length}, '${HASH}');
      insert into storage.objects (bucket_id, name, owner, version, metadata) values ('fiscal', '${caminho}', '${u.analista}', gen_random_uuid()::text, '{"size":${BYTES.length}}');
      set role service_role;
      select fis_trib_documento_conferir('${doc}', '${HASH}', ${BYTES.length}, (o->>'objeto_id')::uuid, o->>'versao', (o->>'atualizado_em')::timestamptz)
        from (select fis_trib_documento_objeto('${doc}') o) x;`);
    fonte = (await exigir(`${como(u.analista)}
      select fis_trib_fonte_registrar('{"tipo":"parecer","referencia":"Fonte fictícia de teste","documento_id":"${doc}"}'::jsonb);`)).split("\n").pop()!;
  });

  it("duas transações simultâneas: a segunda ESPERA a primeira e falha pela exclusion constraint; só uma fica validada", async () => {
    const [a, b] = await parSobreposto("TO");
    const sessaoA = psql(validacao(a, "select pg_sleep(3);", "commit;"));
    await new Promise((r) => setTimeout(r, 1000));            // B começa com A ainda aberta
    const sessaoB = psql(validacao(b, "", "commit;"));
    const [ra, rb] = await Promise.all([sessaoA, sessaoB]);
    expect(ra.codigo, ra.err).toBe(0);
    expect(rb.codigo).not.toBe(0);
    expect(rb.err).toMatch(/vigência sobreposta/);
    expect(rb.ms).toBeGreaterThan(1500);                        // ficou bloqueada até A terminar: não foi checagem prévia
    expect(await exigir(`select string_agg(id::text || ':' || status::text, ',' order by percentual) from fis_trib_parametros where id in ('${a}', '${b}')`))
      .toBe(`${a}:validada,${b}:pesquisada`);
    expect(await exigir(`select count(*) from fis_decisoes where alvo_id = '${b}' and decisao = 'validada'`)).toBe("0");
    expect(await exigir(`select count(*) from fis_trib_parametros_fontes where parametro_id = '${b}' and papel = 'validacao'`)).toBe("0");
  });

  it("se a primeira desiste (rollback), a segunda conclui: quem decide é a constraint, não a ordem de chegada", async () => {
    const [a, b] = await parSobreposto("RO");
    const sessaoA = psql(validacao(a, "select pg_sleep(3);", "rollback;"));
    await new Promise((r) => setTimeout(r, 1000));
    const sessaoB = psql(validacao(b, "", "commit;"));
    const [ra, rb] = await Promise.all([sessaoA, sessaoB]);
    expect(ra.codigo, ra.err).toBe(0);
    expect(rb.codigo, rb.err).toBe(0);
    expect(rb.ms).toBeGreaterThan(1500);
    expect(await exigir(`select string_agg(status::text, ',' order by percentual) from fis_trib_parametros where id in ('${a}', '${b}')`)).toBe("pesquisada,validada");
  });
});
