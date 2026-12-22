-- =========================================================
-- Neo Admin — 0194 Contas a pagar / Cartão: novo plano de contas do fluxo de caixa do Consistem e trava de conta inativa
-- Especificação: docs/modulos/financeiro-cartao.md (regras 32, 50 e 51).
--
-- Em 22/12/2026 o plano foi reestruturado no Consistem: 270 contas (234 ativas), 61 novas, 24 inativadas, 4 renomeadas. A API só
-- lista os grupos: a carga é MANUAL (planilha do Alan), e toda mudança no plano exige uma nova carga como esta.
-- 1) cap_contas_fluxo: insere as novas, atualiza descrição e situação; nenhuma linha é apagada.
-- 2) conta_fluxo_recusa(jsonb): FUNÇÃO PÚBLICA, a única validação de conta (o RH também usa, 0536).
-- 3) Gatilho em crt_lancamentos_erp: conta inativa ou fora da lista não é reservada, reenviada nem enviada.
-- 4) Encargos: conta pela natureza da linha (decisão do Alan), em 'financeiro.cartao.contas_encargos'; sai a conta única do cartão.
-- 5) Locadoras: 22/26 (inativa) → 13/5 Viagens e Lobby (decisão do Alan). 6) Texto da conta dos estabelecimentos recalculado.
-- =========================================================

