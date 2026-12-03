-- =========================================================
-- Neo Admin — 0208 FISCAL: BASE TRIBUTÁRIA DO DIFAL (Fase 1 da Central de Inteligência Tributária)
-- Decisão D-1 (aprovada pelo Alan em 02/12/2026; docs/modulos/fiscal-difal.md): o Neo Admin é o dono dos parâmetros e do
-- motor; a Vigilância Fiscal só os consumirá validados, por API versionada (fase futura). Testes: tests/db/fis-difal-parametros.test.ts.
--
-- Cria: fis_trib_ufs (27 UFs, dado geográfico), fis_trib_fontes, fis_trib_parametros (+ vínculos com fontes) e
-- fis_difal_calculos (cálculo com snapshot). Nenhum dado tributário é carregado.
--
-- FRONTEIRA DE CONFIANÇA (revisão de segurança do PR #46):
--  - Escrita só pelas funções SECURITY DEFINER deste arquivo. INSERT/UPDATE/DELETE/TRUNCATE revogados de anon,
--    authenticated E service_role (service_role ignora RLS, então RLS não o contém).
--  - As regras estão nos GATILHOS, não só nas funções: mesmo quem tenha privilégio de escrita (dono das tabelas) não valida
--    sem ser o contador logado, sem fonte com documento e sem decisão registrada na mesma transação; não altera valor,
--    abrangência, vigência, origem nem evidência depois do cadastro; não grava cálculo que o banco não reproduza.
--  - Nenhuma variável de sessão libera nada (a antiga fis.trib_validando foi removida).
--  - Vigência sobreposta de validados é barrada por EXCLUSION CONSTRAINT (vale sob concorrência).
--  - O banco é a âncora do cálculo: seleciona os parâmetros pela operação, monta o snapshot com os registros reais,
--    recalcula (difal-1) e só grava se o resultado do motor TypeScript for idêntico. Snapshot enviado pelo cliente é ignorado.
--  - Documento só comprova depois de CONFERIDO no servidor: o SHA-256 dos bytes do bucket 'fiscal' é calculado por um
--    componente com acesso ao Storage (Edge Function fis-trib-documento-conferir) e gravado por fis_trib_documento_conferir (só service_role).
--    O sha256 declarado no registro do documento, sozinho, não vale. Sem conferência, nenhuma validação passa.
--  - Cálculo como NF-e está BLOQUEADO até a integração F2 (NF-e e XML autorizados vindos do Consistem): só simulação.
--  - Limites: superusuário e o dono das tabelas (postgres) podem alterar a estrutura e desligar gatilhos; RLS não os
--    contém. A proteção vale para a aplicação e para a API (anon, authenticated, service_role); o resto depende do
--    controle de acesso ao projeto Supabase e da revisão das migrations.
-- Reversão: docs/fase-1-preparacao/0208_reverter.sql (aborta se houver qualquer dado além das 27 UFs).
-- =========================================================

-- btree_gist: igualdade de texto dentro da exclusion constraint da vigência. Fica no schema "extensions" (padrão do
-- Supabase). Se já estiver instalada em OUTRO schema, a migration para: extensão compartilhada não é movida em silêncio.
-- [btree_gist:inicio]
do $$
declare v_schema text;
begin
  select n.nspname into v_schema from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'btree_gist';
  if v_schema is null then
    if not exists (select 1 from pg_namespace where nspname = 'extensions') then
      raise exception '0208: schema "extensions" não existe; crie-o (padrão do Supabase) antes de aplicar.';
    end if;
    create extension btree_gist with schema extensions;
  elsif v_schema <> 'extensions' then
    raise exception '0208: btree_gist já instalada no schema "%" (esperado "extensions"). Não movo extensão compartilhada: avalie quem a usa e mova com "alter extension btree_gist set schema extensions" antes de aplicar.', v_schema;
  end if;
end $$;
-- [btree_gist:fim]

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
create trigger trg_fis_trib_ufs_imutavel before update or delete on fis_trib_ufs for each row execute function fn_bloquear_alteracao();

-- 2) FONTES (imutáveis) ---------------------------------------------------------------------------------------------------
-- A natureza vem do TIPO, nunca de um indicador preenchido por quem cadastra:
--   normativa (lei, decreto, convênio, resolução, portaria) | administrativa (portal da SEFAZ) |
--   profissional (parecer, resposta do contador — NÃO é publicação oficial) | outro.
-- Para VALIDAR é obrigatório documento anexado (fis_documentos vigente, real, com hash): cópia da norma publicada, do
-- parecer ou da resposta. Fonte não muda depois de criada; corrige-se cadastrando outra.
create table fis_trib_fontes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('lei', 'decreto', 'convenio', 'resolucao', 'portaria', 'portal_sefaz', 'parecer', 'resposta_contador', 'outro')),
  natureza text generated always as (case
    when tipo in ('lei', 'decreto', 'convenio', 'resolucao', 'portaria') then 'normativa'
    when tipo = 'portal_sefaz' then 'administrativa'
    when tipo in ('parecer', 'resposta_contador') then 'profissional'
    else 'outro' end) stored,
  referencia text not null check (length(trim(referencia)) >= 5),
  url text,
  documento_id uuid references fis_documentos(id),
  consultada_em date not null default fis_hoje(),
  criado_por uuid not null references perfis(id),
  criado_em timestamptz not null default now()
);
create trigger trg_fis_trib_fontes_imutavel before update or delete on fis_trib_fontes for each row execute function fn_bloquear_alteracao();
create trigger trg_aud_fis_trib_fontes after insert on fis_trib_fontes for each row execute function fn_auditoria();

