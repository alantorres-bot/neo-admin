-- =========================================================
-- Neo Admin — 0208 FISCAL: BASE TRIBUTÁRIA DO DIFAL (Fase 1 da Central de Inteligência Tributária)
-- Decisão D-1 (aprovada pelo Alan em 02/12/2026; docs/modulos/fiscal-difal.md): o Neo Admin é o dono dos parâmetros e do
-- motor; a Vigilância Fiscal só os consumirá validados, por API versionada (fase futura). Testes: tests/db/fis-difal-parametros.test.ts.
--
-- O que cria (reaproveita do Fiscal: fis_pode/fis_exigir/fis_papel_atual, fis_documentos, fis_decisoes, fn_auditoria):
--  - fis_trib_ufs: as 27 UFs (dado geográfico; nenhum dado tributário é carregado aqui);
--  - fis_trib_fontes: fonte normativa ou documental de cada parâmetro (lei, decreto, portal, resposta do contador…);
--  - fis_trib_parametros: alíquota interna, FCP (por NCM), método M1/M2/M3 e FCP no divisor, por UF e vigência;
--  - fis_difal_calculos: cada cálculo com o SNAPSHOT dos parâmetros usados (imutável).
-- Regras inegociáveis garantidas no banco:
--  - nenhum parâmetro nasce "validada" (gatilho); todo parâmetro nasce com pelo menos uma fonte;
--  - só o papel "contador" (cadastrado em fis_membros) valida, com evidência registrada; parâmetro validado não muda de
--    valor (corrige-se revogando e cadastrando outro); duas validações com vigência sobreposta são recusadas;
--  - cálculo com qualquer parâmetro não validado é gravado como provisório (nunca vira guia nem crédito).
-- Sem interruptor: nada aqui roda sozinho nem fala com terceiros.
-- Reversão: docs/fase-1-preparacao/0208_reverter.sql.
-- =========================================================

-- 1) UFs ------------------------------------------------------------------------------------------------------------------
create table fis_trib_ufs (
  uf char(2) primary key check (uf ~ '^[A-Z]{2}$'),
  nome text not null,
  codigo_ibge smallint not null unique
);
insert into fis_trib_ufs (uf, nome, codigo_ibge) values
  ('RO', 'Rondônia', 11), ('AC', 'Acre', 12), ('AM', 'Amazonas', 13), ('RR', 'Roraima', 14), ('PA', 'Pará', 15),
  ('AP', 'Amapá', 16), ('TO', 'Tocantins', 17), ('MA', 'Maranhão', 21), ('PI', 'Piauí', 22), ('CE', 'Ceará', 23),
  ('RN', 'Rio Grande do Norte', 24), ('PB', 'Paraíba', 25), ('PE', 'Pernambuco', 26), ('AL', 'Alagoas', 27), ('SE', 'Sergipe', 28),
  ('BA', 'Bahia', 29), ('MG', 'Minas Gerais', 31), ('ES', 'Espírito Santo', 32), ('RJ', 'Rio de Janeiro', 33), ('SP', 'São Paulo', 35),
  ('PR', 'Paraná', 41), ('SC', 'Santa Catarina', 42), ('RS', 'Rio Grande do Sul', 43), ('MS', 'Mato Grosso do Sul', 50),
  ('MT', 'Mato Grosso', 51), ('GO', 'Goiás', 52), ('DF', 'Distrito Federal', 53);

-- 2) FONTES ---------------------------------------------------------------------------------------------------------------
create table fis_trib_fontes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('lei', 'decreto', 'convenio', 'resolucao', 'portal_sefaz', 'parecer', 'resposta_contador', 'outro')),
  referencia text not null check (length(trim(referencia)) >= 5),   -- ex.: "Dec. 42.843/2022 (PB), art. X"
  url text,
  documento_id uuid references fis_documentos(id),                   -- cópia guardada no repositório fiscal
  texto_oficial boolean not null default false,                      -- lido no diário oficial (não em site de terceiros)
  consultada_em date not null default fis_hoje(),
  criado_por uuid references perfis(id) default auth.uid(),
  criado_em timestamptz not null default now()
);
create trigger trg_fis_trib_fontes_sem_delete before delete on fis_trib_fontes for each row execute function fn_bloquear_delete();
create trigger trg_aud_fis_trib_fontes after insert or update on fis_trib_fontes for each row execute function fn_auditoria();