-- 1) -------------------------------------------------------------------------------------------------------------------------
insert into cap_contas_fluxo (grupo, grupo_descricao, natureza, item, descricao, ativa) values
  (1, 'RECEITAS OPERACIONAIS', 'C', 1, 'Carteira', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 2, 'Bancaria', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 3, 'Disponivel', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 4, 'Cheque', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 5, 'Depositos Clientes', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 6, 'Receitas com Vendas', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 7, 'Indeniz. Equip. Danif.', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 8, 'Aluguel Escoras Metál.', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 9, 'Aluguel Formas Metál.', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 10, 'Venda Formas Alumínio', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 11, 'Outras Rec. Operac.', true),
  (1, 'RECEITAS OPERACIONAIS', 'C', 12, 'Venda de Sucatas', true),
  (2, 'RECEITAS FINANCEIRAS', 'C', 1, 'Descontos Obtidos', true),
  (2, 'RECEITAS FINANCEIRAS', 'C', 2, 'Juros Recebidos', true),
  (2, 'RECEITAS FINANCEIRAS', 'C', 3, 'Resgate Aplicacao Finan', false),
  (2, 'RECEITAS FINANCEIRAS', 'C', 4, 'Emprestimos/Financiamen', false),
  (2, 'RECEITAS FINANCEIRAS', 'C', 5, 'Rendim. de Aplicações', true),
  (3, 'RECEITAS NÃO OPERACIONAIS', 'C', 1, 'Capt. Rec. Próprios', true),
  (3, 'RECEITAS NÃO OPERACIONAIS', 'C', 2, 'Capt. Rec. Terceiros', true),
  (3, 'RECEITAS NÃO OPERACIONAIS', 'C', 3, 'Financ. Capital Giro', true),
  (3, 'RECEITAS NÃO OPERACIONAIS', 'C', 4, 'Financ. Pessoa Juríd.', true),
  (3, 'RECEITAS NÃO OPERACIONAIS', 'C', 5, 'Financ. Pessoa Física', true),
  (3, 'RECEITAS NÃO OPERACIONAIS', 'C', 6, 'Outras Rec. Não Oper.', true),
  (3, 'RECEITAS NÃO OPERACIONAIS', 'C', 7, 'Venda Ativo - Equip.', true),
  (3, 'RECEITAS NÃO OPERACIONAIS', 'C', 8, 'Venda Ativo - Veículos', true),
  (3, 'RECEITAS NÃO OPERACIONAIS', 'C', 9, 'Venda Ativo - Imóveis', true),
  (3, 'RECEITAS NÃO OPERACIONAIS', 'C', 10, 'Venda Ativo - Outros', true),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 1, 'Matéria Prima Alumínio', true),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 3, 'Material Operacional', false),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 4, 'Fretes sobre Compras', false),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 5, 'Manutenção Máq. Equip.', true),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 6, 'Embalagens', true),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 7, 'Serviço de Terceiros', true),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 9, 'Custo Energia Elétrica', true),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 12, 'Obras e Reformas', true),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 13, 'Produto Acabado Revenda', false),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 15, 'Insumos - Geral', true),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 16, 'EPI e Uniformes', true),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 17, 'Matéria Prima - Aço', true),
  (10, 'DESPESAS INDUSTRIAIS', 'D', 18, 'Mat. Prima Acessórios', true),
  (11, 'DESPESAS COM IMÓVEIS', 'D', 1, 'Manutenção Predial', true),
  (11, 'DESPESAS COM IMÓVEIS', 'D', 2, 'Seguro de Instalações', true),
  (11, 'DESPESAS COM IMÓVEIS', 'D', 3, 'Vigilância Patrimonial', true),
  (11, 'DESPESAS COM IMÓVEIS', 'D', 4, 'Alvarás', true),
  (11, 'DESPESAS COM IMÓVEIS', 'D', 5, 'IPTU', true),
  (11, 'DESPESAS COM IMÓVEIS', 'D', 6, 'Aluguel de Imóveis', true),
  (11, 'DESPESAS COM IMÓVEIS', 'D', 7, 'Desp. Energia Elétrica', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 1, 'Salarios', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 2, 'INSS', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 3, 'FGTS', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 4, 'Seguro de Vida', false),
  (12, 'DESPESAS COM PESSOAL', 'D', 5, 'Treinamento', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 6, 'Alimentação', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 7, 'Medicina do Trabalho', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 9, 'Vale Transporte', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 10, 'Férias', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 11, '13º Salário', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 12, 'Adiantamento de Salário', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 13, 'Rescisão', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 14, 'Gratificações', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 15, 'Processo Trabalhista', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 16, 'Outros Enc./Beneficios', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 18, 'Pensão Alimenticia', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 19, 'Assistência Médica', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 20, 'Plano de Saúde', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 21, 'Contribuição Patronal', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 22, 'Contribuição Sindical', false),
  (12, 'DESPESAS COM PESSOAL', 'D', 23, 'IRRF S/ Folha', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 24, 'Segurança do Trabalho', true),
  (12, 'DESPESAS COM PESSOAL', 'D', 25, 'FGTS Rescisório', true),
  (13, 'DESPESAS COMERCIAIS', 'D', 1, 'Marketing', true),
  (13, 'DESPESAS COMERCIAIS', 'D', 3, 'Fretes s/ venda', false),
  (13, 'DESPESAS COMERCIAIS', 'D', 4, 'Comissão', true),
  (13, 'DESPESAS COMERCIAIS', 'D', 5, 'Viagens e Lobby', true),
  (13, 'DESPESAS COMERCIAIS', 'D', 6, 'Passagens', true),
  (13, 'DESPESAS COMERCIAIS', 'D', 7, 'Hospedagens', true),
  (15, 'DESPESAS COM DIRETORIA', 'D', 1, 'Pró-Labore', true),
  (15, 'DESPESAS COM DIRETORIA', 'D', 2, 'Antecipação de Lucros', true),
  (15, 'DESPESAS COM DIRETORIA', 'D', 3, 'Distribuição de Lucros', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 1, 'Telefone/Internet', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 2, 'Consultorias', false),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 4, 'Softwares e Licenças', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 5, 'Material de Escritório', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 6, 'Manutenção/Limpeza', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 7, 'Mat. Copa e Cozinha', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 9, 'Água e Saneamento', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 11, 'Correios e Malotes', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 13, 'Custas Judiciais e Cart', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 14, 'Honorários', false),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 17, 'Doações', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 18, 'Passagens', false),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 19, 'Hospedagens', false),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 20, 'Análise de Crédito', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 21, 'Moveis e Utensilios', false),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 22, 'Computadores e Periféri', false),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 23, 'Celulares', false),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 24, 'Assessoria Contábil', true),
  (16, 'DESPESAS ADMINISTRATIVAS', 'D', 25, 'Assessoria Jurídica', true),
  (18, 'DESPESAS VEICULOS', 'D', 1, 'Seguro Veículo', true),
  (18, 'DESPESAS VEICULOS', 'D', 2, 'Licenciamento', true),
  (18, 'DESPESAS VEICULOS', 'D', 3, 'Manutenção Veículo', true),
  (18, 'DESPESAS VEICULOS', 'D', 4, 'Combustiveis/Lubrificantes', true),
  (18, 'DESPESAS VEICULOS', 'D', 5, 'Multas/Taxas', true),
  (18, 'DESPESAS VEICULOS', 'D', 7, 'Estacionamento', true),
  (18, 'DESPESAS VEICULOS', 'D', 8, 'Pedágios', true),
  (18, 'DESPESAS VEICULOS', 'D', 9, 'Seguro DPVAT', true),
  (18, 'DESPESAS VEICULOS', 'D', 10, 'IPVA', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 1, 'ISS', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 2, 'ICMS', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 3, 'PIS', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 4, 'Taxas e Multas Diversas', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 5, 'ICMS ST', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 6, 'ICMS Difal', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 7, 'COFINS', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 8, 'CSLL', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 9, 'IRPJ', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 10, 'INSS Retido', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 11, 'ISS Retido', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 12, 'Simples Nacional', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 13, 'Taxas Municipais', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 14, 'Taxas Estaduais', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 15, 'Taxas Federais', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 16, 'Parc. Imp. Municipais', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 17, 'Parc. Imp. Estaduais', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 18, 'Parc. Imp. Federais', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 19, 'IRRF Retido', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 20, 'CBS', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 21, 'IBS', true),
  (20, 'DESPESAS COM IMPOSTOS', 'D', 22, 'IS', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 1, 'Juros Pagos', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 2, 'Descontos Concedidos', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 3, 'Tarifas Bancarias', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 4, 'Tarifas Cobranca', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 5, 'Amortização Emprestimos', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 6, 'Multas Pagas', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 7, 'Juros de Antecipação', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 8, 'IOF', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 9, 'Juros s/ Emprestimo', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 10, 'Despesas Antecipação', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 11, 'Juros Ant. Diferença', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 12, 'Seguro Prestamista', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 13, 'Consórcios', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 14, 'Reembolso Despesas', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 15, 'Caixinha', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 16, 'Duplicada K - Recompra', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 17, 'Recompra de Títulos', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 18, 'Aluguel de Maq. Equip.', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 19, 'Aplicação Automática', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 20, 'Assinaturas', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 21, 'Amort. Emprest. Socios', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 22, 'Amort. Emp. Terceiros', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 23, 'Adiantamento Viagem', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 24, 'Cartão de Crédito Empre', true),
  (22, 'DESPESAS FINANCEIRAS', 'D', 25, 'Amor. Empréstimo Cartão', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 26, 'Rep. Locação a Terceiro', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 27, 'Rep. Titulo Antecipado', false),
  (22, 'DESPESAS FINANCEIRAS', 'D', 28, 'Taxas e Mensalidades', false),
  (24, 'INVESTIMENTOS', 'D', 1, 'Máquinas e Equipamentos', true),
  (24, 'INVESTIMENTOS', 'D', 2, 'Aplicacoes Financeiras', false),
  (24, 'INVESTIMENTOS', 'D', 3, 'Aquisição de Veículos', true),
  (24, 'INVESTIMENTOS', 'D', 4, 'Obras e Reformas', true),
  (24, 'INVESTIMENTOS', 'D', 5, 'Consultorias/Auditoria', true),
  (25, 'LEGADO', 'D', 1, 'LEGADO', true),
  (26, 'NEO SERVIÇOS', 'D', 1, 'Salário', true),
  (26, 'NEO SERVIÇOS', 'D', 2, '13º Salário', true),
  (26, 'NEO SERVIÇOS', 'D', 3, 'Vale Transporte', true),
  (26, 'NEO SERVIÇOS', 'D', 4, 'Bonificação', true),
  (26, 'NEO SERVIÇOS', 'D', 5, 'Alimentação', true),
  (26, 'NEO SERVIÇOS', 'D', 6, 'FGTS', true),
  (26, 'NEO SERVIÇOS', 'D', 7, 'FGTS - Rescisão', true),
  (26, 'NEO SERVIÇOS', 'D', 8, 'Férias', true),
  (26, 'NEO SERVIÇOS', 'D', 9, 'Rescisão', true),
  (26, 'NEO SERVIÇOS', 'D', 10, 'Parc Impostos Federais', true),
  (26, 'NEO SERVIÇOS', 'D', 11, 'Simples Nacional', true),
  (26, 'NEO SERVIÇOS', 'D', 12, 'INSS/IRRF', true),
  (26, 'NEO SERVIÇOS', 'D', 13, 'Assistência Médica', true),
  (26, 'NEO SERVIÇOS', 'D', 14, 'Seguro de Vida', true),
  (26, 'NEO SERVIÇOS', 'D', 15, 'Adiantamento de Salario', true),
  (27, 'OESTE FORMAS', 'D', 1, 'Salário', true),
  (27, 'OESTE FORMAS', 'D', 2, '13º Salário', true),
  (27, 'OESTE FORMAS', 'D', 3, 'Vale Transporte', true),
  (27, 'OESTE FORMAS', 'D', 4, 'FGTS', true),
  (27, 'OESTE FORMAS', 'D', 5, 'Alimentação', true),
  (27, 'OESTE FORMAS', 'D', 6, 'INSS/IRRF', true),
  (28, 'NUMERARIOS EM TRANSITO', 'C', 1, 'Rep. Titulo Antecipado', false),
  (28, 'NUMERARIOS EM TRANSITO', 'C', 2, 'Rec. Titulo Antecipado', false),
  (29, 'NEO CONTAGEM', 'D', 1, 'Água', true),
  (29, 'NEO CONTAGEM', 'D', 2, 'Alimentação', true),
  (29, 'NEO CONTAGEM', 'D', 3, 'Aluguel', true),
  (29, 'NEO CONTAGEM', 'D', 4, 'Aluguel de Maq. Equip.', true),
  (29, 'NEO CONTAGEM', 'D', 5, 'Alavarás - Taxas', true),
  (29, 'NEO CONTAGEM', 'D', 6, 'Análise de Crédito', true),
  (29, 'NEO CONTAGEM', 'D', 7, 'Aquisiçoes Ativo Imob.', true),
  (29, 'NEO CONTAGEM', 'D', 8, 'Assis. Medica/Plano', true),
  (29, 'NEO CONTAGEM', 'D', 9, 'Bonificação', true),
  (29, 'NEO CONTAGEM', 'D', 10, 'Cesta Basica/Natal', true),
  (29, 'NEO CONTAGEM', 'D', 11, 'Combustivel', true),
  (29, 'NEO CONTAGEM', 'D', 12, 'Comissão', true),
  (29, 'NEO CONTAGEM', 'D', 13, 'Consultorias/Treinament', true),
  (29, 'NEO CONTAGEM', 'D', 14, 'Custa Judiciais/Cartori', true),
  (29, 'NEO CONTAGEM', 'D', 15, 'Encargos Sociais', true),
  (29, 'NEO CONTAGEM', 'D', 16, 'Energia Administração', true),
  (29, 'NEO CONTAGEM', 'D', 17, 'EPIs e Uniformes', true),
  (29, 'NEO CONTAGEM', 'D', 18, 'Ferias', true),
  (29, 'NEO CONTAGEM', 'D', 19, 'FGTS', true),
  (29, 'NEO CONTAGEM', 'D', 20, 'Folha 13º Salario', true),
  (29, 'NEO CONTAGEM', 'D', 21, 'Folha de Pagamento', true),
  (29, 'NEO CONTAGEM', 'D', 22, 'Frete Carretos s/Compra', true),
  (29, 'NEO CONTAGEM', 'D', 23, 'Fretes Carretos s/Venda', true),
  (29, 'NEO CONTAGEM', 'D', 24, 'Honorários', true),
  (29, 'NEO CONTAGEM', 'D', 25, 'IPTU', true),
  (29, 'NEO CONTAGEM', 'D', 26, 'Manutenção/Limpeza', true),
  (29, 'NEO CONTAGEM', 'D', 27, 'Manutençao Maq. e Equip', true),
  (29, 'NEO CONTAGEM', 'D', 28, 'Manutenção de Veiculos', true),
  (29, 'NEO CONTAGEM', 'D', 29, 'Manutenção Predial', true),
  (29, 'NEO CONTAGEM', 'D', 30, 'Maquinas / Equipamentos', true),
  (29, 'NEO CONTAGEM', 'D', 31, 'Material Escrito/Suprim', true),
  (29, 'NEO CONTAGEM', 'D', 32, 'Material Operacional', true),
  (29, 'NEO CONTAGEM', 'D', 33, 'Obras e Reformas', true),
  (29, 'NEO CONTAGEM', 'D', 34, 'Passagens', true),
  (29, 'NEO CONTAGEM', 'D', 35, 'Publicidade /Propaganda', true),
  (29, 'NEO CONTAGEM', 'D', 36, 'Rescisão', true),
  (29, 'NEO CONTAGEM', 'D', 37, 'Segurança do Trabalho', true),
  (29, 'NEO CONTAGEM', 'D', 38, 'Seg. Instalaçoes/Equipa', true),
  (29, 'NEO CONTAGEM', 'D', 39, 'Seguro dos Empregados', true),
  (29, 'NEO CONTAGEM', 'D', 40, 'Software/Licenças uso', true),
  (29, 'NEO CONTAGEM', 'D', 41, 'Tarifas Bancarias', true),
  (29, 'NEO CONTAGEM', 'D', 42, 'Taxas - ART', true),
  (29, 'NEO CONTAGEM', 'D', 43, 'Telefone/comun/internet', true),
  (29, 'NEO CONTAGEM', 'D', 44, 'Vale Transporte', true),
  (29, 'NEO CONTAGEM', 'D', 45, 'Viagens e Lobby', true),
  (29, 'NEO CONTAGEM', 'D', 46, 'INSS / IRRF', true),
  (29, 'NEO CONTAGEM', 'D', 47, 'Salario', true),
  (29, 'NEO CONTAGEM', 'D', 48, 'Sublocação de Equipamen', true),
  (29, 'NEO CONTAGEM', 'D', 49, 'Caixinha', true),
  (30, 'CUSTOS LOGÍSTICOS', 'D', 1, 'Frete Sobre Compras', true),
  (30, 'CUSTOS LOGÍSTICOS', 'D', 2, 'Frete Desloc. Terceiro', true),
  (31, 'CUSTO COM PESSOAL', 'D', 1, 'CSP - Salarios', true),
  (31, 'CUSTO COM PESSOAL', 'D', 2, 'CSP - INSS', true),
  (31, 'CUSTO COM PESSOAL', 'D', 3, 'CSP - FGTS', true),
  (31, 'CUSTO COM PESSOAL', 'D', 4, 'CSP - Seguro de Vida', true),
  (31, 'CUSTO COM PESSOAL', 'D', 5, 'CSP - Treinamento', true),
  (31, 'CUSTO COM PESSOAL', 'D', 6, 'CSP - Alimentação', true),
  (31, 'CUSTO COM PESSOAL', 'D', 7, 'CSP - Medicina Trab.', true),
  (31, 'CUSTO COM PESSOAL', 'D', 9, 'CSP - Vale Transporte', true),
  (31, 'CUSTO COM PESSOAL', 'D', 10, 'CSP - Férias', true),
  (31, 'CUSTO COM PESSOAL', 'D', 11, 'CSP - 13º Salário', true),
  (31, 'CUSTO COM PESSOAL', 'D', 12, 'CSP - Adiant. Salário', true),
  (31, 'CUSTO COM PESSOAL', 'D', 13, 'CSP - Rescisão', true),
  (31, 'CUSTO COM PESSOAL', 'D', 14, 'CSP - Gratificações', true),
  (31, 'CUSTO COM PESSOAL', 'D', 15, 'CSP - Proc. Trabalh.', true),
  (31, 'CUSTO COM PESSOAL', 'D', 16, 'CSP - Outros Enc/Benef', true),
  (31, 'CUSTO COM PESSOAL', 'D', 18, 'CSP - Pensão Aliment.', true),
  (31, 'CUSTO COM PESSOAL', 'D', 19, 'CSP - Assist. Médica', true),
  (31, 'CUSTO COM PESSOAL', 'D', 20, 'CSP - Plano de Saúde', true),
  (31, 'CUSTO COM PESSOAL', 'D', 21, 'CSP - Contr. Patronal', true),
  (31, 'CUSTO COM PESSOAL', 'D', 22, 'CSP - Contr. Sindical', true),
  (31, 'CUSTO COM PESSOAL', 'D', 23, 'CSP - IRRF S/ Folha', true),
  (31, 'CUSTO COM PESSOAL', 'D', 24, 'CSP - Segur. Trabalho', true),
  (31, 'CUSTO COM PESSOAL', 'D', 25, 'CSP - FGTS Rescisório', true),
  (32, 'FINANC./EMPRÉSTIMOS', 'D', 1, 'Amort. Emp. Sicoob', true),
  (32, 'FINANC./EMPRÉSTIMOS', 'D', 2, 'Amort. Emp. BB', true),
  (32, 'FINANC./EMPRÉSTIMOS', 'D', 3, 'Amort. Emp. Fibra', true),
  (32, 'FINANC./EMPRÉSTIMOS', 'D', 4, 'Amort. Emp. Sicredi', true),
  (32, 'FINANC./EMPRÉSTIMOS', 'D', 5, 'Amort. Emp. Unicred', true),
  (32, 'FINANC./EMPRÉSTIMOS', 'D', 6, 'Amort. Emp. Itau', true),
  (32, 'FINANC./EMPRÉSTIMOS', 'D', 7, 'Amort. Emp. Terceiros', true),
  (33, 'FINANC./CAPITAL TERCEIROS', 'D', 1, 'Despesas Antecipação', true),
  (33, 'FINANC./CAPITAL TERCEIROS', 'D', 2, 'Juros Antecipação', true),
  (33, 'FINANC./CAPITAL TERCEIROS', 'D', 3, 'Recompra de Títulos', true)