-- 2b) COMPROVAÇÃO DOS DOCUMENTOS ------------------------------------------------------------------------------------------
-- O banco não lê bytes do Storage, e o sha256 de fis_documentos é declarado por quem registra (qualquer analista pode chamar
-- fis_documento_registrar com um hash qualquer). A prova é a CONFERÊNCIA: o componente de servidor que lê o bucket baixa o
-- objeto, calcula o SHA-256 dos bytes e chama fis_trib_documento_conferir. Vale a ÚLTIMA conferência do documento, e só
-- sobre o MESMO objeto que está hoje no bucket: arquivo trocado ou apagado depois invalida a prova.
-- Identidade do objeto = id + version + updated_at. No Supabase Storage (storage-api) cada envio grava os bytes na chave
-- "<nome>/<version>" e a version é um UUID novo por envio; sobrescrever mantém o id (INSERT ... ON CONFLICT DO UPDATE),
-- troca a version e o gatilho update_objects_updated_at renova o updated_at. Recriar (apagar + enviar) troca o id.
-- Corrida download x registro: a Edge Function lê a identidade ANTES de baixar (fis_trib_documento_objeto) e a devolve na
-- conferência; se o objeto mudou nesse meio, a conferência é recusada. Mudança depois do registro aparece na pendência.
create table fis_trib_documentos_conferencias (
  ordem bigint generated always as identity primary key,
  documento_id uuid not null references fis_documentos(id),
  bucket text not null check (bucket = 'fiscal'),
  objeto_nome text not null,
  objeto_id uuid not null,
  objeto_versao text not null,
  objeto_atualizado_em timestamptz,
  sha256_calculado text not null check (sha256_calculado ~ '^[0-9a-f]{64}$'),
  sha256_registrado text not null,
  tamanho_bytes bigint not null check (tamanho_bytes > 0),
  resultado text not null check (resultado in ('confere', 'diverge')),
  conferido_em timestamptz not null default now(),
  check ((resultado = 'confere') = (sha256_calculado = sha256_registrado))
);
create index idx_fis_trib_doc_conf on fis_trib_documentos_conferencias (documento_id, ordem desc);
create trigger trg_fis_trib_doc_conf_imutavel before update or delete on fis_trib_documentos_conferencias
  for each row execute function fn_bloquear_alteracao();

-- Objeto ATUAL do caminho no bucket "fiscal". Mais de uma linha só existe com versionamento do bucket ligado: não suportado.
create function fis_trib_objeto_atual(p_caminho text, out quantidade int, out objeto_id uuid, out versao text,
                                      out atualizado_em timestamptz, out tamanho bigint)
language sql stable security definer set search_path = public as $$
  select count(*)::int, (array_agg(o.id))[1], (array_agg(o.version))[1], (array_agg(o.updated_at))[1],
         (array_agg((o.metadata ->> 'size')::bigint))[1]
    from storage.objects o where o.bucket_id = 'fiscal' and o.name = p_caminho
$$;