-- 3) PARÂMETROS -----------------------------------------------------------------------------------------------------------
create type fis_trib_status as enum ('pesquisada', 'pendente', 'controvertida', 'validada', 'revogada');

create table fis_trib_parametros (
  id uuid primary key default gen_random_uuid(),
  uf char(2) not null references fis_trib_ufs(uf),
  tipo text not null check (tipo in ('aliquota_interna', 'fcp', 'metodo_calculo', 'fcp_no_divisor')),
  ncm_prefixo text check (ncm_prefixo ~ '^[0-9]{2,8}$'),             -- nulo = qualquer NCM; o mais específico vence
  percentual numeric(7,4) check (percentual >= 0 and percentual < 100),
  metodo text check (metodo in ('M1', 'M2', 'M3')),
  booleano boolean,
  vigencia_inicio date not null,
  vigencia_fim date,
  status fis_trib_status not null default 'pesquisada',
  observacao text,
  substitui_id uuid references fis_trib_parametros(id),
  cadastrado_por uuid references perfis(id) default auth.uid(),
  cadastrado_em timestamptz not null default now(),
  alterado_por uuid references perfis(id),
  alterado_em timestamptz,
  validado_por uuid references perfis(id),
  validado_em timestamptz,
  validacao_evidencia text,
  check (vigencia_fim is null or vigencia_fim >= vigencia_inicio),
  check (case tipo when 'aliquota_interna' then percentual is not null and metodo is null and booleano is null
                   when 'fcp' then percentual is not null and metodo is null and booleano is null
                   when 'metodo_calculo' then metodo is not null and percentual is null and booleano is null
                   else booleano is not null and percentual is null and metodo is null end),
  check (status <> 'validada' or (validado_por is not null and validado_em is not null and length(trim(validacao_evidencia)) >= 5))
);
comment on table fis_trib_parametros is 'Parâmetros de DIFAL por UF. Só "validada" (pelo contador) entra em cálculo definitivo; o resto só em simulação.';
create index idx_fis_trib_parametros_busca on fis_trib_parametros (uf, tipo, vigencia_inicio) where status <> 'revogada';
create trigger trg_fis_trib_parametros_sem_delete before delete on fis_trib_parametros for each row execute function fn_bloquear_delete();
create trigger trg_aud_fis_trib_parametros after insert or update on fis_trib_parametros for each row execute function fn_auditoria();

create table fis_trib_parametros_fontes (
  parametro_id uuid not null references fis_trib_parametros(id),
  fonte_id uuid not null references fis_trib_fontes(id),
  papel text not null default 'pesquisa' check (papel in ('pesquisa', 'validacao')),
  primary key (parametro_id, fonte_id)
);
create trigger trg_fis_trib_parametros_fontes_sem_delete before delete on fis_trib_parametros_fontes for each row execute function fn_bloquear_delete();

-- Integridade que nem função nem service role contornam.
create function fis_trib_parametros_regras() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.status in ('validada', 'revogada') then raise exception 'Parâmetro novo nasce pesquisada, pendente ou controvertida.'; end if;
    return new;
  end if;
  if old.status = 'revogada' then raise exception 'Parâmetro revogado não muda.'; end if;
  if old.status = 'validada' and (new.uf, new.tipo, new.ncm_prefixo, new.percentual, new.metodo, new.booleano, new.vigencia_inicio)
       is distinct from (old.uf, old.tipo, old.ncm_prefixo, old.percentual, old.metodo, old.booleano, old.vigencia_inicio) then
    raise exception 'Parâmetro validado não muda de valor: revogue e cadastre outro.';
  end if;
  if old.status = 'validada' and new.status not in ('validada', 'revogada') then raise exception 'Parâmetro validado só pode ser revogado.'; end if;
  if new.status = 'validada' and old.status <> 'validada' and coalesce(current_setting('fis.trib_validando', true), '') <> 'sim' then
    raise exception 'Validação só pela função fis_trib_parametro_validar.';
  end if;
  return new;
end $$;
create trigger trg_fis_trib_parametros_regras before insert or update on fis_trib_parametros
  for each row execute function fis_trib_parametros_regras();

