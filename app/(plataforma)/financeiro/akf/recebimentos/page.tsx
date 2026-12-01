import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ROTULO_UNIDADE, type StatusRecebimento } from "@/lib/modulos/financeiro/akf/comunicacao";
import { ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import { emCentavos } from "@/lib/modulos/financeiro/recebiveis/carteira";
import { formatarData, formatarMoeda } from "@/lib/modulos/financeiro/recebiveis/formatos";
import { hojeEmCuiaba } from "@/lib/nucleo/fila";
import { temAcesso } from "@/lib/nucleo/permissoes";
import { exigirSessao } from "@/lib/nucleo/sessao";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { ListaRecebimentos, RegistrarRecebimento, type Conta, type LinhaRecebimento } from "./componentes";

export const metadata: Metadata = { title: "Recebimentos e repasses da AKF" };

const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function PaginaRecebimentos({ searchParams }: PageProps<"/financeiro/akf/recebimentos">) {
  const sessao = await exigirSessao();
  const modulo = sessao.modulos.find((m) => m.codigo === "financeiro.akf");
  if (!modulo || !modulo.ativo || !temAcesso(sessao.acesso, "financeiro")) notFound();
  const podeOperar = temAcesso(sessao.acesso, "financeiro", "operador");
  const todos = primeiro((await searchParams).ver) === "todos";

  const supabase = await criarClienteServidor();
  let consulta = supabase.from("akf_vw_recebimentos").select("*").order("data_deposito", { ascending: false }).limit(500);
  if (!todos) consulta = consulta.in("status", ["recebido", "comunicado"]);
  const [{ data: rs, error }, { data: saldos }, { data: contas }] = await Promise.all([
    consulta,
    supabase.from("akf_vw_saldo_repassar").select("*"),
    supabase.from("fin_contas_bancarias").select("id, descricao, agencia, conta").is("sumiu_em", null).eq("inativa_erp", false).order("descricao"),
  ]);
  if (error) throw new Error(`Falha ao ler os recebimentos: ${error.message}`);
  const linhas: LinhaRecebimento[] = (rs ?? []).map((r) => ({
    id: r.id as string, tituloId: r.titulo_id as string, documento: r.documento as string, cliente: (r.cliente_nome as string | null) ?? "—",
    unidade: r.unidade === "contagem" ? "contagem" : "matriz", dataDeposito: r.data_deposito as string, valorCentavos: emCentavos(r.valor as number | string),
    valorTituloCentavos: emCentavos(r.valor_titulo as number | string), recebidoTotalCentavos: emCentavos(r.recebido_total as number | string),
    forma: r.forma as string, conta: (r.conta_descricao as string | null) ?? null, observacao: (r.observacao as string | null) ?? null,
    status: r.status as StatusRecebimento, parte: !!r.parte_id, operacao: r.operacao_id ? { id: r.operacao_id as string, numero: Number(r.operacao_numero) } : null,
    criadoPorNome: (r.criado_por_nome as string | null) ?? null,
  }));
  const listaContas: Conta[] = (contas ?? []).map((c) => ({
    id: c.id as string, rotulo: [c.descricao, c.agencia ? `Ag. ${c.agencia}` : null, c.conta ? `C/C ${c.conta}` : null].filter(Boolean).join(" - "),
  }));

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" render={<Link href={`${ROTA_AKF}/comunicacoes`} />}><ArrowLeft /> Comunicações</Button>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Recebimentos e repasses da AKF</h1>
        <p className="text-sm text-muted-foreground">
          Dinheiro de título da AKF que entrou na conta da Neo (o cliente pagou direto). Registre cada recebimento quando ele cair; no dia do repasse,
          marque os que vão juntos e monte a comunicação: o e-mail sai com a tabela de títulos, e a AKF não precisa perguntar a que nota se refere.
          Recebido → comunicado (e-mail enviado) → repassado (transferência registrada). O Neo Admin não faz transferência.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {(["matriz", "contagem"] as const).map((u) => {
          const s = (saldos ?? []).find((x) => x.unidade === u);
          return (
            <Card key={u} size="sm">
              <CardHeader><CardDescription>Aguardando repasse · {ROTULO_UNIDADE[u]}</CardDescription><CardTitle className="text-xl tabular-nums">{formatarMoeda(s ? emCentavos(s.valor as number | string) : 0)}</CardTitle></CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {s ? `${s.recebimentos} ${Number(s.recebimentos) === 1 ? "recebimento" : "recebimentos"} · mais antigo em ${formatarData(s.deposito_mais_antigo as string)} · ${formatarMoeda(emCentavos((s.sem_comunicacao ?? 0) as number | string))} ainda sem comunicação` : "nada a repassar"}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {podeOperar && <RegistrarRecebimento hoje={hojeEmCuiaba()} contas={listaContas} />}

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">{todos ? "Todos os recebimentos" : "Aguardando repasse"}</h2>
          <Button variant="outline" size="sm" render={<Link href={`${ROTA_AKF}/recebimentos${todos ? "" : "?ver=todos"}`} />}>{todos ? "Só os aguardando repasse" : "Ver todos (inclui repassados e cancelados)"}</Button>
        </div>
        {linhas.length === 0
          ? <p className="rounded-[3px] border border-dashed p-8 text-center text-sm text-muted-foreground">Nenhum recebimento {todos ? "registrado" : "aguardando repasse"}.</p>
          : <ListaRecebimentos linhas={linhas} contas={listaContas} hoje={hojeEmCuiaba()} podeOperar={podeOperar} />}
      </section>
    </div>
  );
}