-- Passo 1 da Edge Function (service_role): caminho e identidade do objeto ANTES do download.
create function fis_trib_documento_objeto(p_documento uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d fis_documentos; o record;
begin
  select * into d from fis_documentos where id = p_documento;
  if d.id is null then raise exception 'Documento não encontrado.'; end if;
  if d.ficticio or d.arquivo_path is null then raise exception 'Documento fictício ou sem arquivo não é conferido.'; end if;
  if d.sha256 is null then raise exception 'Documento sem SHA-256 registrado: nada a conferir.'; end if;
  o := fis_trib_objeto_atual(d.arquivo_path);
  if o.quantidade = 0 then raise exception 'Arquivo do documento não existe no bucket fiscal.'; end if;
  if o.quantidade > 1 then raise exception 'Mais de uma versão do arquivo no bucket fiscal (versionamento do bucket não é suportado).'; end if;
  if o.versao is null then raise exception 'Objeto sem versão no Storage: envie o arquivo de novo.'; end if;
  return jsonb_build_object('caminho', d.arquivo_path, 'objeto_id', o.objeto_id, 'versao', o.versao, 'atualizado_em', o.atualizado_em);
end $$;

-- Passo 3 (service_role), depois de baixar e calcular o SHA-256 no servidor. Recebe a identidade lida no passo 1: se o objeto
-- foi substituído, apagado ou recriado entre a leitura e aqui, recusa sem gravar. Divergência de hash também fica registrada.
-- Sem bloqueio de linha: uma troca que entre depois desta leitura deixa a conferência gravada com a identidade antiga, e a
-- pendência (que compara com o objeto atual) já a trata como inválida.
create function fis_trib_documento_conferir(p_documento uuid, p_sha256 text, p_tamanho bigint,
                                            p_objeto_id uuid, p_objeto_versao text, p_objeto_atualizado_em timestamptz) returns text
language plpgsql security definer set search_path = public as $$
declare d fis_documentos; o record; v_res text;
begin
  select * into d from fis_documentos where id = p_documento;
  if d.id is null then raise exception 'Documento não encontrado.'; end if;
  if d.ficticio or d.arquivo_path is null then raise exception 'Documento fictício ou sem arquivo não é conferido.'; end if;
  if d.sha256 is null then raise exception 'Documento sem SHA-256 registrado: nada a conferir.'; end if;
  if coalesce(p_sha256, '') !~ '^[0-9a-f]{64}$' then raise exception 'SHA-256 calculado malformado.'; end if;
  if coalesce(p_tamanho, 0) <= 0 then raise exception 'Tamanho do arquivo inválido.'; end if;
  if p_objeto_id is null or p_objeto_versao is null then raise exception 'Identidade do objeto lida antes do download é obrigatória.'; end if;
  o := fis_trib_objeto_atual(d.arquivo_path);
  if o.quantidade = 0 then raise exception 'Arquivo do documento não existe no bucket fiscal.'; end if;
  if o.quantidade > 1 then raise exception 'Mais de uma versão do arquivo no bucket fiscal (versionamento do bucket não é suportado).'; end if;
  if o.objeto_id <> p_objeto_id or o.versao is distinct from p_objeto_versao or o.atualizado_em is distinct from p_objeto_atualizado_em then
    raise exception 'O arquivo mudou no bucket durante a conferência (substituído, apagado ou recriado): nada foi registrado. Confira de novo.';
  end if;
  if o.tamanho is not null and o.tamanho <> p_tamanho then
    raise exception 'Bytes baixados (%) diferem do tamanho do objeto no Storage (%): nada foi registrado.', p_tamanho, o.tamanho;
  end if;
  v_res := case when p_sha256 = d.sha256 then 'confere' else 'diverge' end;
  insert into fis_trib_documentos_conferencias (documento_id, bucket, objeto_nome, objeto_id, objeto_versao, objeto_atualizado_em,
                                                sha256_calculado, sha256_registrado, tamanho_bytes, resultado)
  values (d.id, 'fiscal', d.arquivo_path, o.objeto_id, o.versao, o.atualizado_em, p_sha256, d.sha256, p_tamanho, v_res);
  return v_res;
end $$;

-- Motivo pelo qual o documento NÃO comprova hoje (nulo = comprova). Usada na validação e para reconferir depois.
create function fis_trib_documento_pendencia(p_documento uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare d fis_documentos; c fis_trib_documentos_conferencias; o record;
begin
  select * into d from fis_documentos where id = p_documento;
  if d.id is null then return 'Documento não encontrado.'; end if;
  perform fis_exigir('ler', d.empresa_id);
  if d.ficticio then return 'Documento fictício não comprova.'; end if;
  if d.situacao <> 'vigente' then return format('Documento %s.', d.situacao); end if;
  if d.arquivo_path is null then return 'Documento sem arquivo.'; end if;
  if d.sha256 is null then return 'Documento sem SHA-256 registrado.'; end if;
  o := fis_trib_objeto_atual(d.arquivo_path);
  if o.quantidade = 0 then return 'Arquivo ausente do bucket fiscal.'; end if;
  if o.quantidade > 1 then return 'Mais de uma versão do arquivo no bucket fiscal (versionamento não suportado).'; end if;
  select * into c from fis_trib_documentos_conferencias where documento_id = d.id order by ordem desc limit 1;
  if c.ordem is null then return 'Bytes do arquivo ainda não conferidos no servidor.'; end if;
  if c.resultado <> 'confere' then return 'SHA-256 dos bytes não confere com o registrado.'; end if;
  if c.objeto_id <> o.objeto_id or c.objeto_versao is distinct from o.versao or c.objeto_atualizado_em is distinct from o.atualizado_em
     or c.objeto_nome <> d.arquivo_path then
    return 'Arquivo mudou no bucket depois da conferência.';
  end if;
  return null;
end $$;

-- Documento que comprovou uma validação não é substituído nem arquivado (é a prova). Apagar já é proibido (0201).
create function fis_trib_documento_em_uso() returns trigger language plpgsql set search_path = public as $$
begin
  if new.situacao is distinct from old.situacao and exists (
       select 1 from fis_trib_fontes f join fis_trib_parametros_fontes v on v.fonte_id = f.id and v.papel = 'validacao'
        where f.documento_id = old.id) then
    raise exception 'Documento usado na validação de parâmetro tributário não é substituído nem arquivado: é a prova da validação.';
  end if;
  return new;
end $$;
create trigger trg_fis_documentos_trib_em_uso before update of situacao on fis_documentos
  for each row execute function fis_trib_documento_em_uso();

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
  vigencia_fim date,                                                 -- inclusiva; nula = em aberto
  status fis_trib_status not null default 'pesquisada',
  observacao text,
  substitui_id uuid references fis_trib_parametros(id),
  cadastrado_por uuid not null references perfis(id),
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
  check (status <> 'validada' or (validado_por is not null and validado_em is not null and length(trim(validacao_evidencia)) >= 5)),
  -- Dois validados da mesma UF/tipo/NCM nunca se sobrepõem no tempo, nem com transações concorrentes.
  constraint fis_trib_parametros_sem_sobreposicao exclude using gist (
    uf with =, tipo with =, (coalesce(ncm_prefixo, '*')) with =, (daterange(vigencia_inicio, vigencia_fim, '[]')) with &&
  ) where (status = 'validada')
);
comment on table fis_trib_parametros is 'Parâmetros de DIFAL por UF. Só "validada" (pelo contador) entra em cálculo de NF; o resto só em simulação.';
create index idx_fis_trib_parametros_busca on fis_trib_parametros (uf, tipo, vigencia_inicio) where status <> 'revogada';
create trigger trg_fis_trib_parametros_sem_delete before delete on fis_trib_parametros for each row execute function fn_bloquear_delete();
create trigger trg_aud_fis_trib_parametros after insert or update on fis_trib_parametros for each row execute function fn_auditoria();

create table fis_trib_parametros_fontes (
  parametro_id uuid not null references fis_trib_parametros(id),
  fonte_id uuid not null references fis_trib_fontes(id),
  papel text not null default 'pesquisa' check (papel in ('pesquisa', 'validacao')),
  vinculado_por uuid not null references perfis(id),
  vinculado_em timestamptz not null default now(),
  primary key (parametro_id, fonte_id, papel)
);
create trigger trg_fis_trib_parametros_fontes_imutavel before update or delete on fis_trib_parametros_fontes
  for each row execute function fn_bloquear_alteracao();

-- Decisão registrada NESTA transação, por ESTE usuário, com justificativa: prova de que a mudança passou pelo fluxo do módulo.
create function fis_trib_decisao_nesta_transacao(p_id uuid, p_decisao text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from fis_decisoes d where d.alvo = 'trib_parametro' and d.alvo_id = p_id and d.decisao = p_decisao
                   and d.em = now() and d.usuario_id = auth.uid() and length(trim(coalesce(d.justificativa, ''))) >= 5)
$$;

create function fis_trib_parametros_regras() returns trigger language plpgsql set search_path = public as $$
declare
  -- colunas do ciclo de vida; TODO o resto (valor, abrangência, vigência, origem, autoria do cadastro) é imutável
  v_mutaveis text[] := array['status', 'alterado_por', 'alterado_em', 'validado_por', 'validado_em', 'validacao_evidencia'];
begin
  if auth.uid() is null then raise exception 'Parâmetros tributários só mudam por usuário identificado, pelas funções do módulo.'; end if;

  if tg_op = 'INSERT' then
    if new.status not in ('pesquisada', 'pendente', 'controvertida') then raise exception 'Parâmetro novo nasce pesquisada, pendente ou controvertida.'; end if;
    if new.cadastrado_por is distinct from auth.uid() or new.alterado_por is not null or new.validado_por is not null
       or new.validado_em is not null or new.validacao_evidencia is not null then
      raise exception 'Autoria do cadastro inválida.';
    end if;
    if not fis_pode('lancar') then raise exception 'Somente analista fiscal, revisor, contador ou administrador cadastra parâmetros.'; end if;
    return new;
  end if;

  if old.status = 'revogada' then raise exception 'Parâmetro revogado não muda.'; end if;
  if (to_jsonb(new) - v_mutaveis) is distinct from (to_jsonb(old) - v_mutaveis) then
    raise exception 'Valor, abrangência, vigência e origem do parâmetro não mudam: revogue e cadastre outro.';
  end if;
  if new.status = old.status then raise exception 'Nada a mudar: só a situação do parâmetro muda.'; end if;
  if new.alterado_por is distinct from auth.uid() or new.alterado_em is distinct from now() then raise exception 'Autoria da alteração inválida.'; end if;
  if not fis_trib_decisao_nesta_transacao(new.id, case when new.status = 'validada' then 'validada' else 'status:' || new.status end) then
    raise exception 'Mudança de situação só pelas funções do módulo, com justificativa registrada.';
  end if;

  if new.status = 'validada' then
    if fis_papel_atual() is distinct from 'contador' then raise exception 'Somente o contador valida parâmetros tributários.'; end if;
    if new.validado_por is distinct from auth.uid() or new.validado_em is distinct from now() or length(trim(coalesce(new.validacao_evidencia, ''))) < 5 then
      raise exception 'Validação sem autoria ou evidência.';
    end if;
    if not exists (select 1 from fis_trib_parametros_fontes v join fis_trib_fontes f on f.id = v.fonte_id
                    where v.parametro_id = new.id and v.papel = 'validacao' and v.vinculado_por = auth.uid()
                      and f.documento_id is not null and fis_trib_documento_pendencia(f.documento_id) is null) then
      raise exception 'A validação exige fonte com documento comprovado (arquivo no bucket fiscal com SHA-256 conferido).';
    end if;
  else
    -- quem validou, quando e com que evidência ficam como estavam (nulos se nunca validado; preservados na revogação)
    if (new.validado_por, new.validado_em, new.validacao_evidencia) is distinct from (old.validado_por, old.validado_em, old.validacao_evidencia) then
      raise exception 'A validação registrada não muda; validar só pela função de validação.';
    end if;
    if old.status = 'validada' then
      if new.status <> 'revogada' then raise exception 'Parâmetro validado só pode ser revogado.'; end if;
      if not fis_pode('validar') then raise exception 'Somente revisor, contador ou administrador revoga parâmetro validado.'; end if;
    elsif not fis_pode('lancar') then
      raise exception 'Sem permissão para mudar a situação.';
    end if;
  end if;
  return new;
end $$;
create trigger trg_fis_trib_parametros_regras before insert or update on fis_trib_parametros
  for each row execute function fis_trib_parametros_regras();

-- Todo parâmetro tem pelo menos uma fonte, conferido no fim da transação (o vínculo é gravado depois da linha).
create function fis_trib_parametro_tem_fonte() returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from fis_trib_parametros_fontes where parametro_id = new.id) then
    raise exception 'Parâmetro sem fonte: nenhum parâmetro entra sem origem.';
  end if;
  return null;
