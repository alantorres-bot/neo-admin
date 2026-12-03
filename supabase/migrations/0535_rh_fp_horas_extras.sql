-- =========================================================
-- Neo Admin — 0535 RH/SST > Folha de pagamento: hora extra 50%, 100% e DSR nos recibos avulsos
-- Decisão do Alan (03/12/2026): hora = salário ÷ 220 (sem insalubridade/noturno); HE 50% = hora × 1,5 × horas; HE 100% = hora × 2
-- × horas; DSR = total das horas extras do recibo ÷ dias úteis × (domingos + feriados do mês), dias úteis = dias do mês − repousos.
-- O cálculo é do app (lib/modulos/rh/folha/recibos.ts); a referência da linha do DSR é o nº de repousos (domingos + feriados).
-- =========================================================
alter table rh_fp_rubricas drop constraint rh_fp_rubricas_forma_check;
alter table rh_fp_rubricas add constraint rh_fp_rubricas_forma_check check (forma in
  ('dias', 'horas', 'mensal_proporcional', 'pct_salario_dias', 'pct_base_dias', 'fracao_salario', 'valor', 'horas_50', 'horas_100', 'dsr_horas_extras'));

insert into rh_fp_rubricas (codigo, descricao, natureza, forma, parametro, pct_campo, ordem) values
  ('hora_extra_50', 'HORA EXTRA 50%', 'provento', 'horas_50', null, null, 23),
  ('hora_extra_100', 'HORA EXTRA 100%', 'provento', 'horas_100', null, null, 24),
  ('dsr_horas_extras', 'DSR S/ HORAS EXTRAS', 'provento', 'dsr_horas_extras', null, null, 25);
