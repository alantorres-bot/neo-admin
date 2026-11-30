-- RH / Folha: trocar a forma de pagamento (FOPAG ↔ PIX) de quem já tem título no Consistem (docs/modulos/rh-folha.md, regra 10).
-- No título, a forma só define o PORTADOR (rh_codigos_titulo: empregador × forma). Em vez de excluir e lançar de novo, a Edge
-- Function rh-fp-trocar-portador troca o portador de cada título lançado pela API (PUT só com codPortador; GET antes e depois,
-- conferindo que nada mais mudou, igual ao Cartão) e, só com todos conferidos, chama rh_fp_trocar_forma_conferida, que registra
-- cada troca e muda a forma da linha. A 0533 continua travando a forma fora desse caminho.

-- 1) Registro das trocas (prova: nunca muda, nunca é apagado) ------------------------------------------------------------------
create table rh_fp_trocas_portador (
  id uuid primary key default gen_random_uuid(),
  lancamento_id uuid not null references rh_fp_lancamentos_erp (id),
  item_id uuid not null references rh_fp_itens (id),
  cod_lancamento_erp text not null,
  forma_anterior text not null,
  forma_nova text not null,
  portador_anterior int,
  portador_novo int not null,
  antes jsonb,
  depois jsonb,
  resposta jsonb,
  criado_por uuid not null references perfis (id),
  criado_em timestamptz not null default now()
);
create index idx_rh_fp_trocas_item on rh_fp_trocas_portador (item_id);
comment on table rh_fp_trocas_portador is 'Troca do portador de um título da folha no Consistem pela mudança da forma de pagamento (0534): detalhe antes/depois.';

create function rh_fp_trocas_imutavel() returns trigger language plpgsql as $$
begin
  raise exception 'A troca de portador registrada não muda nem é apagada.';
end $$;
create trigger trg_rh_fp_trocas_imutavel before update or delete on rh_fp_trocas_portador for each row execute function rh_fp_trocas_imutavel();
create trigger trg_aud_rh_fp_trocas after insert on rh_fp_trocas_portador for each row execute function fn_auditoria();

alter table rh_fp_trocas_portador enable row level security;
create policy rh_fp_trocas_ler on rh_fp_trocas_portador for select to authenticated using (tem_acesso_area('rh'));

-- 2) Trava por coluna (0533) com a saída da troca conferida e a mensagem dizendo O QUE está travado ---------------------------
create or replace function rh_fp_item_regras() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_trava text;
  v_campo text;
  -- a forma só muda com título ativo por rh_fp_trocar_forma_conferida (portador já trocado e conferido no Consistem)
  v_troca boolean := coalesce(current_setting('rh.fp.troca_forma', true), '') = new.id::text;
begin
  select status into v_status from rh_fp_competencias where id = new.competencia_id;
  if tg_op = 'INSERT' and v_status <> 'aberta' then
    raise exception 'A folha deste mês não está aberta.';
  end if;
  if tg_op = 'UPDATE' and v_status <> 'aberta'
     -- "valor" é coluna gerada: num gatilho BEFORE ela ainda não foi calculada (fica de fora da comparação)
     and (to_jsonb(new) - array['pix_pago_por', 'pix_pago_em', 'atualizado_em', 'atualizado_por', 'valor'])
         is distinct from (to_jsonb(old) - array['pix_pago_por', 'pix_pago_em', 'atualizado_em', 'atualizado_por', 'valor']) then
    raise exception 'A folha deste mês não está aberta; para alterar, o gestor precisa reabrir.';
  end if;
  if tg_op = 'UPDATE' then
    select l.tipo || coalesce(' (cód. ' || l.cod_lancamento_erp || ')', ''),
           case when (new.cod_fornecedor, new.empresa_id, new.empregador) is distinct from (old.cod_fornecedor, old.empresa_id, old.empregador)
                  then 'o fornecedor, a empresa ou o empregador'
                when not v_troca and new.forma_pagamento is distinct from old.forma_pagamento
                  then 'a forma de pagamento'
                else 'o valor' end
      into v_trava, v_campo
      from rh_fp_lancamentos_erp l
     where l.item_id = new.id and l.situacao in ('reservado', 'enviando', 'lancado')
       and ((new.cod_fornecedor, new.empresa_id, new.empregador) is distinct from (old.cod_fornecedor, old.empresa_id, old.empregador)
            or (not v_troca and new.forma_pagamento is distinct from old.forma_pagamento)
            or (l.tipo = 'salario' and new.liquido is distinct from old.liquido)
            or (l.tipo = 'ferias' and new.ferias_acrescimos is distinct from old.ferias_acrescimos)
            or (l.tipo = 'avulso' and new.avulso is distinct from old.avulso)
            or (l.tipo in ('decimo_1', 'decimo_2') and new.decimo_terceiro is distinct from old.decimo_terceiro))
     order by l.criado_em limit 1;
    if v_trava is not null then
      raise exception 'O título % de % já está no Consistem: para mudar %, exclua-o no Consistem e clique em "Cancelar" na linha dele em "Contas a pagar no Consistem" (gestor).',
        v_trava, old.nome, v_campo;
    end if;
  end if;
  new.atualizado_em := now();
  return new;
