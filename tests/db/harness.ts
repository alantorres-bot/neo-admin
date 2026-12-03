// Banco de teste: Postgres em memória (PGlite) com o mínimo do Supabase que as migrations usam.
// Roda as migrations reais de supabase/migrations/, então testa o SQL que vai para produção.
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist"; // 0208: exclusion constraint da vigência
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Linha de resultado de SQL ad hoc nos testes: as colunas variam de consulta para consulta.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Linha = Record<string, any>;

export type Nivel ="sem_acesso" | "consulta" | "operador" | "gestor" | "administrador";

const PREPARO_SUPABASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema auth;
  create schema storage;
  create schema extensions; -- como no Supabase: extensões (ex.: btree_gist da 0208) ficam aqui
  grant usage on schema public, auth, storage to anon, authenticated, service_role;

  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    encrypted_password text,
    raw_user_meta_data jsonb not null default '{}',
    raw_app_meta_data jsonb not null default '{}'
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;

  create table storage.buckets (
    id text primary key, name text not null, public boolean not null default false, file_size_limit bigint
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
    name text, owner uuid,
    created_at timestamptz default now(), updated_at timestamptz default now(), -- a 0208 confere se o objeto mudou
    version text, metadata jsonb  -- como no storage-api: version = UUID novo a cada envio; metadata.size = tamanho
  );
  -- como no storage-api (migration 0011): o updated_at é renovado em toda alteração da linha
  create function storage.renovar_updated_at() returns trigger language plpgsql as $f$ begin new.updated_at = now(); return new; end $f$;
  create trigger update_objects_updated_at before update on storage.objects for each row execute function storage.renovar_updated_at();
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language plpgsql as $$
  declare partes text[];
  begin
    partes := string_to_array(name, '/');
    return partes[1:array_length(partes, 1) - 1];
  end $$;
  grant all on storage.objects, storage.buckets to authenticated, service_role;

  -- como no Supabase: tudo que o dono cria em public nasce acessível aos papéis da API
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export { PREPARO_SUPABASE };

export async function criarBanco(opcoes: { ate?: string } = {}): Promise<PGlite> {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(PREPARO_SUPABASE);
  const pasta = join(process.cwd(), "supabase", "migrations");
  const arquivos = readdirSync(pasta).filter((f) => f.endsWith(".sql")).sort();
  for (const arquivo of arquivos) {
    if (opcoes.ate && arquivo > opcoes.ate) break;
    try {
      await db.exec(readFileSync(join(pasta, arquivo), "utf8"));
    } catch (e) {
      throw new Error(`Falha na migration ${arquivo}: ${(e as Error).message}`);
    }
  }
  return db;
}

/** Cria o usuário no Auth (o gatilho cria o perfil) e aplica as permissões por área. */
export async function novoUsuario(
  db: PGlite,
  email: string,
  permissoes: Record<string, Nivel> = {},
  opcoes: { ativo?: boolean; deveTrocarSenha?: boolean } = {},
): Promise<string> {
  const appMeta = JSON.stringify(opcoes.deveTrocarSenha ? { deve_trocar_senha: true } : {});
  const r = await db.query<{ id: string }>(
    `insert into auth.users (email, encrypted_password, raw_app_meta_data) values ($1, 'hash-inicial', $2) returning id`,
    [email, appMeta],
  );
  const id = r.rows[0].id;
  for (const [area, nivel] of Object.entries(permissoes)) {
    await db.query(`insert into permissoes (perfil_id, area, nivel) values ($1, $2, $3)`, [id, area, nivel]);
  }
  if (opcoes.ativo === false) await db.query(`update perfis set ativo = false where id = $1`, [id]);
  return id;
}

type Quem = string | "service" | "anon";

/**
 * Executa `fn` com o papel e o usuário da API do Supabase (RLS valendo).
 * `oauth: true` simula sessão iniciada pelo Google (claim `amr`); o padrão é sessão por senha.
 */
export async function como<T>(db: PGlite, quem: Quem, fn: () => Promise<T>, opcoes: { oauth?: boolean } = {}): Promise<T> {
  const papel = quem === "service" ? "service_role" : quem === "anon" ? "anon" : "authenticated";
  const sub = quem === "service" || quem === "anon" ? "" : quem;
  const claims = sub ? JSON.stringify({ sub, amr: [{ method: opcoes.oauth ? "oauth" : "password", timestamp: 1 }] }) : "";
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [sub]);
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
  await db.exec(`set role ${papel}`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
}