on conflict (grupo, item) do update
   set grupo_descricao = excluded.grupo_descricao, natureza = excluded.natureza, descricao = excluded.descricao, ativa = excluded.ativa;

do $$ begin
  if (select count(*) from cap_contas_fluxo) <> 270 or (select count(*) from cap_contas_fluxo where ativa) <> 234 then
    raise exception 'A lista de contas de fluxo não ficou com 270 contas (234 ativas).';
  end if;
end $$;
comment on table cap_contas_fluxo is 'Contas do fluxo de caixa do Consistem: grupo (grupoContaFluxoCaixa / codGrupo do fornecedor) × item (contaFluxoCaixa / item do fornecedor). Carga manual (última: 22/12/2026, migration 0194): a API não lista as contas; toda mudança no plano exige nova carga.';

-- 2) -------------------------------------------------------------------------------------------------------------------------
-- Lê grupoContaFluxoCaixa/contaFluxoCaixa de um título (payload) ou de uma configuração. Nulo = conta ativa (ou nenhuma conta).
create function conta_fluxo_recusa(p_codigos jsonb) returns text
language sql stable security definer set search_path = public as $$
  select case
           when p_codigos ->> 'grupoContaFluxoCaixa' is null and p_codigos ->> 'contaFluxoCaixa' is null then null
           when c.ativa then null
           when c.ativa is null then format('A conta de fluxo %s/%s não existe na lista do Consistem.',
                                            coalesce(p_codigos ->> 'grupoContaFluxoCaixa', '?'), coalesce(p_codigos ->> 'contaFluxoCaixa', '?'))
           else format('A conta de fluxo %s/%s (%s) está inativa no Consistem.', c.grupo, c.item, c.descricao)
         end
    from (select 1) x
    left join cap_contas_fluxo c on c.grupo::text = p_codigos ->> 'grupoContaFluxoCaixa' and c.item::text = p_codigos ->> 'contaFluxoCaixa'