end $$;
create constraint trigger trg_fis_trib_parametros_tem_fonte after insert on fis_trib_parametros
  deferrable initially deferred for each row execute function fis_trib_parametro_tem_fonte();

-- 4) MOTOR NO BANCO (versão difal-1, espelho exato de lib/modulos/fiscal/difal/motor.ts) ----------------------------------
-- Frações de inteiros; arredondamento meio para cima só no fim, com div() (quociente inteiro exato, sem erro de divisão).
create function fis_difal_calcular(p_valor bigint, p_inter numeric, p_interna numeric, p_fcp numeric, p_metodo text, p_fcp_no_divisor boolean)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  d constant numeric := 1000000;
  ki numeric := p_inter * 10000; kn numeric := p_interna * 10000; kf numeric := p_fcp * 10000; v numeric := p_valor;
  dv numeric;
  bo_n numeric; bo_d numeric; or_n numeric; or_d numeric; bd_n numeric; bd_d numeric; df_n numeric; df_d numeric; fc_n numeric; fc_d numeric;
  r_difal bigint; r_fcp bigint;
begin
  if p_valor is null or p_valor <= 0 then raise exception 'Valor da operação inválido.'; end if;
  if ki is null or kn is null or kf is null or p_metodo is null then raise exception 'Parâmetro sem valor.'; end if;
  if ki <> trunc(ki) or kn <> trunc(kn) or kf <> trunc(kf) then raise exception 'Percentual com mais de 4 casas decimais.'; end if;
  if ki < 0 or kn < 0 or kf < 0 or ki >= d or kn >= d or kf >= d then raise exception 'Percentual fora de 0 a 100.'; end if;
  if kn < ki then raise exception 'Alíquota interna menor que a interestadual: confira o parâmetro.'; end if;
  if p_metodo <> 'M3' and p_fcp_no_divisor is not null then raise exception 'FCP no divisor só existe no método M3.'; end if;
  if p_metodo = 'M1' then
    bo_n := v; bo_d := 1; or_n := v * ki; or_d := d; bd_n := v; bd_d := 1; df_n := v * (kn - ki); df_d := d;
  elsif p_metodo = 'M2' then
    bo_n := v * (d - ki); bo_d := d - kn; or_n := bo_n * ki; or_d := bo_d * d; bd_n := bo_n; bd_d := bo_d;
    df_n := bo_n * (kn - ki); df_d := bo_d * d;
  elsif p_metodo = 'M3' then
    if p_fcp_no_divisor is null then raise exception 'M3 exige o parâmetro FCP no divisor.'; end if;
    dv := d - kn - case when p_fcp_no_divisor then kf else 0 end;
    if dv <= 0 then raise exception 'Divisor da base dupla não positivo.'; end if;
    bo_n := v; bo_d := 1; or_n := v * ki; or_d := d; bd_n := v * (d - ki); bd_d := dv;
    df_n := bd_n * kn - v * ki * dv; df_d := dv * d;
  else
    raise exception 'Método desconhecido: %', p_metodo;
  end if;
  fc_n := bd_n * kf; fc_d := bd_d * d;
  if df_n < 0 then raise exception 'DIFAL negativo: parâmetros incoerentes.'; end if;
  r_difal := div(2 * df_n + df_d, 2 * df_d); r_fcp := div(2 * fc_n + fc_d, 2 * fc_d);
  return jsonb_build_object(
    'metodo', p_metodo,
    'baseOrigemCentavos', div(2 * bo_n + bo_d, 2 * bo_d)::bigint,
    'icmsOrigemCentavos', div(2 * or_n + or_d, 2 * or_d)::bigint,
    'icmsOrigemRecalculado', p_metodo = 'M2',
    'baseDestinoCentavos', div(2 * bd_n + bd_d, 2 * bd_d)::bigint,
    'difalCentavos', r_difal, 'fcpCentavos', r_fcp, 'totalDestinoCentavos', r_difal + r_fcp,
    'versaoMotor', 'difal-1');