-- 4) CÁLCULOS COM SNAPSHOT -------------------------------------------------------------------------------------------------
create table fis_difal_calculos (
  id uuid primary key default gen_random_uuid(),
  contexto text not null check (contexto in ('simulacao', 'nfe')),
  chave_nfe text check (chave_nfe ~ '^[0-9]{44}$'),
  entrada jsonb not null,
  parametros jsonb not null,            -- snapshot (lib/modulos/fiscal/difal/parametros.ts: Snapshot)
  resultado jsonb not null,
  provisorio boolean not null,
  versao_motor text not null,
  calculado_por uuid references perfis(id) default auth.uid(),
  calculado_em timestamptz not null default now(),
  check (contexto = 'simulacao' or chave_nfe is not null)
);
create trigger trg_fis_difal_calculos_imutavel before update or delete on fis_difal_calculos for each row execute function fn_bloquear_alteracao();

-- 5) FUNÇÕES ---------------------------------------------------------------------------------------------------------------
create function fis_trib_fonte_registrar(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform fis_exigir('lancar');
  insert into fis_trib_fontes (tipo, referencia, url, documento_id, texto_oficial, consultada_em)
  values (p ->> 'tipo', trim(p ->> 'referencia'), nullif(trim(p ->> 'url'), ''), nullif(p ->> 'documento_id', '')::uuid,
          coalesce((p ->> 'texto_oficial')::boolean, false), coalesce(nullif(p ->> 'consultada_em', '')::date, fis_hoje()))
  returning id into v_id;
  return v_id;
end $$;

create function fis_trib_parametro_registrar(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_fontes uuid[] := array(select jsonb_array_elements_text(coalesce(p -> 'fontes', '[]'::jsonb))::uuid);
begin
  perform fis_exigir('lancar');
  if cardinality(v_fontes) = 0 then raise exception 'Informe pelo menos uma fonte: nenhum parâmetro entra sem origem.'; end if;
  if exists (select 1 from unnest(v_fontes) f where not exists (select 1 from fis_trib_fontes where id = f)) then
    raise exception 'Fonte não encontrada.';
  end if;
  insert into fis_trib_parametros (uf, tipo, ncm_prefixo, percentual, metodo, booleano, vigencia_inicio, vigencia_fim, status, observacao, substitui_id)
  values (upper(p ->> 'uf'), p ->> 'tipo', nullif(p ->> 'ncm_prefixo', ''), (p ->> 'percentual')::numeric, nullif(p ->> 'metodo', ''),
          (p ->> 'booleano')::boolean, (p ->> 'vigencia_inicio')::date, nullif(p ->> 'vigencia_fim', '')::date,
          coalesce(nullif(p ->> 'status', ''), 'pesquisada')::fis_trib_status, nullif(trim(p ->> 'observacao'), ''),
          nullif(p ->> 'substitui_id', '')::uuid)
  returning id into v_id;
  insert into fis_trib_parametros_fontes (parametro_id, fonte_id) select v_id, unnest(v_fontes);
  perform fis_registrar_decisao('trib_parametro', v_id, null, 'cadastrado', p ->> 'observacao', p);
  return v_id;
end $$;

-- Situação sem validar: pesquisada ↔ pendente ↔ controvertida; revogar (validado exige quem valida).
create function fis_trib_parametro_status(p_id uuid, p_status fis_trib_status, p_justificativa text) returns void
language plpgsql security definer set search_path = public as $$
declare r fis_trib_parametros;
begin
  select * into r from fis_trib_parametros where id = p_id for update;
  if r.id is null then raise exception 'Parâmetro não encontrado.'; end if;
  if p_status = 'validada' then raise exception 'Use fis_trib_parametro_validar.'; end if;
  if length(trim(coalesce(p_justificativa, ''))) < 5 then raise exception 'Justifique a mudança.'; end if;
  perform fis_exigir(case when r.status = 'validada' then 'validar' else 'lancar' end);
  update fis_trib_parametros set status = p_status, alterado_por = auth.uid(), alterado_em = now() where id = p_id;
  perform fis_registrar_decisao('trib_parametro', p_id, null, 'status:' || p_status, p_justificativa, jsonb_build_object('de', r.status));
end $$;

-- Validação humana do contador: papel "contador" + evidência + fonte de validação com documento ou texto oficial.
create function fis_trib_parametro_validar(p_id uuid, p_fonte uuid, p_evidencia text) returns void
language plpgsql security definer set search_path = public as $$
declare r fis_trib_parametros; f fis_trib_fontes;
begin
  if fis_papel_atual() is distinct from 'contador' then raise exception 'Somente o contador valida parâmetros tributários.'; end if;
  select * into r from fis_trib_parametros where id = p_id for update;
  if r.id is null then raise exception 'Parâmetro não encontrado.'; end if;
  if r.status not in ('pesquisada', 'pendente', 'controvertida') then raise exception 'Parâmetro já %.', r.status; end if;
  select * into f from fis_trib_fontes where id = p_fonte;
  if f.id is null or (f.documento_id is null and not f.texto_oficial) then
    raise exception 'A validação exige fonte com documento anexado ou texto oficial conferido.';
  end if;
  if length(trim(coalesce(p_evidencia, ''))) < 5 then raise exception 'Descreva a evidência da validação.'; end if;
  if exists (select 1 from fis_trib_parametros o
              where o.id <> r.id and o.status = 'validada' and o.uf = r.uf and o.tipo = r.tipo
                and o.ncm_prefixo is not distinct from r.ncm_prefixo
                and o.vigencia_inicio <= coalesce(r.vigencia_fim, 'infinity') and r.vigencia_inicio <= coalesce(o.vigencia_fim, 'infinity')) then
    raise exception 'Já existe parâmetro validado com vigência sobreposta: revogue ou encerre a vigência dele antes.';
  end if;
  perform set_config('fis.trib_validando', 'sim', true);
  update fis_trib_parametros set status = 'validada', validado_por = auth.uid(), validado_em = now(), validacao_evidencia = trim(p_evidencia)
   where id = p_id;
  perform set_config('fis.trib_validando', '', true);
  insert into fis_trib_parametros_fontes (parametro_id, fonte_id, papel) values (p_id, p_fonte, 'validacao')
    on conflict (parametro_id, fonte_id) do nothing;
  perform fis_registrar_decisao('trib_parametro', p_id, null, 'validada', p_evidencia, jsonb_build_object('fonte', p_fonte));
end $$;

-- Grava um cálculo do motor. Provisório é decidido aqui pelo snapshot, não por quem chama.
create function fis_difal_calculo_registrar(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_prov boolean;
begin
  perform fis_exigir('lancar');
  if jsonb_typeof(p -> 'parametros' -> 'parametros') <> 'array' or jsonb_array_length(p -> 'parametros' -> 'parametros') = 0 then
    raise exception 'Cálculo sem snapshot de parâmetros.';
  end if;
  -- o snapshot só vale se cada parâmetro citado existir com a situação informada
  if exists (select 1 from jsonb_array_elements(p -> 'parametros' -> 'parametros') e
              where not exists (select 1 from fis_trib_parametros t where t.id = (e ->> 'id')::uuid and t.status::text = e ->> 'status')) then
    raise exception 'Snapshot não confere com os parâmetros cadastrados.';
  end if;
  v_prov := exists (select 1 from jsonb_array_elements(p -> 'parametros' -> 'parametros') e where e ->> 'status' <> 'validada');
  if v_prov and p ->> 'contexto' = 'nfe' then raise exception 'Cálculo de NF exige todos os parâmetros validados; use simulação.'; end if;
  insert into fis_difal_calculos (contexto, chave_nfe, entrada, parametros, resultado, provisorio, versao_motor)
  values (p ->> 'contexto', nullif(p ->> 'chave_nfe', ''), p -> 'entrada', p -> 'parametros', p -> 'resultado', v_prov, p ->> 'versao_motor')
  returning id into v_id;
  return v_id;
end $$;

-- 6) RLS E PRIVILÉGIOS ----------------------------------------------------------------------------------------------------
alter table fis_trib_ufs enable row level security;
alter table fis_trib_fontes enable row level security;
alter table fis_trib_parametros enable row level security;
alter table fis_trib_parametros_fontes enable row level security;
alter table fis_difal_calculos enable row level security;
create policy fis_trib_ufs_ler on fis_trib_ufs for select to authenticated using (fis_pode('ler'));
create policy fis_trib_fontes_ler on fis_trib_fontes for select to authenticated using (fis_pode('ler'));
create policy fis_trib_parametros_ler on fis_trib_parametros for select to authenticated using (fis_pode('ler'));
create policy fis_trib_parametros_fontes_ler on fis_trib_parametros_fontes for select to authenticated using (fis_pode('ler'));
create policy fis_difal_calculos_ler on fis_difal_calculos for select to authenticated using (fis_pode('ler'));

do $$
declare f text;
begin
  foreach f in array array['fis_trib_fonte_registrar(jsonb)', 'fis_trib_parametro_registrar(jsonb)',
    'fis_trib_parametro_status(uuid, fis_trib_status, text)', 'fis_trib_parametro_validar(uuid, uuid, text)',
    'fis_difal_calculo_registrar(jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