$$;
comment on function conta_fluxo_recusa(jsonb) is 'Pública (qualquer módulo): motivo para não usar a conta de fluxo de {grupoContaFluxoCaixa, contaFluxoCaixa}, ou nulo se estiver ativa.';
revoke all on function conta_fluxo_recusa(jsonb) from public, anon;
grant execute on function conta_fluxo_recusa(jsonb) to authenticated, service_role;

-- 3) -------------------------------------------------------------------------------------------------------------------------
-- "update of situacao": o registro de uma resposta incerta (sem mudar a situação) e a conclusão nunca são barrados.
create function fn_crt_lancamento_conta_ativa() returns trigger language plpgsql as $$
declare
  v_recusa text;
begin
  if new.situacao not in ('reservado', 'enviando') then
    return new;
  end if;
  v_recusa := conta_fluxo_recusa(new.payload);
  if v_recusa is not null then
    raise exception '% %', v_recusa, case new.tipo
      when 'encargos' then 'Troque em Cartão de crédito > Cartões > Contas dos encargos.'
      when 'provisorio' then 'Troque na configuração financeiro.cartao.provisorio.'
      when 'desdobramento' then 'Troque a conta do título original no Consistem.'
      else 'Escolha outra conta ao lançar e troque em Cartão de crédito > Estabelecimentos.' end;
  end if;
  return new;
