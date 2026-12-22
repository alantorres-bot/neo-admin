-- =========================================================
-- Neo Admin — 0536 RH: título da folha e do VT com conta de fluxo inativa não sai
-- Especificação: docs/modulos/rh-folha.md (regra 10) e docs/modulos/rh-vale-transporte.md (regra 14).
-- O plano de contas do Consistem mudou em 22/12/2026 (0194). A reserva, o reenvio e o início do envio conferem a conta pela função
-- pública conta_fluxo_recusa (o RH não lê a tabela do Financeiro). O registro da resposta do Consistem nunca é barrado.
-- =========================================================
create function fn_rh_lancamento_conta_ativa() returns trigger language plpgsql as $$
declare
  v_recusa text;
begin
  if new.situacao not in ('reservado', 'enviando') then
    return new;
  end if;
  v_recusa := conta_fluxo_recusa(new.payload);
  if v_recusa is not null then
    raise exception '% Troque em RH > Folha de pagamento > Parâmetros.', v_recusa;
  end if;
  return new;
end $$;
create trigger trg_rh_fp_lancamentos_erp_conta_ativa before insert or update of situacao on rh_fp_lancamentos_erp
  for each row execute function fn_rh_lancamento_conta_ativa();
create trigger trg_rh_vt_lancamentos_erp_conta_ativa before insert or update of situacao on rh_vt_lancamentos_erp
  for each row execute function fn_rh_lancamento_conta_ativa();