end $$;

-- Parâmetro vigente: UF, tipo, data, NCM mais específico; empate = ambíguo; nada vigente = ausente. Nunca preenche lacuna.
create function fis_trib_vigente(p_uf text, p_tipo text, p_ncm text, p_data date, p_so_validados boolean) returns fis_trib_parametros
language plpgsql stable set search_path = public as $$
declare r fis_trib_parametros; v_n int; v_id uuid;
begin
  with c as (
    select id, length(coalesce(ncm_prefixo, '')) as l from fis_trib_parametros
     where uf = p_uf and tipo = p_tipo and status <> 'revogada' and (not p_so_validados or status = 'validada')
       and vigencia_inicio <= p_data and (vigencia_fim is null or p_data <= vigencia_fim)
       and (ncm_prefixo is null or p_ncm like ncm_prefixo || '%')),
  t as (select id from c where l = (select max(l) from c))
  select (select count(*) from t), (select min(id::text)::uuid from t) into v_n, v_id;
  if v_n = 0 then
    raise exception '%: sem parâmetro %vigente para % em %.', p_tipo, case when p_so_validados then 'validado ' else '' end, p_uf, to_char(p_data, 'DD/MM/YYYY');
  end if;
  if v_n > 1 then raise exception '%: mais de um parâmetro vigente igualmente específico para % (ambíguo).', p_tipo, p_uf; end if;
  select * into r from fis_trib_parametros where id = v_id;
  return r;
end $$;

create function fis_trib_parametro_json(r fis_trib_parametros) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', r.id, 'tipo', r.tipo, 'ncmPrefixo', r.ncm_prefixo, 'percentual', r.percentual, 'metodo', r.metodo,
    'booleano', r.booleano, 'vigenciaInicio', r.vigencia_inicio, 'vigenciaFim', r.vigencia_fim, 'status', r.status)
$$;

-- Monta o cálculo a partir da OPERAÇÃO: entrada normalizada, snapshot com os registros reais, resultado e "provisório".
-- Simulação aceita parâmetros não validados (provisório); NF usa só validados e nunca M2 (recalcularia o ICMS próprio).
create function fis_difal_montar(p_contexto text, p_entrada jsonb) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_uf text := upper(p_entrada ->> 'uf');
  v_ncm text := p_entrada ->> 'ncm';
  v_data date; v_valor bigint; v_inter numeric; v_emitida boolean;
  v_nfe boolean := p_contexto = 'nfe';
  a fis_trib_parametros; f fis_trib_parametros; m fis_trib_parametros; x fis_trib_parametros;
  v_params jsonb; v_todos boolean;