end $$;
create trigger trg_crt_lancamentos_erp_conta_ativa before insert or update of situacao on crt_lancamentos_erp
  for each row execute function fn_crt_lancamento_conta_ativa();

-- 4) -------------------------------------------------------------------------------------------------------------------------
insert into configuracoes (chave, valor, descricao) values
  ('financeiro.cartao.contas_encargos',
   '{"multa": {"grupoContaFluxoCaixa": 22, "contaFluxoCaixa": 6}, "juros": {"grupoContaFluxoCaixa": 22, "contaFluxoCaixa": 1},
     "iof": {"grupoContaFluxoCaixa": 22, "contaFluxoCaixa": 8}, "tarifas": {"grupoContaFluxoCaixa": 22, "contaFluxoCaixa": 3}}',
   'Cartão de crédito: conta de fluxo dos encargos pela natureza da linha (multa, juros, iof, tarifas). O gestor troca na aba Cartões.');

create or replace function crt_config_encargos_valida(j jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(j) = 'object' and (
    select bool_and(coalesce(jsonb_typeof(j -> k) = 'number' and (j ->> k)::numeric > 0 and (j ->> k)::numeric = trunc((j ->> k)::numeric), false))
      from unnest(array['codFornecedor', 'codHistorico', 'codPortador', 'categoriaDoc', 'contaContabilDebito', 'contaContabilCredito']) k)
$$;
update crt_cartoes set lancamento_encargos = lancamento_encargos - 'grupoContaFluxoCaixa' - 'contaFluxoCaixa' where lancamento_encargos is not null;
comment on column crt_cartoes.lancamento_encargos is 'Códigos do Consistem do título de encargos do cartão: codFornecedor (banco emissor), codHistorico, codPortador, categoriaDoc, contaContabilDebito, contaContabilCredito. A conta de fluxo vem de financeiro.cartao.contas_encargos (0194). Nulo = o cartão não lança encargos pelo painel.';

create function crt_salvar_contas_encargos(p_contas jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  k text;
  v_recusa text;
  v_ok jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not usuario_ativo() or not tem_acesso_area('financeiro', 'gestor') then
    raise exception 'Somente gestor do Financeiro (ou acima) altera as contas dos encargos.';
  end if;
  foreach k in array array['multa', 'juros', 'iof', 'tarifas'] loop
    if not coalesce(crt_codigos_validos(p_contas -> k, array['grupoContaFluxoCaixa', 'contaFluxoCaixa'], array['grupoContaFluxoCaixa', 'contaFluxoCaixa']), false) then
      raise exception 'Escolha a conta de fluxo de cada tipo de encargo (falta: %).', k;
    end if;
    v_recusa := conta_fluxo_recusa(p_contas -> k);
    if v_recusa is not null then
      raise exception '%', v_recusa;
    end if;
    v_ok := v_ok || jsonb_build_object(k, p_contas -> k);
  end loop;
  update configuracoes set valor = v_ok where chave = 'financeiro.cartao.contas_encargos';
end $$;
revoke all on function crt_salvar_contas_encargos(jsonb) from public, anon;
grant execute on function crt_salvar_contas_encargos(jsonb) to authenticated;

-- 5) -------------------------------------------------------------------------------------------------------------------------
update crt_estabelecimentos set lancamento_erp = lancamento_erp || '{"grupoContaFluxoCaixa": 13, "contaFluxoCaixa": 5}'::jsonb
 where padrao in ('LOCADORA', 'LOCALIZA', 'MOVIDA', 'UNIDAS') and lancamento_erp @> '{"grupoContaFluxoCaixa": 22, "contaFluxoCaixa": 26}'::jsonb;

-- 6) O gatilho da 0145 preenche o texto; aqui só os que ficaram com a descrição antiga.
update crt_estabelecimentos e set lancamento_erp = e.lancamento_erp
  from cap_contas_fluxo c
 where c.grupo::text = e.lancamento_erp ->> 'grupoContaFluxoCaixa' and c.item::text = e.lancamento_erp ->> 'contaFluxoCaixa'
   and e.conta_fluxo is distinct from c.descricao;