end $$;

-- 3) Registro da troca conferida + mudança da forma (só a Edge Function, com service role) -----------------------------------
-- p_trocas = [{lancamento_id, portador_anterior, portador_novo, antes, depois, resposta}], um por título LANÇADO da linha, já
-- conferido no Consistem com o portador da forma nova. Tudo ou nada.
create function rh_fp_trocar_forma_conferida(p_item uuid, p_forma text, p_usuario uuid, p_trocas jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  i rh_fp_itens;
  v_status text;
  l record;
  t jsonb;
  v_port int;
  n int := 0;
begin
  if not exists (select 1 from perfis where id = p_usuario) then raise exception 'Usuário inválido.'; end if;
  if jsonb_typeof(p_trocas) is distinct from 'array' then raise exception 'Faltam as conferências do Consistem.'; end if;
  select * into i from rh_fp_itens where id = p_item for update;
  if i.id is null then raise exception 'Linha da folha não encontrada.'; end if;
  select status into v_status from rh_fp_competencias where id = i.competencia_id;
  if v_status <> 'aberta' then raise exception 'A folha deste mês não está aberta; para alterar, o gestor precisa reabrir.'; end if;
  if p_forma is not distinct from i.forma_pagamento then raise exception 'A forma de pagamento já é essa.'; end if;
  if exists (select 1 from rh_fp_lancamentos_erp where item_id = p_item and situacao in ('reservado', 'enviando')) then
    raise exception 'A linha de % tem título em envio ou sem resposta do Consistem: resolva-o antes de trocar a forma.', i.nome;
  end if;
  for l in select * from rh_fp_lancamentos_erp where item_id = p_item and situacao = 'lancado' order by criado_em for update loop
    v_port := (rh_codigos_titulo(l.tipo, i.empregador, p_forma) ->> 'codPortador')::int;
    if v_port is null then
      raise exception 'Falta nos Parâmetros o portador de % (%).', i.empregador, case when p_forma = 'fopag' then 'FOPAG' else 'PIX' end;
    end if;
    select e into t from jsonb_array_elements(p_trocas) e
     where e ->> 'lancamento_id' = l.id::text and (e ->> 'portador_novo')::int = v_port limit 1;
    if t is null then
      raise exception 'O título % (cód. %) não foi conferido no Consistem com o portador %.', l.tipo, l.cod_lancamento_erp, v_port;
    end if;
    insert into rh_fp_trocas_portador (lancamento_id, item_id, cod_lancamento_erp, forma_anterior, forma_nova, portador_anterior,
                                       portador_novo, antes, depois, resposta, criado_por)
    values (l.id, p_item, l.cod_lancamento_erp, i.forma_pagamento, p_forma, (t ->> 'portador_anterior')::int, v_port,
            t -> 'antes', t -> 'depois', t -> 'resposta', p_usuario);
    n := n + 1;
  end loop;
  perform set_config('rh.fp.troca_forma', p_item::text, true);
  update rh_fp_itens set forma_pagamento = p_forma, atualizado_por = p_usuario where id = p_item;
  perform set_config('rh.fp.troca_forma', '', true);
  return n;
end $$;
revoke all on function rh_fp_trocar_forma_conferida(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function rh_fp_trocar_forma_conferida(uuid, text, uuid, jsonb) to service_role;