begin
  if p_contexto is null or p_contexto not in ('simulacao', 'nfe') then raise exception 'Contexto inválido.'; end if;
  if jsonb_typeof(p_entrada) is distinct from 'object' then raise exception 'Operação ausente.'; end if;
  if not exists (select 1 from fis_trib_ufs where uf = v_uf) then raise exception 'UF inválida.'; end if;
  if v_ncm is null or v_ncm !~ '^[0-9]{8}$' then raise exception 'NCM deve ter 8 dígitos.'; end if;
  if coalesce(p_entrada ->> 'valorCentavos', '') !~ '^[0-9]{1,15}$' then raise exception 'valorCentavos deve ser inteiro positivo.'; end if;
  begin
    v_data := (p_entrada ->> 'data')::date;
    v_valor := (p_entrada ->> 'valorCentavos')::bigint;
    v_inter := (p_entrada ->> 'aliquotaInterestadual')::numeric;
    v_emitida := coalesce((p_entrada ->> 'nfJaEmitida')::boolean, false);
  exception when others then raise exception 'Operação com campo inválido.';
  end;
  if v_data is null or v_inter is null then raise exception 'Operação incompleta: data e aliquotaInterestadual.'; end if;
  if v_nfe then v_emitida := true; end if;

  a := fis_trib_vigente(v_uf, 'aliquota_interna', v_ncm, v_data, v_nfe);
  f := fis_trib_vigente(v_uf, 'fcp', v_ncm, v_data, v_nfe);
  m := fis_trib_vigente(v_uf, 'metodo_calculo', v_ncm, v_data, v_nfe);
  if m.metodo = 'M2' and v_emitida then
    raise exception 'M2 (única por dentro) recalcula o ICMS próprio da NF: não pode ser aplicado sobre NF já emitida.';
  end if;
  v_params := jsonb_build_array(fis_trib_parametro_json(a), fis_trib_parametro_json(f), fis_trib_parametro_json(m));
  if m.metodo = 'M3' then
    x := fis_trib_vigente(v_uf, 'fcp_no_divisor', v_ncm, v_data, v_nfe);   -- obrigatório no M3: nunca supõe false
    v_params := v_params || jsonb_build_array(fis_trib_parametro_json(x));
  end if;
  v_todos := not exists (select 1 from jsonb_array_elements(v_params) e where e ->> 'status' <> 'validada');
  return jsonb_build_object(
    'entrada', jsonb_build_object('uf', v_uf, 'ncm', v_ncm, 'data', v_data, 'valorCentavos', v_valor,
                                  'aliquotaInterestadual', v_inter, 'nfJaEmitida', v_emitida),
    'parametros', jsonb_build_object('uf', v_uf, 'ncm', v_ncm, 'data', v_data, 'parametros', v_params, 'todosValidados', v_todos),
    'resultado', fis_difal_calcular(v_valor, v_inter, a.percentual, f.percentual, m.metodo, case when m.metodo = 'M3' then x.booleano end),
    'provisorio', not v_todos);
end $$;

-- 5) CÁLCULOS (imutáveis, com hash) ----------------------------------------------------------------------------------------
create table fis_difal_calculos (
  id uuid primary key default gen_random_uuid(),
  contexto text not null check (contexto in ('simulacao', 'nfe')),
  chave_nfe text check (chave_nfe ~ '^[0-9]{44}$'),
  entrada jsonb not null,
  parametros jsonb not null,            -- snapshot montado pelo banco (fis_difal_montar)
  resultado jsonb not null,
  provisorio boolean not null,
  versao_motor text not null check (versao_motor in ('difal-1')),
  integridade_sha256 text not null check (integridade_sha256 ~ '^[0-9a-f]{64}$'),
  calculado_por uuid not null references perfis(id),
  calculado_em timestamptz not null default now(),
  check ((contexto = 'nfe') = (chave_nfe is not null)),
  check (contexto = 'simulacao' or not provisorio),
  -- NF-e só com a integração F2 (docs/modulos/fiscal-difal.md, "Contrato da F2"): até lá, nenhum cálculo é gravado como NF-e
  constraint fis_difal_calculos_so_simulacao check (contexto = 'simulacao')
);
create trigger trg_fis_difal_calculos_imutavel before update or delete on fis_difal_calculos for each row execute function fn_bloquear_alteracao();

