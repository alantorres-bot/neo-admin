# Fase 0: plano de implementação revisado

Revisa a ordem do PLAN §17 com as evidências da Fase 0. **Nenhuma fase começa sem autorização expressa do Alan.** Cada fase tem:
plano curto antes; migration na faixa fiscal (a próxima livre é a **0208**); testes Vitest nos cálculos; interruptor nascendo `false`.

## 1. Ordem e gatilhos

| Ordem | Fase (PLAN §17) | Pode começar quando | Entrega mínima | Depende de |
|---|---|---|---|---|
| 1 | **F1. Base tributária** (`fis_trib_parametros`, `fis_trib_fontes`, motor com os 3 métodos e vigência) | D-1 decidida | Tabelas + motor puro testado com o exemplo de §1.2 de `fase-0-pendencias-e-decisoes.md`. **Todos os parâmetros nascem `pesquisada`**; nenhum vira `validada` sem o contador | D-1 |
| 2 | **F2. Ingestão de NF-e de saída** (`fis_nfe_saida`, `fis_nfe_saida_itens`) | P1, P2 e P4 respondidas (C6 parcial) | Leitura do XML por API, só leitura, interruptor `fiscal.difal.sincronizar=false`, carga desde 08/2025 | Consistem |
| 3 | **F3. Auditoria das NFs** (venda a não contribuinte sem DIFAL, CFOP 6908/6922 "requer classificação", indIEDest × cadastro) | F1 + F2 | Pendências na Fila do dia; atende U6/D-11 | Contador (C13, C14) para as regras |
| 4 | **F6 preparação** (inventário e importação de SPED em fluxo), **em paralelo** com F3 | D-4 = sim; primeiros arquivos do contador (D17) | Importador de EFD bloco C/M; matriz de cobertura no sistema | Contador |
| 5 | F4. Cálculo e simulador | C5 (matriz validada para as UFs prioritárias) | Simulador por UF/NCM com snapshot | Contador |
| 6 | F7. Controle de GNRE (sem emissão) | F4 | Vínculo NF ↔ guia ↔ comprovante | D-7 |
| 7 | F5. Expedição | F3 + D-8 | "Pode seguir / falta guia" | D-8 |
| 8 | F6 cálculo do indébito | Trânsito + J-1 a J-7 + C7 | Valores `apurado` por competência | Jurídico + contador |
| 9 | F8 / F9 (monitoramento de legislação, indicadores) | Depois | — | — |

**Mudanças em relação ao PLAN:**
- (a) o motor da F1 tem **três métodos** (errata R1);
- (b) a F3 sobe de prioridade, pelos casos reais PB/CE;
- (c) CFOP 6908/6922 viram "requer classificação" (R2);
- (d) F6 depende de leitura de SPED em fluxo, não do leitor atual.

## 2. Atividades em paralelo, já (sem código)

- Enviar `fase-0-checklist-contador.md` (urgente: A1–A3 antes de 25/12/2026; C16, NF 887 do CE).
- Enviar `fase-0-perguntas-juridico.md` (J-1 e J-4 primeiro).
- Abrir chamado no Consistem com `fase-0-questionario-consistem.md`.
- Localizar backups do sistema anterior e do Sankhya (D-6).
- Controlar à mão as parcelas da PB (U3) e conferir toda NF interestadual com indFinal = 1 antes da expedição (U6).

## 3. Fora do escopo até nova decisão

- Emissão ou pagamento de GNRE.
- Alteração de NF.
- Envio automático de qualquer documento a terceiros (`modo_rascunho`).
- Certificado A1 no servidor (D-5).
- Mudança na Vigilância Fiscal (só depois da F1 e da D-1).