-- Hash independe do fuso da sessão (instante em UTC com microssegundos).
create function fis_difal_hash(c fis_difal_calculos) returns text language sql immutable as $$
  select encode(sha256(convert_to(jsonb_build_object('contexto', c.contexto, 'chave_nfe', c.chave_nfe, 'entrada', c.entrada,
    'parametros', c.parametros, 'resultado', c.resultado, 'provisorio', c.provisorio, 'versao_motor', c.versao_motor,
    'calculado_por', c.calculado_por, 'calculado_em', to_char(c.calculado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'))::text, 'UTF8')), 'hex')
$$;

-- Nenhum cálculo entra se o banco não reproduzir exatamente entrada, snapshot, resultado e "provisório" a partir da operação.
create function fis_difal_calculos_conferir() returns trigger language plpgsql set search_path = public as $$
declare m jsonb;
begin
  if new.contexto = 'nfe' then raise exception 'Cálculo como NF-e bloqueado até a integração F2 com o Consistem: use simulação.'; end if;
  if auth.uid() is null or new.calculado_por is distinct from auth.uid() or new.calculado_em is distinct from now() then
    raise exception 'Cálculo só por usuário identificado, pela função do módulo.';
  end if;
  m := fis_difal_montar(new.contexto, new.entrada);
  if new.entrada is distinct from m -> 'entrada' or new.parametros is distinct from m -> 'parametros'
     or new.resultado is distinct from m -> 'resultado' or new.provisorio is distinct from (m ->> 'provisorio')::boolean then
    raise exception 'Cálculo não confere com os parâmetros cadastrados.';
  end if;
  if new.integridade_sha256 is distinct from fis_difal_hash(new) then raise exception 'Hash de integridade não confere.'; end if;
  return new;
end $$;
create trigger trg_fis_difal_calculos_conferir before insert on fis_difal_calculos for each row execute function fis_difal_calculos_conferir();

-- 6) FUNÇÕES DO MÓDULO -----------------------------------------------------------------------------------------------------
create function fis_trib_fonte_registrar(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_doc uuid := nullif(p ->> 'documento_id', '')::uuid; d fis_documentos;
begin
  perform fis_exigir('lancar');
  if p ? 'texto_oficial' then raise exception 'A natureza da fonte vem do tipo; anexe a cópia oficial como documento.'; end if;
  if v_doc is not null then
    select * into d from fis_documentos where id = v_doc;
    if d.id is null or d.situacao <> 'vigente' or d.ficticio or d.arquivo_path is null then raise exception 'Documento da fonte inválido.'; end if;
    perform fis_exigir('ler', d.empresa_id);
  end if;
  insert into fis_trib_fontes (tipo, referencia, url, documento_id, consultada_em, criado_por)
  values (p ->> 'tipo', trim(p ->> 'referencia'), nullif(trim(p ->> 'url'), ''), v_doc,
          coalesce(nullif(p ->> 'consultada_em', '')::date, fis_hoje()), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function fis_trib_parametro_registrar(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_fontes uuid[] := array(select distinct jsonb_array_elements_text(coalesce(p -> 'fontes', '[]'::jsonb))::uuid);
begin
  perform fis_exigir('lancar');
  if cardinality(v_fontes) = 0 then raise exception 'Informe pelo menos uma fonte: nenhum parâmetro entra sem origem.'; end if;
  if exists (select 1 from unnest(v_fontes) f where not exists (select 1 from fis_trib_fontes where id = f)) then
    raise exception 'Fonte não encontrada.';
  end if;
  insert into fis_trib_parametros (uf, tipo, ncm_prefixo, percentual, metodo, booleano, vigencia_inicio, vigencia_fim, status, observacao, substitui_id, cadastrado_por)
  values (upper(p ->> 'uf'), p ->> 'tipo', nullif(p ->> 'ncm_prefixo', ''), (p ->> 'percentual')::numeric, nullif(p ->> 'metodo', ''),
          (p ->> 'booleano')::boolean, (p ->> 'vigencia_inicio')::date, nullif(p ->> 'vigencia_fim', '')::date,
          coalesce(nullif(p ->> 'status', ''), 'pesquisada')::fis_trib_status, nullif(trim(p ->> 'observacao'), ''),
          nullif(p ->> 'substitui_id', '')::uuid, auth.uid())
  returning id into v_id;
  insert into fis_trib_parametros_fontes (parametro_id, fonte_id, papel, vinculado_por) select v_id, unnest(v_fontes), 'pesquisa', auth.uid();
  perform fis_registrar_decisao('trib_parametro', v_id, null, 'cadastrado', coalesce(nullif(trim(p ->> 'observacao'), ''), 'Cadastro do parâmetro'), p);
  return v_id;
end $$;

-- Situação sem validar: pesquisada ↔ pendente ↔ controvertida; revogar (validado exige revisor, contador ou administrador).
create function fis_trib_parametro_status(p_id uuid, p_status fis_trib_status, p_justificativa text) returns void
language plpgsql security definer set search_path = public as $$
declare r fis_trib_parametros;
begin
  select * into r from fis_trib_parametros where id = p_id for update;
  if r.id is null then raise exception 'Parâmetro não encontrado.'; end if;
  if p_status = 'validada' then raise exception 'Use fis_trib_parametro_validar.'; end if;
  if length(trim(coalesce(p_justificativa, ''))) < 5 then raise exception 'Justifique a mudança.'; end if;
  perform fis_exigir(case when r.status = 'validada' then 'validar' else 'lancar' end);
  perform fis_registrar_decisao('trib_parametro', p_id, null, 'status:' || p_status, p_justificativa, jsonb_build_object('de', r.status));
  update fis_trib_parametros set status = p_status, alterado_por = auth.uid(), alterado_em = now() where id = p_id;
end $$;

-- Validação humana do contador: papel "contador" + evidência + fonte com documento anexado. A fonte usada fica registrada.
create function fis_trib_parametro_validar(p_id uuid, p_fonte uuid, p_evidencia text) returns void
language plpgsql security definer set search_path = public as $$
declare r fis_trib_parametros; f fis_trib_fontes; d fis_documentos; c fis_trib_documentos_conferencias; v_pend text;
begin
  if auth.uid() is null or fis_papel_atual() is distinct from 'contador' then raise exception 'Somente o contador valida parâmetros tributários.'; end if;
  select * into r from fis_trib_parametros where id = p_id for update;
  if r.id is null then raise exception 'Parâmetro não encontrado.'; end if;
  if r.status not in ('pesquisada', 'pendente', 'controvertida') then raise exception 'Parâmetro já %.', r.status; end if;
  select * into f from fis_trib_fontes where id = p_fonte;
  select * into d from fis_documentos where id = f.documento_id;
  if f.id is null or d.id is null or d.situacao <> 'vigente' or d.ficticio or d.arquivo_path is null then
    raise exception 'A validação exige fonte com documento anexado (cópia da norma publicada, parecer ou resposta).';
  end if;
  v_pend := fis_trib_documento_pendencia(d.id);
  if v_pend is not null then raise exception 'A validação exige documento comprovado: %', v_pend; end if;
  select * into c from fis_trib_documentos_conferencias where documento_id = d.id order by ordem desc limit 1;
  if length(trim(coalesce(p_evidencia, ''))) < 5 then raise exception 'Descreva a evidência da validação.'; end if;
  insert into fis_trib_parametros_fontes (parametro_id, fonte_id, papel, vinculado_por) values (p_id, p_fonte, 'validacao', auth.uid());
  perform fis_registrar_decisao('trib_parametro', p_id, null, 'validada', p_evidencia,
    jsonb_build_object('fonte', f.id, 'tipo', f.tipo, 'natureza', f.natureza, 'referencia', f.referencia, 'documento', d.id, 'sha256', d.sha256,
                       'bucket', c.bucket, 'caminho', c.objeto_nome, 'objeto', c.objeto_id, 'versao', c.objeto_versao, 'conferencia', c.ordem, 'conferido_em', c.conferido_em));
  begin
    update fis_trib_parametros set status = 'validada', validado_por = auth.uid(), validado_em = now(),
           validacao_evidencia = trim(p_evidencia), alterado_por = auth.uid(), alterado_em = now()
     where id = p_id;
  exception when exclusion_violation then
    raise exception 'Já existe parâmetro validado com vigência sobreposta (mesma UF, tipo e NCM): revogue-o antes.';
  end;
end $$;

-- Grava um cálculo: o banco monta snapshot e resultado pela operação; o resultado do motor TS tem de ser idêntico.
create function fis_difal_calculo_registrar(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_m jsonb; v_c fis_difal_calculos;
begin
  perform fis_exigir('lancar');
  if p ->> 'contexto' = 'nfe' then raise exception 'Cálculo como NF-e bloqueado até a integração F2 com o Consistem: use simulação.'; end if;
  if coalesce(p ->> 'versao_motor', '') <> 'difal-1' then raise exception 'Versão do motor não suportada: %.', p ->> 'versao_motor'; end if;
  v_m := fis_difal_montar(p ->> 'contexto', p -> 'entrada');
  if (p -> 'resultado') is distinct from (v_m -> 'resultado') then
    raise exception 'Resultado informado não confere com o cálculo do banco.';
  end if;
  v_c.id := gen_random_uuid(); v_c.contexto := p ->> 'contexto'; v_c.chave_nfe := nullif(p ->> 'chave_nfe', '');
  v_c.entrada := v_m -> 'entrada'; v_c.parametros := v_m -> 'parametros'; v_c.resultado := v_m -> 'resultado';
  v_c.provisorio := (v_m ->> 'provisorio')::boolean; v_c.versao_motor := 'difal-1';
  v_c.calculado_por := auth.uid(); v_c.calculado_em := now();
  v_c.integridade_sha256 := fis_difal_hash(v_c);
  insert into fis_difal_calculos select v_c.*;
  return v_c.id;
end $$;

-- Conferência posterior: o hash ainda bate e o resultado é reproduzível a partir do snapshot gravado.
create function fis_difal_calculo_integro(p_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare c fis_difal_calculos; v jsonb; p jsonb;
begin
  perform fis_exigir('ler');
  select * into c from fis_difal_calculos where id = p_id;
  if c.id is null then raise exception 'Cálculo não encontrado.'; end if;
  select jsonb_object_agg(e ->> 'tipo', e) into p from jsonb_array_elements(c.parametros -> 'parametros') e;
  v := fis_difal_calcular((c.entrada ->> 'valorCentavos')::bigint, (c.entrada ->> 'aliquotaInterestadual')::numeric,
         (p -> 'aliquota_interna' ->> 'percentual')::numeric, (p -> 'fcp' ->> 'percentual')::numeric, p -> 'metodo_calculo' ->> 'metodo',
         (p -> 'fcp_no_divisor' ->> 'booleano')::boolean);
  return c.integridade_sha256 = fis_difal_hash(c) and v = c.resultado;
end $$;

-- 7) RLS E PRIVILÉGIOS ----------------------------------------------------------------------------------------------------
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
alter table fis_trib_documentos_conferencias enable row level security;
create policy fis_trib_doc_conf_ler on fis_trib_documentos_conferencias for select to authenticated
  using (exists (select 1 from fis_documentos d where d.id = documento_id));

-- Tabelas: só leitura para quem não é dono (inclusive service_role, que ignora RLS). Escrita só pelas funções abaixo.
revoke all on fis_trib_ufs, fis_trib_fontes, fis_trib_parametros, fis_trib_parametros_fontes, fis_difal_calculos,
  fis_trib_documentos_conferencias from public, anon, authenticated, service_role;
grant select on fis_trib_ufs, fis_trib_fontes, fis_trib_parametros, fis_trib_parametros_fontes, fis_difal_calculos,
  fis_trib_documentos_conferencias to authenticated, service_role;

do $$
declare f text;
begin
  -- internas (gatilhos e auxiliares): ninguém de fora executa
  foreach f in array array['fis_trib_decisao_nesta_transacao(uuid, text)', 'fis_trib_parametros_regras()', 'fis_trib_parametro_tem_fonte()',
    'fis_difal_calcular(bigint, numeric, numeric, numeric, text, boolean)', 'fis_trib_vigente(text, text, text, date, boolean)',
    'fis_trib_parametro_json(fis_trib_parametros)', 'fis_difal_montar(text, jsonb)', 'fis_difal_hash(fis_difal_calculos)',
    'fis_difal_calculos_conferir()', 'fis_trib_documento_em_uso()', 'fis_trib_objeto_atual(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  -- do módulo: só usuário logado (o papel é conferido dentro); service_role não precisa de nenhuma
  foreach f in array array['fis_trib_fonte_registrar(jsonb)', 'fis_trib_parametro_registrar(jsonb)',
    'fis_trib_parametro_status(uuid, fis_trib_status, text)', 'fis_trib_parametro_validar(uuid, uuid, text)',
    'fis_difal_calculo_registrar(jsonb)', 'fis_difal_calculo_integro(uuid)', 'fis_trib_documento_pendencia(uuid)'] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- conferência dos bytes: só o componente de servidor que lê o bucket (service_role); usuário nenhum declara o hash conferido
  foreach f in array array['fis_trib_documento_objeto(uuid)', 'fis_trib_documento_conferir(uuid, text, bigint, uuid, text, timestamptz)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
